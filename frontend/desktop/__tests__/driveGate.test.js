// The closed list of requests a page of the Windows app may send to Google Drive
// (2027-01-01). The requests are made by the code the web uses, so the test runs that
// very code through the gate, against the stand-in for Google.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { ABOUT_FIELDS, FILE_FIELDS, FOLDER_TYPE } from '../../shared-drive/src/answers';
import { bridgeFetch, driveHttp, isUploadAddress, BACKUP_FOLDER_NAME, backupFileName, DriveError } from '../../shared-drive/src/index';
import { EMAIL, startGoogle } from './support/google.js';

const require = createRequire(import.meta.url);
const gateModule = require('../lib/driveGate.js');
const { createDriveGate, checkRequest, PAGE_API } = gateModule;

const PROPS = { code: 'K7M2', name: 'Plzeňský pohár 2027', format: '3', from: 'windows', run: 'a'.repeat(24) };
const FOLDER = '1AbCdEfGhIjKlMnOp';
const bytes = (length, fill = 7) => new Uint8Array(length).fill(fill);
const ABOUT = { method: 'GET', url: `${PAGE_API}/drive/v3/about?fields=${encodeURIComponent(ABOUT_FIELDS)}`, headers: {} };

let google;
/** The token the main process has; null when nobody is signed in. */
let token;
let gate;
let send;
let log;
/** What the page sent and got back for each request, to see that no secret is in it. */
let answers;
const keeper = () => ({ accessToken: async () => (token ? { token } : { signedOut: true }), dropAccess: vi.fn() });

beforeEach(async () => {
  google = await startGoogle();
  google.fake.secrets.add(PROPS.name);
  token = google.fake.issueToken(EMAIL, 'desktop');
  log = { warn: vi.fn() };
  gate = createDriveGate({ endpoints: google.endpoints, tokens: keeper(), fetch, log });
  answers = [];
  const request = async (raw) => {
    const answer = await gate.request(raw);
    answers.push({ raw, answer });
    return answer;
  };
  // Exactly what a page of the app does: the web's own requests, with the bridge in the place of `fetch`.
  send = driveHttp({ token: () => 'kept-in-the-main-process', fetch: bridgeFetch({ request }) });
});
afterEach(async () => {
  expect(google.fake.violations).toEqual([]);
  await google.stop();
});

describe('what the gate knows by heart', () => {
  it('is the same as what the shared code asks for', () => {
    expect(gateModule.FILE_FIELDS).toBe(FILE_FIELDS);
    expect(gateModule.ABOUT_FIELDS).toBe(ABOUT_FIELDS);
    expect(gateModule.FOLDER_TYPE).toBe(FOLDER_TYPE);
    expect(gateModule.BACKUP_FOLDER_NAME).toBe(BACKUP_FOLDER_NAME);
    expect(gateModule.BACKUP_FILE_NAME.test(backupFileName('K7M2'))).toBe(true);
    expect(PAGE_API).toBe('https://www.googleapis.com');
  });
});

