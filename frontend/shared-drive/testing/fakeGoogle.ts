/**
 * A stand-in for Google that the tests talk to over real HTTP on 127.0.0.1: the sign-in
 * of a web page and of a desktop app, and the part of the Drive API the backup uses.
 *
 * It behaves as Google's documentation describes, and it is strict where the real one is
 * lenient: whatever the app must never do is written into `violations`, and the tests fail
 * when that list is not empty. So a mistake shows here, not in somebody's Drive.
 *
 * WHY a server and not mocked functions: the page, the Windows main process and the unit
 * tests all speak HTTP to Google. One stand-in at that level tests the code that really runs,
 * including cut connections and lost answers, which a mocked `fetch` cannot play.
 *
 * Node only, and only for tests. Nothing of this is part of the built app.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fakeGsiScript } from './fakeGsiScript';

/** The only permission the app may ever ask for. */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';
/** Parts of a resumable upload are multiples of this, except the last one. */
const PART_UNIT = 256 * 1024;

export interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  appProperties: Record<string, string>;
  content: Buffer;
  trashed: boolean;
  shared: boolean;
  ownedByMe: boolean;
  driveId?: string;
  inheritedPermissionsDisabled?: boolean;
  headRevisionId: string;
  version: number;
  modifiedTime: string;
  /** How many times the content was replaced. */
  revisions: number;
}

export interface FakeAccount {
  email: string;
  permissionId: string;
  /** Bytes the account may hold; null for an account without a limit. */
  limit: number | null;
  /** Bytes taken by everything else in the account. */
  usedElsewhere: number;
  files: Map<string, FakeFile>;
}

/** Which kind of request it is; faults are addressed by it. */
export type FakeOp =
  | 'gsi' | 'consent' | 'token' | 'revoke'
  | 'about' | 'list' | 'read' | 'create-folder' | 'update' | 'start' | 'part' | 'ask' | 'download';

/** What to do instead of, or on top of, the normal answer. */
export type FaultAction =
  /** Close the connection without an answer, before anything is done. */
  | 'cut'
  /** Do what was asked and then close the connection without an answer. */
  | 'lose-answer'
  /** For a part: keep only that many of its bytes and close the connection. */
  | { keepBytes: number }
  /** For a part: answer properly, but having kept only that many of its bytes. */
  | { acceptBytes: number }
  /** Answer with this error instead. */
  | { status: number; reason: string }
  /** Answer normally after this many milliseconds. */
  | { delayMs: number };

export interface Fault {
  op: FakeOp;
  action: FaultAction;
  /** How many matching requests to let through first; 0 when left out. */
  skip?: number;
  /** How many requests it applies to; 1 when left out. */
  times?: number;
}

export interface RecordedRequest {
  op: FakeOp | 'unknown';
  method: string;
  path: string;
  query: Record<string, string>;
  headers: http.IncomingHttpHeaders;
  /** Text bodies only; a part of a file is recorded by its length. */
  body: string;
  bytes: number;
  status: number;
}

interface Token { account: string; clientId: string; expiresAt: number }
interface Session {
  account: string;
  fileId: string | null;
  metadata: Record<string, unknown>;
  total: number;
  received: Buffer[];
  receivedBytes: number;
}
/** `granted`: the scopes the user ticked on the consent screen, which may be fewer than asked. */
interface AuthCode { account: string; clientId: string; redirectUri: string; challenge: string; used: boolean; granted: string }

export interface FakeGoogleOptions {
  /** Pages allowed to sign in with the web client, for example `http://127.0.0.1:8981`. */
  webOrigins?: string[];
}

const id = (length = 28): string => crypto.randomBytes(length).toString('base64url').slice(0, length);

/** Google's shape of an error. */
const errorBody = (status: number, reason: string, message = reason) =>
  JSON.stringify({ error: { code: status, message, errors: [{ domain: status === 401 ? 'global' : 'usageLimits', reason, message }] } });

