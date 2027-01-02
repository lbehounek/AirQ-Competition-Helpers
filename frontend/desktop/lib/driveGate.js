// The only way from a page of the Windows app to Google Drive.
//
// A page hands a request here and gets the answer back; the token is added here and
// never travels to the page. The requests are made by the same code as on the web
// (shared-drive/src/driveHttp.ts), so the two cannot drift apart. This file does not
// trust that code: it lets through a CLOSED LIST of requests and refuses the rest.
//
//  - There is no request for permissions on the list, so no fault in a page can share
//    a competition or read who it is shared with.
//  - A new file can only get the neutral name `AirQ záloha XXXX.zip`, only in a
//    folder given by id, and only with the private fields the app writes.
//  - The address of an upload is enough to write to it. It stays here; the page gets
//    a made-up one that only this process can turn back.
//  - Nothing about a request or an answer is logged.
//
// The texts below must equal those of shared-drive (answers.ts, names.ts,
// driveHttp.ts); `__tests__/driveGate.test.js` compares them.

const nodeCrypto = require('crypto');

/** What the page believes it talks to. The real address is put in here. */
const PAGE_API = 'https://www.googleapis.com';

const FOLDER_TYPE = 'application/vnd.google-apps.folder';
const FILE_FIELDS = 'id,name,mimeType,size,modifiedTime,trashed,shared,ownedByMe,driveId,headRevisionId,inheritedPermissionsDisabled,appProperties';
const ABOUT_FIELDS = 'user(emailAddress,permissionId),storageQuota(limit,usage)';
const LIST_FIELDS = `nextPageToken,files(${FILE_FIELDS})`;
const BACKUP_FOLDER_NAME = 'AirQ zálohy';
const BACKUP_FILE_NAME = /^AirQ záloha [A-Z2-9]{4}\.zip$/;
/** The two searches of the app: its backups and its folders, those in the bin left out. */
const SEARCHES = new Set(['backup', 'folder'].map((kind) => (
  `appProperties has { key='airq' and value='${kind}' } and trashed = false and mimeType ${kind === 'folder' ? '=' : '!='} '${FOLDER_TYPE}'`
)));

const DRIVE_ID = /^[A-Za-z0-9_-]{8,128}$/;
const JSON_TYPE = 'application/json; charset=UTF-8';
/** More uploads than this at once never happen; the oldest is dropped. */
const MAX_UPLOADS = 16;
/** A description of a file is small. Bigger is not a description. */
const MAX_JSON_BYTES = 64 * 1024;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Whether `value` has exactly the keys `keys`, no more and no fewer. */
const hasOnly = (value, keys) => isObject(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
/** As JSON with the keys in order, so that two objects with the same content are the same text. */
const ordered = (value) => JSON.stringify(value, (_key, inner) => (
  isObject(inner) ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1))) : inner
));
const same = (a, b) => ordered(a) === ordered(b);

