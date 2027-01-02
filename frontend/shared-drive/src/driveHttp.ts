/**
 * `DriveSend` over HTTP, as a web page talks to Google: the only place in the page that
 * knows the addresses of the Drive API. The Windows app has its own in the main process
 * (desktop/lib/driveGate.js); a test runs both against the same stand-in and compares.
 *
 * Documentation, read 2027-01-01: developers.google.com/workspace/drive/api, the pages
 * `guides/manage-uploads`, `guides/search-files`, `guides/properties`, `guides/handle-errors`
 * and `reference/rest/v3/files` and `about`.
 */
import { ABOUT_FIELDS, FILE_FIELDS, FOLDER_TYPE, driveAbout, driveFile, failureOf, isDriveId, reasonOf } from './answers';
import { GOOGLE } from './config';
import { DriveError, type DriveSend, type PartAnswer, type UploadId } from './types';

export interface DriveHttpOptions {
  /** The access token, or null when the permission has ended. Asked for before every request. */
  token: () => string | null;
  /** Address of the API; the tests pass the stand-in. */
  api?: string;
  fetch?: typeof fetch;
}

/** The search for what the app has made itself, by its private mark. */
const ours = (kind: 'backup' | 'folder'): string =>
  `appProperties has { key='airq' and value='${kind}' } and trashed = false and mimeType ${kind === 'folder' ? '=' : '!='} '${FOLDER_TYPE}'`;

/** How far an upload is, from the `Range` of an answer 308: `bytes=0-41` means 42 bytes. */
function received(range: string | null): number {
  if (range === null) return 0; // documented: no Range, no bytes
  const last = /^bytes=0-(\d+)$/.exec(range)?.[1];
  if (last === undefined) throw new DriveError('bad-answer', 'range');
  return Number(last) + 1;
}

/**
 * Whether `address` is an upload of the Drive API at `api`. For a new version of a file
 * Google may keep the id of the file in the path; nothing else is accepted.
 */