export class FakeGoogle {
  readonly clients = {
    web: { id: '1234567890-webwebweb.apps.googleusercontent.com' },
    desktop: { id: '1234567890-desktopdesk.apps.googleusercontent.com', secret: 'GOCSPX-made-up-for-tests' },
  };
  readonly accounts = new Map<string, FakeAccount>();
  /** What the consent screen does, and for whom. `wait` shows buttons and waits for a click. */
  consent: { mode: 'allow' | 'deny' | 'wait' | 'without-drive'; account: string } = { mode: 'allow', account: '' };
  /** Everything that was asked for, in order. */
  readonly requests: RecordedRequest[] = [];
  /** What the app must never do. Tests check that it stays empty. */
  readonly violations: string[] = [];
  /** Texts that must not appear in any address, header or file name: names of competitions, e-mails. */
  readonly secrets = new Set<string>();
  /** Added to every answer, to play a slow line. */
  delayMs = 0;
  /** Whether the parts of an upload need a valid token too. The documentation does not say. */
  partsNeedToken = false;
  /** Whether a desktop client sees the files a web client made. Only the real trial can tell. */
  clientsShareFiles = true;
  /** Seconds a new access token is valid for. */
  tokenSeconds = 3599;
  webOrigins: string[];

  private readonly faults: Array<Fault & { seen: number }> = [];
  private readonly tokens = new Map<string, Token>();
  private readonly refreshTokens = new Map<string, { account: string; clientId: string }>();
  private readonly codes = new Map<string, AuthCode>();
  private readonly sessions = new Map<string, Session>();
  /** Uploads that have finished, and the file each one made: a question about one is answered with the file. */
  private readonly finished = new Map<string, { account: string; fileId: string }>();
  /** Answer 404 to a question about a finished upload, as for one that has expired. */
  forgetsFinishedUploads = false;
  /** Which client made which file, for `clientsShareFiles`. */
  private readonly madeBy = new Map<string, string>();
  private server: http.Server | null = null;
  url = '';

  constructor({ webOrigins = [] }: FakeGoogleOptions = {}) {
    this.webOrigins = webOrigins;
  }