/** The body of a request as an object, or null when it is not small JSON. */
function jsonOf(request) {
  if (typeof request.body !== 'string' || request.body.length > MAX_JSON_BYTES || request.headers['content-type'] !== JSON_TYPE) return null;
  try {
    const value = JSON.parse(request.body);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

/** The private fields of a backup: exactly what the app writes, each in its shape. */
function isBackupProps(props) {
  return hasOnly(props, ['airq', 'code', 'name', 'format', 'from', 'run'])
    && props.airq === 'backup'
    && /^[A-Z2-9]{4}$/.test(props.code)
    && typeof props.name === 'string' && Buffer.byteLength(`name${props.name}`) <= 124
    && /^\d{1,4}$/.test(props.format)
    && (props.from === 'web' || props.from === 'windows')
    && /^[0-9a-f]{8,64}$/.test(props.run);
}

/** Headers of the start of an upload: a zip of a known size. */
const isUploadStart = (headers) => headers['x-upload-content-type'] === 'application/zip' && /^\d{1,12}$/.test(headers['x-upload-content-length'] ?? '');

/**
 * Whether a request is on the list. Returns `{ kind, method, path, query, headers, body }`
 * for Google, or null. `query` and `headers` are built here from checked values; nothing
 * the page wrote is passed on as it came.
 */
function checkRequest(request, knownUpload) {
  if (!isObject(request) || typeof request.method !== 'string' || typeof request.url !== 'string' || !isObject(request.headers)) return null;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (url.origin !== PAGE_API || url.username || url.password || url.hash) return null;
  const keys = [...url.searchParams.keys()];
  if (new Set(keys).size !== keys.length) return null;
  const query = Object.fromEntries(url.searchParams);
  const headers = request.headers;
  const file = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)?.[1];
  const uploadOver = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)?.[1];
  const pass = (kind, more = {}) => ({ kind, method: request.method, path: url.pathname, query, headers: {}, body: undefined, ...more });
  const json = (value) => ({ headers: { 'content-type': JSON_TYPE }, body: JSON.stringify(value) });

  switch (request.method) {
    case 'GET': {
      if (url.pathname === '/drive/v3/about') return same(query, { fields: ABOUT_FIELDS }) ? pass('about') : null;
      if (url.pathname === '/drive/v3/files') {
        const { pageToken, ...rest } = query;
        if (pageToken !== undefined && (pageToken.length === 0 || pageToken.length > 2000)) return null;
        const fixed = { spaces: 'drive', pageSize: '100', orderBy: 'modifiedTime desc', fields: LIST_FIELDS };
        return SEARCHES.has(rest.q) && same(rest, { ...fixed, q: rest.q }) ? pass('list') : null;
      }
      if (file && DRIVE_ID.test(file)) {
        if (same(query, { fields: FILE_FIELDS })) return pass('read');
        if (same(query, { alt: 'media' }) && /^bytes=\d{1,12}-\d{1,12}$/.test(headers.range ?? '')) return pass('download', { headers: { range: headers.range } });
      }
      return null;
    }
    case 'POST': {
      const body = jsonOf(request);
      if (url.pathname === '/drive/v3/files') {
        const folder = { name: BACKUP_FOLDER_NAME, mimeType: FOLDER_TYPE, appProperties: { airq: 'folder' } };
        return same(query, { ignoreDefaultVisibility: 'true', fields: FILE_FIELDS }) && same(body, folder) ? pass('create-folder', json(folder)) : null;
      }
      if (url.pathname === '/upload/drive/v3/files') {
        if (!same(query, { uploadType: 'resumable', ignoreDefaultVisibility: 'true', fields: FILE_FIELDS }) || !isUploadStart(headers)) return null;
        if (!hasOnly(body, ['name', 'parents', 'mimeType', 'appProperties'])) return null;
        const parentOk = Array.isArray(body.parents) && body.parents.length === 1 && DRIVE_ID.test(String(body.parents[0]));
        if (!BACKUP_FILE_NAME.test(body.name) || !parentOk || body.mimeType !== 'application/zip' || !isBackupProps(body.appProperties)) return null;
        const start = json(body);
        return pass('start', { ...start, headers: { ...start.headers, 'x-upload-content-type': 'application/zip', 'x-upload-content-length': headers['x-upload-content-length'] } });
      }
      return null;
    }
    case 'PATCH': {
      const body = jsonOf(request);
      if (file && DRIVE_ID.test(file) && same(query, { fields: FILE_FIELDS })) {
        // The two changes of a file the app ever makes: to the bin, and a folder to limited access.
        if (same(body, { trashed: true })) return pass('trash', json(body));
        if (same(body, { inheritedPermissionsDisabled: true })) return pass('limit-folder', json(body));
        return null;
      }
      if (uploadOver && DRIVE_ID.test(uploadOver)) {
        if (!same(query, { uploadType: 'resumable', fields: FILE_FIELDS }) || !isUploadStart(headers)) return null;
        if (!hasOnly(body, ['appProperties']) || !isBackupProps(body.appProperties)) return null;
        const start = json(body);
        return pass('start', { ...start, headers: { ...start.headers, 'x-upload-content-type': 'application/zip', 'x-upload-content-length': headers['x-upload-content-length'] } });
      }
      return null;
    }
    case 'PUT': {
      if (url.pathname !== '/upload/drive/v3/files' || !hasOnly(query, ['upload_id']) || !knownUpload(query.upload_id)) return null;
      const range = headers['content-range'] ?? '';
      if (/^bytes \*\/\d{1,12}$/.test(range) && request.body === undefined) return pass('ask', { upload: query.upload_id, headers: { 'content-range': range } });
      if (/^bytes \d{1,12}-\d{1,12}\/\d{1,12}$/.test(range) && request.body instanceof Uint8Array) {
        return pass('part', { upload: query.upload_id, headers: { 'content-range': range }, body: request.body });
      }
      return null;
    }
    default:
      return null;
  }
}