export function isUploadAddress(api: string, address: string): boolean {
  if (!address.startsWith(`${api}/upload/drive/v3/files`)) return false;
  return /^(\/[A-Za-z0-9_-]{1,128})?\?[^#]*\bupload_id=[^&#]+/.test(address.slice(`${api}/upload/drive/v3/files`.length));
}

export function driveHttp({ token, api = GOOGLE.api, fetch: send = globalThis.fetch.bind(globalThis) }: DriveHttpOptions): DriveSend {
  /** Addresses of uploads in progress. They alone are enough to write, so they never leave this function. */
  const uploads = new Map<UploadId, string>();

  /** One request. The token goes in a header, never in the address. */
  async function call(method: string, url: string, init: { headers?: Record<string, string>; body?: BodyInit; auth?: boolean } = {}): Promise<Response> {
    const bearer = token();
    if (init.auth !== false && bearer === null) throw new DriveError('sign-in', 'no-token');
    try {
      return await send(url, {
        method,
        headers: { ...(bearer !== null && init.auth !== false ? { authorization: `Bearer ${bearer}` } : {}), ...init.headers },
        body: init.body,
        // Nothing of the page goes with it, and nothing is kept.
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
    } catch {
      // A browser says nothing more about it than "failed".
      throw new DriveError('offline', 'network');
    }
  }

  /** Throw what a failed answer means. Only the code of the reason is kept. */
  async function refuse(response: Response): Promise<never> {
    const reason = reasonOf(await response.json().catch(() => null));
    throw new DriveError(failureOf(response.status, reason), reason ?? String(response.status));
  }

  const json = async (response: Response): Promise<unknown> => {
    if (!response.ok) await refuse(response);
    return response.json().catch(() => { throw new DriveError('bad-answer', 'json'); });
  };
  const jsonBody = (value: unknown) => ({ headers: { 'content-type': 'application/json; charset=UTF-8' }, body: JSON.stringify(value) });
  const fileUrl = (fileId: string, query = `fields=${encodeURIComponent(FILE_FIELDS)}`): string => {
    if (!isDriveId(fileId)) throw new DriveError('refused', 'file-id');
    return `${api}/drive/v3/files/${fileId}?${query}`;
  };

  /** What Google says to a part or to a question about the upload. */
  async function partAnswer(upload: UploadId, response: Response): Promise<PartAnswer> {
    if (response.status === 308) return { status: 'more', received: received(response.headers.get('range')) };
    if (response.ok) {
      uploads.delete(upload);
      return { status: 'done', file: driveFile(await response.json().catch(() => null)) };
    }
    if (response.status === 404 || response.status === 410) uploads.delete(upload);
    return refuse(response);
  }
  const addressOf = (upload: UploadId): string => {
    const address = uploads.get(upload);
    if (!address) throw new DriveError('gone', 'upload');
    return address;
  };

  return {
    about: async () => driveAbout(await json(await call('GET', `${api}/drive/v3/about?fields=${encodeURIComponent(ABOUT_FIELDS)}`))),

    async list(kind, pageToken) {
      const query = new URLSearchParams({ q: ours(kind), spaces: 'drive', pageSize: '100', orderBy: 'modifiedTime desc', fields: `nextPageToken,files(${FILE_FIELDS})` });
      if (pageToken) query.set('pageToken', pageToken);
      const answer = (await json(await call('GET', `${api}/drive/v3/files?${query}`))) as { files?: unknown; nextPageToken?: unknown };
      if (!Array.isArray(answer.files)) throw new DriveError('bad-answer', 'list');
      // One file that makes no sense must not hide the others.
      const files = answer.files.flatMap((raw) => { try { return [driveFile(raw)]; } catch { return []; } });
      return { files, ...(typeof answer.nextPageToken === 'string' && answer.nextPageToken.length < 2000 ? { next: answer.nextPageToken } : {}) };
    },

    async read(fileId) {
      const response = await call('GET', fileUrl(fileId));
      if (response.status === 404) return null;
      return driveFile(await json(response));
    },

    async createFolder(name) {
      // `ignoreDefaultVisibility`: a company Drive would otherwise show it to the whole company.
      const url = `${api}/drive/v3/files?ignoreDefaultVisibility=true&fields=${encodeURIComponent(FILE_FIELDS)}`;
      return driveFile(await json(await call('POST', url, jsonBody({ name, mimeType: FOLDER_TYPE, appProperties: { airq: 'folder' } }))));
    },

    async limitFolder(folderId) {
      const response = await call('PATCH', fileUrl(folderId), jsonBody({ inheritedPermissionsDisabled: true }));
      // Whether this permission is enough for it is not documented; the backup works without.
      if (response.status === 400 || response.status === 403) return false;
      return driveFile(await json(response)).limited;
    },

    async start(target, size, props) {
      const isNew = 'folderId' in target;
      if (isNew && !isDriveId(target.folderId)) throw new DriveError('refused', 'folder-id');
      const fields = `fields=${encodeURIComponent(FILE_FIELDS)}`;
      const url = isNew
        ? `${api}/upload/drive/v3/files?uploadType=resumable&ignoreDefaultVisibility=true&${fields}`
        : fileUrl(target.fileId, `uploadType=resumable&${fields}`).replace(`${api}/drive/`, `${api}/upload/drive/`);
      const appProperties = { airq: 'backup', ...props };
      const metadata = isNew ? { name: target.name, parents: [target.folderId], mimeType: 'application/zip', appProperties } : { appProperties };
      const { headers, body } = jsonBody(metadata);
      const response = await call(isNew ? 'POST' : 'PATCH', url, {
        headers: { ...headers, 'x-upload-content-type': 'application/zip', 'x-upload-content-length': String(size) },
        body,
      });
      if (!response.ok) await refuse(response);
      const address = response.headers.get('location');
      // The address must be Google's own: it is where the whole competition goes next.
      if (!address || !isUploadAddress(api, address)) throw new DriveError('bad-answer', 'upload-address');
      const upload = crypto.randomUUID();
      uploads.set(upload, address);
      return upload;
    },

    async sendPart(upload, from, bytes, total) {
      const response = await call('PUT', addressOf(upload), {
        // With the token while there is one; the address alone should be enough after it ends.
        auth: token() !== null,
        headers: { 'content-range': `bytes ${from}-${from + bytes.length - 1}/${total}` },
        body: bytes,
      });
      return partAnswer(upload, response);
    },

    async ask(upload, total) {
      return partAnswer(upload, await call('PUT', addressOf(upload), { auth: token() !== null, headers: { 'content-range': `bytes */${total}` } }));
    },

    async trash(fileId) {
      await json(await call('PATCH', fileUrl(fileId), jsonBody({ trashed: true })));
    },

    async downloadPart(fileId, from, to) {
      const response = await call('GET', fileUrl(fileId, 'alt=media'), { headers: { range: `bytes=${from}-${to - 1}` } });
      if (!response.ok) await refuse(response);
      const bytes = new Uint8Array(await response.arrayBuffer().catch(() => { throw new DriveError('offline', 'network'); }));
      // 200 instead of 206 is the whole file: take the part out of it.
      const part = response.status === 206 ? bytes : bytes.slice(from, to);
      if (part.length !== to - from) throw new DriveError('bad-answer', 'download-length');
      return part;
    },
  };
}