  /** Start listening on a free port of 127.0.0.1. */
  async start(): Promise<this> {
    this.server = http.createServer((request, response) => {
      this.handle(request, response).catch((error: unknown) => {
        this.violations.push(`the stand-in itself failed: ${String(error)}`);
        if (!response.headersSent) response.writeHead(500);
        response.end();
      });
    });
    await new Promise<void>((done) => this.server!.listen(0, '127.0.0.1', done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }

  // ----- what a test sets up ------------------------------------------------------------

  /** A Google account; the first one becomes the one that consents. */
  addAccount(email: string, { limit = 15 * 1024 ** 3, usedElsewhere = 0 }: { limit?: number | null; usedElsewhere?: number } = {}): FakeAccount {
    const account: FakeAccount = { email, permissionId: String(10 ** 19 + this.accounts.size * 7919), limit, usedElsewhere, files: new Map() };
    this.accounts.set(email, account);
    if (!this.consent.account) this.consent.account = email;
    this.secrets.add(email);
    return account;
  }

  fault(fault: Fault): void {
    this.faults.push({ ...fault, seen: 0 });
  }

  /** Every access token stops working, as after an hour. Refresh tokens stay. */
  expireAccessTokens(): void {
    for (const token of this.tokens.values()) token.expiresAt = 0;
  }

  /** The user removed the app in their Google account: nothing issued works any more. */
  removeGrant(email: string): void {
    for (const [key, token] of this.tokens) if (token.account === email) this.tokens.delete(key);
    for (const [key, token] of this.refreshTokens) if (token.account === email) this.refreshTokens.delete(key);
  }

  /** A valid access token without the sign-in, for tests of the Drive calls alone. */
  issueToken(email: string, client: 'web' | 'desktop' = 'web'): string {
    return this.newAccessToken(email, this.clients[client].id);
  }

  /** The backups and folders of an account, newest first. */
  filesOf(email: string): FakeFile[] {
    return [...this.accounts.get(email)!.files.values()].sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
  }

  /** Another computer replaced the content of a backup: a new revision and new private fields. */
  changeElsewhere(email: string, fileId: string, content: Uint8Array, appProperties: Record<string, string> = {}): void {
    const file = this.accounts.get(email)!.files.get(fileId)!;
    this.replaceContent(file, Buffer.from(content), { appProperties: { ...appProperties, run: appProperties.run ?? id(12) } });
  }

  /** A part of an upload in progress, as if the connection had been cut after it arrived. */
  get openUploads(): number {
    return this.sessions.size;
  }

  // ----- HTTP -----------------------------------------------------------------------------

  private async handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', this.url);
    const query = Object.fromEntries(url.searchParams);
    const op = this.opOf(request.method ?? 'GET', url.pathname, query, request.headers);
    const isPart = op === 'part' || op === 'ask';
    const found = this.faultFor(op);
    /** As an object, so that `'key' in fault` can be asked of every kind. */
    const fault: Exclude<FaultAction, string> | Record<string, never> = typeof found === 'object' && found !== null ? found : {};

    if (found === 'cut') {
      this.record(op, request, url, query, '', 0, 0);
      request.socket.destroy();
      return;
    }
    const limit = 'keepBytes' in fault ? fault.keepBytes : Infinity;
    const body = await readBody(request, limit);
    const text = isPart ? '' : body.toString('utf8');
    // The one place a token belongs is the header made for it.
    const { authorization: _token, ...otherHeaders } = request.headers;
    this.checkSecrets(`${request.method} ${request.url}`, JSON.stringify(otherHeaders));

    const answer = async (status: number, headers: Record<string, string>, content: string | Buffer = ''): Promise<void> => {
      this.record(op, request, url, query, text, body.length, status);
      const delay = this.delayMs + ('delayMs' in fault ? fault.delayMs : 0);
      if (delay > 0) await new Promise((done) => setTimeout(done, delay));
      if (found === 'lose-answer' || 'keepBytes' in fault) {
        request.socket.destroy();
        return;
      }
      response.writeHead(status, { ...this.cors(request), ...headers });
      response.end(content);
    };
    const json = (status: number, value: unknown, headers: Record<string, string> = {}) =>
      answer(status, { 'content-type': 'application/json; charset=UTF-8', ...headers }, JSON.stringify(value));
    const fail = (status: number, reason: string, message?: string) =>
      answer(status, { 'content-type': 'application/json; charset=UTF-8' }, errorBody(status, reason, message));

    if (request.method === 'OPTIONS') return answer(204, {});
    if ('status' in fault) return fail(fault.status, fault.reason);

    switch (op) {
      case 'gsi':
        return answer(200, { 'content-type': 'text/javascript; charset=UTF-8' }, fakeGsiScript());
      case 'consent':
        return this.consentScreen(query, answer);
      case 'token':
        return this.tokenEndpoint(new URLSearchParams(text), json);
      case 'revoke':
        return this.revokeEndpoint(new URLSearchParams(text), query, json);
      case 'part':
      case 'ask':
        return this.uploadPart(request, query, body, 'acceptBytes' in fault ? fault.acceptBytes : null, answer, json, fail);
      case 'unknown':
        this.violations.push(`a request outside the list: ${request.method} ${url.pathname}`);
        return fail(404, 'notFound');
      default:
    }

    // Everything below is the Drive API and needs a valid token in the header.
    if ('access_token' in query || 'key' in query) this.violations.push(`a token in an address: ${url.pathname}`);
    const token = this.tokenOf(request);
    if (!token) return fail(401, 'authError', 'Invalid Credentials');
    const account = this.accounts.get(token.account)!;
    const visible = (file: FakeFile | undefined): file is FakeFile =>
      file !== undefined && (this.clientsShareFiles || this.madeBy.get(file.id) === token.clientId);

    if (op === 'about') {
      if (!query.fields) return fail(400, 'required', 'The \'fields\' parameter is required for this method.');
      const used = [...account.files.values()].reduce((sum, file) => sum + file.content.length, account.usedElsewhere);
      return json(200, {
        user: { emailAddress: account.email, permissionId: account.permissionId, displayName: account.email.split('@')[0] },
        storageQuota: { ...(account.limit === null ? {} : { limit: String(account.limit) }), usage: String(used) },
      });
    }

    if (op === 'list') {
      const wanted = parseQuery(query.q ?? '');
      if (!wanted) {
        this.violations.push(`a search the app should not need: ${query.q}`);
        return fail(400, 'invalid', 'Invalid Value');
      }
      const files = [...account.files.values()].filter((file) => visible(file) && wanted(file))
        .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
      // Pages of two, so that paging is always exercised.
      const from = Number(query.pageToken ?? 0);
      const size = Math.min(Number(query.pageSize ?? 100), this.pageSize);
      const next = from + size < files.length ? String(from + size) : undefined;
      return json(200, { ...(next ? { nextPageToken: next } : {}), files: files.slice(from, from + size).map(resource) });
    }

    const fileId = /\/files\/([^/]+)$/.exec(url.pathname)?.[1];
    const file = fileId ? account.files.get(fileId) : undefined;

    if (op === 'read' || op === 'download') {
      if (!visible(file)) return fail(404, 'notFound', `File not found: ${fileId}.`);
      if (op === 'read') return json(200, resource(file));
      const range = /^bytes=(\d+)-(\d+)$/.exec(String(request.headers.range ?? ''));
      if (!range) return answer(200, { 'content-type': file.mimeType }, file.content);
      const [first, last] = [Number(range[1]), Math.min(Number(range[2]), file.content.length - 1)];
      if (first > last) return fail(416, 'requestedRangeNotSatisfiable');
      return answer(206, { 'content-type': file.mimeType, 'content-range': `bytes ${first}-${last}/${file.content.length}` }, file.content.subarray(first, last + 1));
    }

    if (op === 'create-folder') {
      const metadata = JSON.parse(text) as Record<string, unknown>;
      if (metadata.mimeType !== FOLDER_TYPE) this.violations.push('a file made without its content');
      this.checkNewFile(query, metadata);
      const created = this.newFile(account, token.clientId, metadata, Buffer.alloc(0));
      return json(200, resource(created));
    }

    if (op === 'update') {
      if (!visible(file)) return fail(404, 'notFound', `File not found: ${fileId}.`);
      const change = JSON.parse(text) as Record<string, unknown>;
      const allowed = ['trashed', 'inheritedPermissionsDisabled'];
      for (const key of Object.keys(change)) if (!allowed.includes(key)) this.violations.push(`a change the app should not make: ${key}`);
      if (change.trashed === true) file.trashed = true;
      if (change.inheritedPermissionsDisabled === true) file.inheritedPermissionsDisabled = true;
      return json(200, resource(file));
    }

    if (op === 'start') {
      const metadata = (text ? JSON.parse(text) : {}) as Record<string, unknown>;
      const total = Number(request.headers['x-upload-content-length']);
      if (!Number.isFinite(total)) this.violations.push('an upload started without its size');
      if (fileId) {
        if (!visible(file)) return fail(404, 'notFound', `File not found: ${fileId}.`);
      } else {
        this.checkNewFile(query, metadata);
      }
      const used = [...account.files.values()].reduce((sum, one) => sum + one.content.length, account.usedElsewhere);
      if (account.limit !== null && used + total > account.limit) return fail(403, 'storageQuotaExceeded', 'The user\'s Drive storage quota has been exceeded.');
      const sessionId = id(40);
      this.sessions.set(sessionId, { account: account.email, fileId: fileId ?? null, metadata: { ...metadata, clientId: token.clientId }, total, received: [], receivedBytes: 0 });
      // Google answers with the address of the session on the host that was asked.
      const origin = String(request.headers['x-fake-origin'] ?? this.url);
      // For a new version of a file the address keeps the file in its path. Google documents
      // only the answer for a new file; this form is the one the app must also cope with.
      return answer(200, { location: `${origin}/upload/drive/v3/files${fileId ? `/${fileId}` : ''}?uploadType=resumable&upload_id=${sessionId}` });
    }
  }

  /** Pages of a list are at most this long; two in tests of paging. */
  pageSize = 100;

  private opOf(method: string, path: string, query: Record<string, string>, headers: http.IncomingHttpHeaders): FakeOp | 'unknown' {
    if (method === 'OPTIONS') return 'about'; // never reaches the switch
    if (path.includes('/permissions')) {
      this.violations.push(`a request about sharing: ${method} ${path}`);
      return 'unknown';
    }
    if (method === 'GET' && path === '/gsi/client') return 'gsi';
    if (method === 'GET' && path === '/o/oauth2/v2/auth') return 'consent';
    if (method === 'POST' && path === '/token') return 'token';
    if (method === 'POST' && path === '/revoke') return 'revoke';
    if (method === 'GET' && path === '/drive/v3/about') return 'about';
    if (method === 'GET' && path === '/drive/v3/files') return 'list';
    if (method === 'POST' && path === '/drive/v3/files') return 'create-folder';
    if (method === 'GET' && /^\/drive\/v3\/files\/[^/]+$/.test(path)) return query.alt === 'media' ? 'download' : 'read';
    if (method === 'PATCH' && /^\/drive\/v3\/files\/[^/]+$/.test(path)) return 'update';
    if (method === 'PUT' && /^\/upload\/drive\/v3\/files(\/[^/]+)?$/.test(path) && query.upload_id) {
      return /^bytes \*\//.test(String(headers['content-range'] ?? '')) ? 'ask' : 'part';
    }
    if (query.uploadType === 'resumable' && ((method === 'POST' && path === '/upload/drive/v3/files') || (method === 'PATCH' && /^\/upload\/drive\/v3\/files\/[^/]+$/.test(path)))) return 'start';
    return 'unknown';
  }

  private faultFor(op: FakeOp | 'unknown'): FaultAction | null {
    for (const fault of this.faults) {
      if (fault.op !== op) continue;
      fault.seen += 1;
      if (fault.seen <= (fault.skip ?? 0)) continue;
      if (fault.seen > (fault.skip ?? 0) + (fault.times ?? 1)) continue;
      return fault.action;
    }
    return null;
  }

  private record(op: FakeOp | 'unknown', request: http.IncomingMessage, url: URL, query: Record<string, string>, body: string, bytes: number, status: number): void {
    this.requests.push({ op, method: request.method ?? '', path: url.pathname, query, headers: request.headers, body, bytes, status });
  }

  private cors(request: http.IncomingMessage): Record<string, string> {
    const origin = request.headers.origin;
    if (!origin) return {};
    return {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET,POST,PUT,PATCH,OPTIONS',
      'access-control-allow-headers': String(request.headers['access-control-request-headers'] ?? 'authorization,content-type,content-range,range,x-upload-content-type,x-upload-content-length'),
      'access-control-expose-headers': 'location,range,content-range',
      vary: 'origin',
    };
  }

  private checkSecrets(...texts: string[]): void {
    for (const text of texts) {
      const decoded = safeDecode(text);
      for (const secret of this.secrets) {
        if (secret && (text.includes(secret) || decoded.includes(secret))) this.violations.push(`"${secret}" is in an address or a header`);
      }
    }
  }

  /** The rules for every new file and folder. */
  private checkNewFile(query: Record<string, string>, metadata: Record<string, unknown>): void {
    if (query.ignoreDefaultVisibility !== 'true') this.violations.push('a file made without ignoreDefaultVisibility=true');
    const name = String(metadata.name ?? '');
    for (const secret of this.secrets) if (secret && name.includes(secret)) this.violations.push(`"${secret}" is in the name of a file`);
    for (const key of ['description', 'contentHints', 'properties', 'permissions', 'indexableText']) {
      if (key in metadata) this.violations.push(`a new file with ${key}`);
    }
  }

  private tokenOf(request: http.IncomingMessage): Token | null {
    const value = /^Bearer (.+)$/.exec(String(request.headers.authorization ?? ''))?.[1];
    const token = value ? this.tokens.get(value) : undefined;
    return token && token.expiresAt > Date.now() ? token : null;
  }

  private newAccessToken(account: string, clientId: string): string {
    const value = `ya29.fake-${id(40)}`;
    this.tokens.set(value, { account, clientId, expiresAt: Date.now() + this.tokenSeconds * 1000 });
    this.secrets.add(value);
    return value;
  }

  private newFile(account: FakeAccount, clientId: string, metadata: Record<string, unknown>, content: Buffer): FakeFile {
    const file: FakeFile = {
      id: id(33),
      name: String(metadata.name ?? 'Untitled'),
      mimeType: String(metadata.mimeType ?? 'application/zip'),
      parents: Array.isArray(metadata.parents) ? metadata.parents.map(String) : ['root-of-my-drive'],
      appProperties: { ...(metadata.appProperties as Record<string, string> | undefined) },
      content,
      trashed: false,
      shared: false,
      ownedByMe: true,
      headRevisionId: id(20),
      version: 1,
      modifiedTime: new Date().toISOString(),
      revisions: 1,
    };
    // A folder moved into a shared one passes its sharing on to new files, unless limited.
    const parent = account.files.get(file.parents[0] ?? '');
    if (parent?.shared && !parent.inheritedPermissionsDisabled) file.shared = true;
    account.files.set(file.id, file);
    this.madeBy.set(file.id, clientId);
    return file;
  }

  private replaceContent(file: FakeFile, content: Buffer, metadata: Record<string, unknown>): void {
    file.content = content;
    file.headRevisionId = id(20);
    file.version += 1;
    file.revisions += 1;
    file.modifiedTime = new Date(Math.max(Date.now(), Date.parse(file.modifiedTime) + 1)).toISOString();
    if (metadata.appProperties) file.appProperties = { ...file.appProperties, ...(metadata.appProperties as Record<string, string>) };
  }

  // ----- sign-in ---------------------------------------------------------------------------

  private async consentScreen(query: Record<string, string>, answer: (status: number, headers: Record<string, string>, content?: string) => Promise<void>): Promise<void> {
    const html = (body: string) => answer(200, { 'content-type': 'text/html; charset=UTF-8' }, `<!doctype html><meta charset="utf-8"><title>Sign in - Google Accounts</title><body style="font-family:sans-serif;padding:24px">${body}`);
    if (query.scope !== DRIVE_FILE_SCOPE) this.violations.push(`asked for more than drive.file: ${query.scope}`);
    const granted = this.consent.mode === 'without-drive' ? 'openid' : DRIVE_FILE_SCOPE;
    const account = this.consent.account;

    if (query.response_type === 'token') {
      // The web page: the token goes back to the window that opened this one.
      if (query.client_id !== this.clients.web.id) return html('<h1>Error 401: invalid_client</h1>');
      if (!this.webOrigins.includes(query.origin ?? '')) return html('<h1>Error 400: origin_mismatch</h1>');
      const token = this.newAccessToken(account, this.clients.web.id);
      const allow = { access_token: token, token_type: 'Bearer', expires_in: this.tokenSeconds, scope: granted, prompt: 'consent' };
      const deny = { error: 'access_denied' };
      const send = (message: object) => `window.opener.postMessage(${JSON.stringify({ fakeGoogle: true, ...message })}, ${JSON.stringify(query.origin)}); window.close();`;
      if (this.consent.mode === 'wait') {
        return html(`<h1>AirQ Competition Helpers wants to access your Google Account</h1><p id="account">${account}</p>
          <button id="allow" onclick='${send(allow)}'>Continue</button> <button id="deny" onclick='${send(deny)}'>Cancel</button>`);
      }
      return html(`<script>${send(this.consent.mode === 'deny' ? deny : allow)}</script>`);
    }

    // A desktop app: a one-time code goes to the address the app listens on.
    const back = new URL(query.redirect_uri ?? 'http://127.0.0.1:9/');
    if (query.client_id !== this.clients.desktop.id) return html('<h1>Error 401: invalid_client</h1>');
    if (back.protocol !== 'http:' || back.hostname !== '127.0.0.1' || !back.port) this.violations.push(`the answer would not go to 127.0.0.1 with a port: ${query.redirect_uri}`);
    if (query.response_type !== 'code') this.violations.push('a desktop sign-in without response_type=code');
    if (query.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(query.code_challenge ?? '')) this.violations.push('a desktop sign-in without PKCE (S256)');
    if (!query.state || query.state.length < 16) this.violations.push('a desktop sign-in without a state worth the name');
    if (this.consent.mode === 'deny') {
      back.searchParams.set('error', 'access_denied');
    } else {
      const code = `4/0A${id(50)}`;
      this.codes.set(code, { account, clientId: query.client_id, redirectUri: query.redirect_uri, challenge: query.code_challenge, used: false, granted });
      back.searchParams.set('code', code);
      back.searchParams.set('scope', granted);
    }
    back.searchParams.set('state', query.state ?? '');
    if (this.consent.mode === 'wait') return html(`<a id="allow" href="${back.href}">Continue</a>`);
    return answer(302, { location: back.href });
  }

  private async tokenEndpoint(form: URLSearchParams, json: (status: number, value: unknown) => Promise<void>): Promise<void> {
    const refuse = (error: string, description: string) => json(400, { error, error_description: description });
    if (form.get('client_id') !== this.clients.desktop.id || form.get('client_secret') !== this.clients.desktop.secret) {
      return json(401, { error: 'invalid_client', error_description: 'The OAuth client was not found.' });
    }
    if (form.get('grant_type') === 'authorization_code') {
      const code = this.codes.get(form.get('code') ?? '');
      if (!code || code.used) return refuse('invalid_grant', 'Bad Request');
      code.used = true;
      if (code.redirectUri !== form.get('redirect_uri')) return refuse('redirect_uri_mismatch', 'Bad Request');
      const challenge = crypto.createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      if (challenge !== code.challenge) return refuse('invalid_grant', 'Invalid code verifier.');
      const refresh = `1//0fake-${id(60)}`;
      this.refreshTokens.set(refresh, { account: code.account, clientId: code.clientId });
      this.secrets.add(refresh);
      // The answer names what the user really granted, which may be less than was asked for.
      return json(200, { access_token: this.newAccessToken(code.account, code.clientId), expires_in: this.tokenSeconds, refresh_token: refresh, scope: code.granted, token_type: 'Bearer' });
    }
    if (form.get('grant_type') === 'refresh_token') {
      const known = this.refreshTokens.get(form.get('refresh_token') ?? '');
      if (!known) return refuse('invalid_grant', 'Token has been expired or revoked.');
      return json(200, { access_token: this.newAccessToken(known.account, known.clientId), expires_in: this.tokenSeconds, scope: DRIVE_FILE_SCOPE, token_type: 'Bearer' });
    }
    return refuse('unsupported_grant_type', 'Invalid grant_type');
  }

  private async revokeEndpoint(form: URLSearchParams, query: Record<string, string>, json: (status: number, value: unknown) => Promise<void>): Promise<void> {
    if ('token' in query) this.violations.push('a token in the address of the revocation');
    const value = form.get('token') ?? '';
    const owner = this.tokens.get(value)?.account ?? this.refreshTokens.get(value)?.account;
    if (!owner) return json(400, { error: 'invalid_token', error_description: 'Token expired or revoked' });
    // It ends the whole permission: every token of that account, on every computer.
    this.removeGrant(owner);
    return json(200, {});
  }

  // ----- resumable upload ------------------------------------------------------------------

  private async uploadPart(
    request: http.IncomingMessage,
    query: Record<string, string>,
    body: Buffer,
    acceptBytes: number | null,
    answer: (status: number, headers: Record<string, string>, content?: string) => Promise<void>,
    json: (status: number, value: unknown) => Promise<void>,
    fail: (status: number, reason: string, message?: string) => Promise<void>,
  ): Promise<void> {
    const session = this.sessions.get(query.upload_id);
    const made = this.finished.get(query.upload_id);
    if (!session && made && !this.forgetsFinishedUploads) {
      const file = this.accounts.get(made.account)!.files.get(made.fileId);
      if (file) return json(200, resource(file));
    }
    if (!session) return fail(404, 'notFound', 'Upload session not found or expired.');
    if (this.partsNeedToken && !this.tokenOf(request)) return fail(401, 'authError', 'Invalid Credentials');
    const incomplete = () => answer(308, session.receivedBytes > 0 ? { range: `bytes=0-${session.receivedBytes - 1}` } : {});

    const range = String(request.headers['content-range'] ?? '');
    const asked = /^bytes \*\/(\d+)$/.exec(range);
    if (asked) return session.receivedBytes === session.total ? this.finishUpload(query.upload_id, session, json) : incomplete();

    const sent = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
    if (!sent || Number(sent[3]) !== session.total) {
      this.violations.push(`a part with a wrong Content-Range: ${range}`);
      return fail(400, 'badRequest', 'Invalid Content-Range');
    }
    const [first, last] = [Number(sent[1]), Number(sent[2])];
    if (first !== session.receivedBytes) {
      this.violations.push(`a part that starts at ${first}, while ${session.receivedBytes} bytes have arrived`);
      return fail(400, 'badRequest', 'Invalid range');
    }
    const isLast = last + 1 === session.total;
    if (!isLast && (last + 1 - first) % PART_UNIT !== 0) {
      this.violations.push(`a part of ${last + 1 - first} bytes, not a multiple of 256 KB`);
      return fail(400, 'badRequest', 'Chunk size must be a multiple of 262144');
    }
    // A cut connection or `acceptBytes` keeps only the beginning of the part, in whole units.
    const whole = body.length === last + 1 - first && acceptBytes === null;
    const kept = whole ? body : body.subarray(0, Math.floor(Math.min(body.length, acceptBytes ?? Infinity) / PART_UNIT) * PART_UNIT);
    session.received.push(kept);
    session.receivedBytes += kept.length;
    return whole && isLast ? this.finishUpload(query.upload_id, session, json) : incomplete();
  }

  /** The last byte has arrived: only now the file gets its content and its private fields. */
  private async finishUpload(sessionId: string, session: Session, json: (status: number, value: unknown) => Promise<void>): Promise<void> {
    const account = this.accounts.get(session.account)!;
    const content = Buffer.concat(session.received);
    const existing = session.fileId ? account.files.get(session.fileId) : undefined;
    if (session.fileId && !existing) {
      this.sessions.delete(sessionId);
      return json(404, JSON.parse(errorBody(404, 'notFound')));
    }
    if (existing) this.replaceContent(existing, content, session.metadata);
    const file = existing ?? this.newFile(account, String(session.metadata.clientId), session.metadata, content);
    this.sessions.delete(sessionId);
    this.finished.set(sessionId, { account: account.email, fileId: file.id });
    return json(existing ? 200 : 201, resource(file));
  }
}

/** A file as the API shows it. */
function resource(file: FakeFile): Record<string, unknown> {
  return {
    kind: 'drive#file',
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    parents: file.parents,
    appProperties: file.appProperties,
    trashed: file.trashed,
    shared: file.shared,
    ownedByMe: file.ownedByMe,
    ...(file.driveId ? { driveId: file.driveId } : {}),
    ...(file.inheritedPermissionsDisabled ? { inheritedPermissionsDisabled: true } : {}),
    modifiedTime: file.modifiedTime,
    version: String(file.version),
    ...(file.mimeType === FOLDER_TYPE ? {} : { size: String(file.content.length), headRevisionId: file.headRevisionId }),
  };
}

/**
 * The few searches the app needs, as a test of a file; null for anything else. Terms joined
 * by `and`: `trashed = false`, `mimeType = '…'`, `appProperties has { key='…' and value='…' }`.
 */
function parseQuery(q: string): ((file: FakeFile) => boolean) | null {
  const tests: Array<(file: FakeFile) => boolean> = [];
  let rest = q.trim();
  while (rest) {
    let match: RegExpExecArray | null;
    if ((match = /^trashed\s*=\s*false/.exec(rest))) tests.push((file) => !file.trashed);
    else if ((match = /^mimeType\s*(!?=)\s*'([^']*)'/.exec(rest))) {
      const [, sign, type] = match;
      tests.push((file) => (file.mimeType === type) === (sign === '='));
    } else if ((match = /^appProperties has \{\s*key\s*=\s*'([^']*)'\s+and\s+value\s*=\s*'([^']*)'\s*\}/.exec(rest))) {
      const [, key, value] = match;
      tests.push((file) => file.appProperties[key!] === value);
    } else return null;
    rest = rest.slice(match[0].length).trim();
    if (rest && !/^and\s/.test(rest)) return null;
    rest = rest.replace(/^and\s+/, '');
  }
  return tests.length > 0 ? (file) => tests.every((test) => test(file)) : null;
}

const safeDecode = (text: string): string => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
};

/** The body of a request, or its first `limit` bytes when the connection is to be cut. */
function readBody(request: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve) => {
    const parts: Buffer[] = [];
    let size = 0;
    const done = () => resolve(Buffer.concat(parts).subarray(0, Number.isFinite(limit) ? limit : undefined));
    request.on('data', (part: Buffer) => {
      parts.push(part);
      size += part.length;
      if (size >= limit) {
        request.removeAllListeners('data');
        done();
      }
    });
    request.on('end', done);
    request.on('error', done);
  });
}

/** Start a stand-in with one account; the usual beginning of a test. */
export async function startFakeGoogle(options: FakeGoogleOptions & { account?: string } = {}): Promise<FakeGoogle> {
  const fake = await new FakeGoogle(options).start();
  fake.addAccount(options.account ?? 'jana.novakova@example.com');
  return fake;
}