describe('every request of the backup', () => {
  it('passes the gate and does at Google what it does on the web', async () => {
    expect((await send.about()).email).toBe(EMAIL);
    const folder = await send.createFolder(BACKUP_FOLDER_NAME);
    expect(await send.limitFolder(folder.id)).toEqual(expect.any(Boolean));
    expect((await send.list('folder')).files.map(({ id }) => id)).toEqual([folder.id]);

    const content = bytes(300_000);
    const upload = await send.start({ folderId: folder.id, name: backupFileName('K7M2') }, content.length, PROPS);
    expect(await send.ask(upload, content.length)).toEqual({ status: 'more', received: 0 });
    // Google takes parts in multiples of 256 KiB, except the last.
    const first = await send.sendPart(upload, 0, content.slice(0, 262_144), content.length);
    expect(first).toEqual({ status: 'more', received: 262_144 });
    const done = await send.sendPart(upload, 262_144, content.slice(262_144), content.length);
    expect(done).toMatchObject({ status: 'done', file: { name: 'AirQ záloha K7M2.zip', size: content.length, exposed: false, props: PROPS } });
    const file = done.file;

    expect((await send.read(file.id)).id).toBe(file.id);
    expect((await send.list('backup')).files.map(({ id }) => id)).toEqual([file.id]);
    expect(await send.downloadPart(file.id, 10, 20)).toEqual(bytes(10));

    // A new version over the same file.
    const again = await send.start({ fileId: file.id }, 5, { ...PROPS, run: 'b'.repeat(24) });
    expect(await send.sendPart(again, 0, bytes(5, 9), 5)).toMatchObject({ status: 'done', file: { id: file.id, size: 5 } });

    google.fake.filesOf(EMAIL).find(({ id }) => id === file.id).trashed = true;
    expect((await send.list('backup')).files).toEqual([]);
    expect(await send.read('doesNotExist123')).toBeNull();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('never hands the page a token or the real address of an upload', async () => {
    const folder = await send.createFolder(BACKUP_FOLDER_NAME);
    await send.start({ folderId: folder.id, name: backupFileName('K7M2') }, 10, PROPS);
    expect(google.fake.requests.filter(({ op }) => op === 'start')).toHaveLength(1);
    const location = answers.at(-1).answer.headers.location;
    expect(location).toMatch(/^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?upload_id=[0-9a-f-]{36}$/);
    expect(isUploadAddress(PAGE_API, location)).toBe(true);
    for (const { raw, answer } of answers) {
      const seen = JSON.stringify({ ...answer, body: Buffer.from(answer.body).toString() });
      expect(seen).not.toContain(token);
      expect(seen).not.toContain(new URL(google.fake.url).port);
      expect(Object.keys(answer.headers).every((name) => ['location', 'range'].includes(name))).toBe(true);
      // And the page sent none: the placeholder stays on its side.
      expect(JSON.stringify(raw.headers)).not.toMatch(/authorization|kept-in-the-main-process/i);
    }
  });

  it('answers as signed out when there is no sign-in, without asking Google', async () => {
    token = null;
    await expect(send.about()).rejects.toMatchObject({ kind: 'sign-in' });
    expect(google.fake.requests).toEqual([]);
  });

  it('lets a started upload go on after the sign-in has ended', async () => {
    const folder = await send.createFolder(BACKUP_FOLDER_NAME);
    const upload = await send.start({ folderId: folder.id, name: backupFileName('K7M2') }, 5, PROPS);
    token = null;
    expect(await send.sendPart(upload, 0, bytes(5), 5)).toMatchObject({ status: 'done' });
  });

  it('gets a new token and tries once more when Google refuses the one it had', async () => {
    const stale = token;
    google.fake.expireAccessTokens();
    const fresh = google.fake.issueToken(EMAIL, 'desktop');
    let current = stale;
    const tokens = { accessToken: async () => ({ token: current }), dropAccess: vi.fn((dropped) => { if (dropped === stale) current = fresh; }) };
    const own = createDriveGate({ endpoints: google.endpoints, tokens, fetch, log });
    expect((await own.request(ABOUT)).status).toBe(200);
    expect(tokens.dropAccess.mock.calls).toEqual([[stale]]);
    expect(google.fake.requests.filter(({ op }) => op === 'about').map(({ status }) => status)).toEqual([401, 200]);

    // When the new one is refused too, the page hears it; there is no third try.
    const stuck = { accessToken: async () => ({ token: stale }), dropAccess: vi.fn() };
    expect((await createDriveGate({ endpoints: google.endpoints, tokens: stuck, fetch, log }).request(ABOUT)).status).toBe(401);
    expect(stuck.dropAccess).toHaveBeenCalledOnce();
  });

  it('says "offline" when Google cannot be reached, or the token could not be renewed for that reason', async () => {
    const dead = createDriveGate({ endpoints: google.endpoints, tokens: keeper(), fetch: async () => { throw new TypeError('fetch failed'); }, log });
    expect(await dead.request(ABOUT)).toEqual({ offline: true });
    const waiting = createDriveGate({ endpoints: google.endpoints, tokens: { accessToken: async () => ({ offline: true }), dropAccess() {} }, fetch, log });
    expect(await waiting.request(ABOUT)).toEqual({ offline: true });
    await expect(driveHttp({ token: () => 'x', fetch: bridgeFetch({ request: dead.request }) }).about()).rejects.toMatchObject({ kind: 'offline' });
  });

  it('does not follow Google anywhere else: the token would go there too', async () => {
    const elsewhere = vi.fn();
    const asked = vi.fn(async (address, init) => {
      if (String(address).includes('elsewhere')) elsewhere();
      return fetch(address, init);
    });
    google.fake.fault({ op: 'about', action: { status: 302, reason: 'moved' } });
    const redirecting = createDriveGate({ endpoints: google.endpoints, tokens: keeper(), log, fetch: asked });
    const answer = await redirecting.request(ABOUT);
    expect(asked.mock.calls[0][1].redirect).toBe('manual');
    expect(answer.status).toBe(302);
    expect(answer.headers).toEqual({});
    expect(elsewhere).not.toHaveBeenCalled();
  });

  it('refuses an upload whose address is not Google’s own', async () => {
    const elsewhere = createDriveGate({
      endpoints: google.endpoints, tokens: keeper(), log,
      fetch: async () => new Response('', { status: 200, headers: { location: 'https://uploads.example.com/upload/drive/v3/files?upload_id=x' } }),
    });
    const answer = await elsewhere.request({
      method: 'POST', url: `${PAGE_API}/upload/drive/v3/files?uploadType=resumable&ignoreDefaultVisibility=true&fields=${encodeURIComponent(FILE_FIELDS)}`,
      headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'application/zip', 'x-upload-content-length': '10' },
      body: JSON.stringify({ name: backupFileName('K7M2'), parents: [FOLDER], mimeType: 'application/zip', appProperties: { airq: 'backup', ...PROPS } }),
    });
    expect(answer.status).toBe(502);
    expect(answer.headers.location).toBeUndefined();
  });
});

describe('anything else', () => {
  const fields = `fields=${encodeURIComponent(FILE_FIELDS)}`;
  const jsonHeaders = { 'content-type': 'application/json; charset=UTF-8' };
  const startHeaders = { ...jsonHeaders, 'x-upload-content-type': 'application/zip', 'x-upload-content-length': '10' };
  const newFile = (change = {}) => JSON.stringify({ name: backupFileName('K7M2'), parents: [FOLDER], mimeType: 'application/zip', appProperties: { airq: 'backup', ...PROPS }, ...change });
  const startUrl = `${PAGE_API}/upload/drive/v3/files?uploadType=resumable&ignoreDefaultVisibility=true&${fields}`;
  const listUrl = (q) => `${PAGE_API}/drive/v3/files?q=${encodeURIComponent(q)}&spaces=drive&pageSize=100&orderBy=modifiedTime%20desc&fields=${encodeURIComponent(`nextPageToken,files(${FILE_FIELDS})`)}`;

  it.each([
    ['sharing a file', { method: 'POST', url: `${PAGE_API}/drive/v3/files/${FOLDER}/permissions`, headers: jsonHeaders, body: '{"role":"reader","type":"anyone"}' }],
    ['reading who a file is shared with', { method: 'GET', url: `${PAGE_API}/drive/v3/files/${FOLDER}/permissions`, headers: {} }],
    ['asking for the permissions among the fields', { method: 'GET', url: `${PAGE_API}/drive/v3/files/${FOLDER}?fields=id,permissions`, headers: {} }],
    ['asking for a link to the content', { method: 'GET', url: `${PAGE_API}/drive/v3/files/${FOLDER}?fields=webContentLink`, headers: {} }],
    ['deleting for good', { method: 'DELETE', url: `${PAGE_API}/drive/v3/files/${FOLDER}`, headers: {} }],
    ['emptying the bin', { method: 'DELETE', url: `${PAGE_API}/drive/v3/files/trash`, headers: {} }],
    ['listing everything the app can see', { method: 'GET', url: listUrl('trashed = false'), headers: {} }],
    ['listing with other people’s drives', { method: 'GET', url: `${PAGE_API}/drive/v3/files?q=x&corpora=allDrives`, headers: {} }],
    ['renaming a file', { method: 'PATCH', url: `${PAGE_API}/drive/v3/files/${FOLDER}?${fields}`, headers: jsonHeaders, body: '{"name":"Plzeňský pohár 2027.zip"}' }],
    ['a change with something added', { method: 'PATCH', url: `${PAGE_API}/drive/v3/files/${FOLDER}?${fields}`, headers: jsonHeaders, body: '{"trashed":true,"name":"x"}' }],
    ['moving a backup to the bin', { method: 'PATCH', url: `${PAGE_API}/drive/v3/files/${FOLDER}?${fields}`, headers: jsonHeaders, body: JSON.stringify({ trashed: true }) }],
    ['taking a file out of the bin', { method: 'PATCH', url: `${PAGE_API}/drive/v3/files/${FOLDER}?${fields}`, headers: jsonHeaders, body: '{"trashed":false}' }],
    ['moving a file to another folder', { method: 'PATCH', url: `${PAGE_API}/drive/v3/files/${FOLDER}?${fields}&addParents=${FOLDER}`, headers: jsonHeaders, body: '{"trashed":true}' }],
    ['copying a file', { method: 'POST', url: `${PAGE_API}/drive/v3/files/${FOLDER}/copy`, headers: jsonHeaders, body: '{}' }],
    ['a folder with a name of its own', { method: 'POST', url: `${PAGE_API}/drive/v3/files?ignoreDefaultVisibility=true&${fields}`, headers: jsonHeaders, body: JSON.stringify({ name: 'Plzeň', mimeType: FOLDER_TYPE, appProperties: { airq: 'folder' } }) }],
    ['a folder visible to the whole company', { method: 'POST', url: `${PAGE_API}/drive/v3/files?${fields}`, headers: jsonHeaders, body: JSON.stringify({ name: BACKUP_FOLDER_NAME, mimeType: FOLDER_TYPE, appProperties: { airq: 'folder' } }) }],
    ['a backup named after the competition', { method: 'POST', url: startUrl, headers: startHeaders, body: newFile({ name: 'Plzeňský pohár 2027.zip' }) }],
    ['a backup outside a folder', { method: 'POST', url: startUrl, headers: startHeaders, body: newFile({ parents: [] }) }],
    ['a backup in two folders', { method: 'POST', url: startUrl, headers: startHeaders, body: newFile({ parents: [FOLDER, FOLDER] }) }],
    ['a backup that is not a zip', { method: 'POST', url: startUrl, headers: startHeaders, body: newFile({ mimeType: 'text/html' }) }],
    ['a backup with a field of its own', { method: 'POST', url: startUrl, headers: startHeaders, body: newFile({ description: 'Plzeň' }) }],
    ['a backup with a private field of its own', { method: 'POST', url: startUrl, headers: startHeaders, body: newFile({ appProperties: { airq: 'backup', ...PROPS, extra: 'x' } }) }],
    ['a backup with a name too long for its field', { method: 'POST', url: startUrl, headers: startHeaders, body: newFile({ appProperties: { airq: 'backup', ...PROPS, name: 'ž'.repeat(70) } }) }],
    ['a backup visible to the whole company', { method: 'POST', url: startUrl.replace('&ignoreDefaultVisibility=true', ''), headers: startHeaders, body: newFile() }],
    ['an upload in one go', { method: 'POST', url: startUrl.replace('resumable', 'multipart'), headers: startHeaders, body: newFile() }],
    ['an upload without its size', { method: 'POST', url: startUrl, headers: jsonHeaders, body: newFile() }],
    ['an upload to an address the gate did not give', { method: 'PUT', url: `${PAGE_API}/upload/drive/v3/files?upload_id=somebody-elses`, headers: { 'content-range': 'bytes 0-4/5' }, body: bytes(5) }],
    ['another host', { method: 'GET', url: ABOUT.url.replace('www.googleapis.com', 'www.googleapis.com.example.com'), headers: {} }],
    ['plain http', { method: 'GET', url: ABOUT.url.replace('https:', 'http:'), headers: {} }],
    ['a name and a password in the address', { method: 'GET', url: ABOUT.url.replace('https://', 'https://name:word@'), headers: {} }],
    ['another API of Google', { method: 'GET', url: `${PAGE_API}/oauth2/v3/userinfo`, headers: {} }],
    ['a path that climbs out', { method: 'GET', url: `${PAGE_API}/drive/v3/files/..%2F..%2Fabout?${fields}`, headers: {} }],
    ['the same parameter twice', { method: 'GET', url: `${ABOUT.url}&fields=*`, headers: {} }],
    ['a download without a range', { method: 'GET', url: `${PAGE_API}/drive/v3/files/${FOLDER}?alt=media`, headers: {} }],
    ['a body that is not JSON', { method: 'PATCH', url: `${PAGE_API}/drive/v3/files/${FOLDER}?${fields}`, headers: jsonHeaders, body: 'trashed=true' }],
    ['nothing at all', null],
    ['a text', 'GET /drive/v3/about'],
    ['no headers', { method: 'GET', url: ABOUT.url }],
  ])('is refused: %s', async (_what, request) => {
    expect(checkRequest(request, () => false)).toBeNull();
    const answer = await gate.request(request);
    expect(answer.status).toBe(403);
    // Google was not asked, and the log says no more than that something was refused.
    expect(google.fake.requests).toEqual([]);
    expect(log.warn.mock.calls).toEqual([['Drive: a request outside the list was refused']]);
    // The page takes it as a refusal, not as a lost connection to try again.
    const error = await driveHttp({ token: () => 'x', fetch: async () => new Response(answer.body, { status: answer.status }) }).about().catch((caught) => caught);
    expect(error).toBeInstanceOf(DriveError);
    expect(error.kind).toBe('refused');
  });

  it('lets the two searches of the app through, in any order of their parts', () => {
    const backups = "appProperties has { key='airq' and value='backup' } and trashed = false and mimeType != 'application/vnd.google-apps.folder'";
    expect(checkRequest({ method: 'GET', url: listUrl(backups), headers: {} }, () => false)).toMatchObject({ kind: 'list' });
    const reordered = new URL(listUrl(backups));
    reordered.search = new URLSearchParams([...reordered.searchParams].reverse()).toString();
    expect(checkRequest({ method: 'GET', url: reordered.href, headers: {} }, () => false)).toMatchObject({ kind: 'list' });
    expect(checkRequest({ method: 'GET', url: `${listUrl(backups)}&pageToken=next-page`, headers: {} }, () => false)).toMatchObject({ kind: 'list' });
    expect(checkRequest({ method: 'GET', url: listUrl(backups.replace('and trashed = false ', '')), headers: {} }, () => false)).toBeNull();
  });

  it('passes on only the headers it has checked itself', () => {
    const download = { method: 'GET', url: `${PAGE_API}/drive/v3/files/${FOLDER}?alt=media` };
    const checked = checkRequest({ ...download, headers: { range: 'bytes=0-9', authorization: 'Bearer of-the-page', cookie: 'a=b', 'x-goog-user-project': 'other' } }, () => false);
    expect(checked.headers).toEqual({ range: 'bytes=0-9' });
    expect(checkRequest({ ...download, headers: { range: 'bytes=0-9, 20-30' } }, () => false)).toBeNull();
  });

  it('forgets the addresses of uploads when the user signs out', async () => {
    const folder = await send.createFolder(BACKUP_FOLDER_NAME);
    const upload = await send.start({ folderId: folder.id, name: backupFileName('K7M2') }, 5, PROPS);
    gate.forgetUploads();
    await expect(send.sendPart(upload, 0, bytes(5), 5)).rejects.toMatchObject({ kind: 'refused' });
  });
});