/** An answer made here, in the shape Google gives its errors. */
const madeUp = (status, reason) => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: new Uint8Array(Buffer.from(JSON.stringify({ error: { code: status, errors: [{ reason }] } }))),
});

/**
 * @param {object} deps
 * @param {object} deps.endpoints addresses of Google (`api` is used)
 * @param {object} deps.tokens driveTokens
 * @param {typeof fetch} deps.fetch
 * @param {object} [deps.log]
 */
function createDriveGate({ endpoints, tokens, fetch: fetchFn, log = console }) {
  /** Made-up id given to the page → the real address of the upload. */
  const uploads = new Map();

  /** Keep the real address and give back what the page gets in its place. */
  function hide(address) {
    const id = nodeCrypto.randomUUID();
    uploads.set(id, address);
    if (uploads.size > MAX_UPLOADS) uploads.delete(uploads.keys().next().value);
    return `${PAGE_API}/upload/drive/v3/files?upload_id=${id}`;
  }

  /** Whether `address` is an upload of the Drive API we talk to, and nowhere else. */
  const isUploadAddress = (address) => typeof address === 'string'
    && address.startsWith(`${endpoints.api}/upload/drive/v3/files`)
    && /^(\/[A-Za-z0-9_-]{1,128})?\?[^#]*\bupload_id=[^&#]+/.test(address.slice(`${endpoints.api}/upload/drive/v3/files`.length));

  /** One checked request to Google with `token` (or without one, for a part of an upload). */
  async function send(checked, token) {
    const address = checked.upload
      ? uploads.get(checked.upload)
      : `${endpoints.api}${checked.path}?${new URLSearchParams(checked.query)}`;
    const response = await fetchFn(address, {
      method: checked.method,
      headers: { ...checked.headers, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: checked.body,
      // Never followed: Google answers a part of an upload with 308, which is no redirect
      // at all, and a real one would take the token to another address.
      redirect: 'manual',
    });
    return { status: response.status, response, bytes: new Uint8Array(await response.arrayBuffer()) };
  }

  /**
   * One request of a page. Resolves `{ status, headers, body }` as Google answered
   * (headers: only `location`, made up, and `range`), or `{ offline: true }`.
   * Never rejects.
   */
  async function request(raw) {
    const checked = checkRequest(raw, (id) => uploads.has(id));
    if (!checked) {
      log.warn('Drive: a request outside the list was refused');
      return madeUp(403, 'notOnTheList');
    }
    const isPart = checked.kind === 'ask' || checked.kind === 'part';
    try {
      let auth = await tokens.accessToken();
      if (auth.offline) return { offline: true };
      // A part of an upload may go on after the permission has ended: its address is enough.
      if (auth.signedOut && !isPart) return madeUp(401, 'authError');
      let answer = await send(checked, auth.token);
      if (answer.status === 401 && auth.token) {
        // Refused before its time (the user removed the access, or the clock is off): one more try with a new one.
        tokens.dropAccess(auth.token);
        auth = await tokens.accessToken();
        if (auth.offline) return { offline: true };
        if (auth.token) answer = await send(checked, auth.token);
      }
      const headers = {};
      const range = answer.response.headers.get('range');
      if (range && /^bytes=0-\d{1,12}$/.test(range)) headers.range = range;
      if (checked.kind === 'start' && answer.response.ok) {
        const address = answer.response.headers.get('location');
        // Not Google's own upload address: the whole competition would go there next.
        if (!isUploadAddress(address)) return madeUp(502, 'uploadAddress');
        headers.location = hide(address);
      }
      if (isPart && (answer.status === 200 || answer.status === 201 || answer.status === 404 || answer.status === 410)) uploads.delete(checked.upload);
      return { status: answer.status, headers, body: answer.bytes };
    } catch {
      return { offline: true };
    }
  }

  return { request, forgetUploads: () => uploads.clear() };
}

module.exports = { PAGE_API, FILE_FIELDS, ABOUT_FIELDS, FOLDER_TYPE, BACKUP_FOLDER_NAME, BACKUP_FILE_NAME, SEARCHES, checkRequest, createDriveGate };
