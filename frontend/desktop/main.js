const { app, BrowserWindow, protocol, ipcMain, shell, globalShortcut, Menu, dialog, net, clipboard, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

// HTML-attribute escape for values interpolated into `value="…"`. The previous
// `.replace(/"/g, '&quot;')` inline in the token dialogs defended only the
// attribute terminator; other chars (`<`, `>`, `&`, `'`) could still distort
// the surrounding markup if the template ever changes. Escaping all five is
// defense-in-depth — see PR #42 review.
function escapeHtmlAttr(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Per-dialog CSP nonce. Modal dialogs are loaded via `data:` URLs which inherit
// none of the `app://` protocol's CSP, so we inline a restrictive policy with
// a nonce that permits only the single inline script shipped in the template.
function newCspNonce() {
  return crypto.randomBytes(16).toString('base64');
}

// Config file path in user data directory
function getConfigPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

// Load config from file
function loadConfig() {
  try {
    const configPath = getConfigPath();
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
  } catch (e) {
    console.error('Failed to load config:', e);
  }
  return {};
}

// Save config to file
function saveConfig(config) {
  try {
    fs.writeFileSync(getConfigPath(), JSON.stringify(config, null, 2));
    return true;
  } catch (e) {
    console.error('Failed to save config:', e);
    return false;
  }
}

// Get a config value
function getConfigValue(key) {
  const config = loadConfig();
  return config[key];
}

// Set a config value
function setConfigValue(key, value) {
  const config = loadConfig();
  config[key] = value;
  return saveConfig(config);
}

// Register app:// protocol as privileged before app is ready
// This enables OPFS and other browser APIs that require a secure origin
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

// Keep a global reference of the window object
let mainWindow;

// Settles once the bundled sample competition is in the competitions index (or
// the copy failed, or no sample is bundled at all). It starts RESOLVED so a
// gated IPC handler that fires before `startSampleCompetition()` — or after it
// threw — can never hang. `ensureSampleCompetition` never rejects by contract.
let sampleReady = Promise.resolve('none');

// Determine if we're in development or production
const isDev = !app.isPackaged;

// Get the base path for serving static files
function getResourcePath() {
  if (isDev) {
    return path.join(__dirname, '..');
  }
  return path.join(process.resourcesPath);
}

/**
 * Resolve an `app://` URL to an absolute path on disk.
 *
 * Returns the file path to serve, or `null` when the request is for a build
 * asset under `<app>/assets/` that does not exist — the caller turns that into
 * a 404 (see `setupProtocol`). Every other miss inside a sub-app falls back to
 * that app's index.html so client-side routes keep working.
 *
 * @param {string} requestUrl the full `app://…` request URL
 * @returns {string|null} absolute file path, or null for a missing build asset
 */
function resolveAppUrl(requestUrl) {
  let url = requestUrl.replace('app://', '');
  url = url.split('?')[0].split('#')[0];
  url = decodeURIComponent(url);
  if (process.platform === 'win32' && url.startsWith('/')) {
    url = url.substring(1);
  }

  const resourcePath = getResourcePath();
  let filePath;
  let baseDir;

  if (url.startsWith('photo-helper/')) {
    baseDir = isDev
      ? path.join(resourcePath, 'photo-helper', 'dist')
      : path.join(resourcePath, 'photo-helper');
    filePath = path.join(baseDir, url.replace('photo-helper/', ''));
  } else if (url.startsWith('map-corridors/')) {
    baseDir = isDev
      ? path.join(resourcePath, 'map-corridors', 'dist')
      : path.join(resourcePath, 'map-corridors');
    filePath = path.join(baseDir, url.replace('map-corridors/', ''));
  } else if (url.startsWith('home/')) {
    baseDir = path.join(__dirname, 'renderer');
    filePath = path.join(baseDir, url.replace('home/', ''));
  } else {
    baseDir = path.join(__dirname, 'renderer');
    filePath = path.join(baseDir, url);
  }

  // Path traversal protection: ensure resolved path stays within base directory
  const resolvedBase = path.resolve(baseDir);
  const resolvedFile = path.resolve(filePath);
  if (!resolvedFile.startsWith(resolvedBase + path.sep) && resolvedFile !== resolvedBase) {
    filePath = path.join(resolvedBase, 'index.html');
  }

  // SPA fallback: if the file doesn't exist, serve the app's index.html so
  // client-side routes resolve.
  //
  // EXCEPT under `<app>/assets/`, where Vite's content-hashed bundles live: a
  // missing chunk there means a stale cached index.html is asking for a file we
  // renamed in a later build. Handing it index.html answers a <script src> with
  // HTML and a 200, and the renderer dies on "Unexpected token '<'" — a symptom
  // that points nowhere near the real cause. Fail loudly with a 404 instead.
  if (url.startsWith('photo-helper/') || url.startsWith('map-corridors/')) {
    const appName = url.startsWith('photo-helper/') ? 'photo-helper' : 'map-corridors';
    try { fs.statSync(filePath); } catch {
      if (url.startsWith(`${appName}/assets/`)) return null;
      filePath = isDev
        ? path.join(resourcePath, appName, 'dist', 'index.html')
        : path.join(resourcePath, appName, 'index.html');
    }
  }

  return filePath;
}

const CSP = "default-src 'self' app: blob: data:; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' app:; style-src 'self' 'unsafe-inline' app:; img-src 'self' app: blob: data: https:; connect-src 'self' app: blob: data: https:; worker-src 'self' blob:";

// Create custom protocol to serve local files
// Uses protocol.handle() (modern API) to set proper response headers
function setupProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const filePath = resolveAppUrl(request.url);
      // `null` = a missing file under `<app>/assets/`; see resolveAppUrl. Serve
      // a real 404 rather than the SPA index.html, so a stale asset reference
      // fails as a missing script instead of as broken JS.
      if (filePath === null) {
        console.warn(`Protocol handler: missing build asset ${request.url}`);
        return new Response('Not Found', { status: 404 });
      }
      const fileUrl = pathToFileURL(filePath).href;
      const original = await net.fetch(fileUrl);
      // Copy response but add our headers
      const headers = new Headers(original.headers);
      headers.set('Content-Security-Policy', CSP);
      if (isDev) {
        headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        headers.set('Pragma', 'no-cache');
      }
      return new Response(original.body, {
        status: original.status,
        statusText: original.statusText,
        headers,
      });
    } catch (err) {
      console.error(`Protocol handler error for ${request.url}:`, err);
      return new Response('Not Found', { status: 404 });
    }
  });
}

function createWindow() {
  // Create the browser window
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: true,
      // Disable V8 bytecode cache in dev so the window always runs the
      // freshly-built bundle. Without this, Electron keeps a compiled copy
      // of the previous bundle on disk and serves it when the HTML loads,
      // which silently eats every hot rebuild. `clearCache()` only touches
      // the HTTP cache — V8's code cache is separate and not covered.
      ...(isDev ? { v8CacheOptions: 'none' } : {})
    },
    icon: path.join(__dirname, 'icons', 'icon.png'),
    title: 'AirQ Competition Helpers',
    autoHideMenuBar: false,
    // Start hidden so we can maximize before first paint — avoids the brief
    // 1400x900 flash before the window snaps to full screen. The width/height
    // above remain the restore size when the user un-maximizes.
    show: false
  });

  // Maximize on first show (flash-free pattern). `ready-to-show` fires once the
  // renderer has painted, so the window appears already maximized rather than
  // resizing visibly after load.
  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  // Load the landing page
  mainWindow.loadURL('app://home/index.html');

  // Open DevTools in development — but NOT under E2E, where the DevTools window
  // would be picked up by Playwright's firstWindow() instead of the app window.
  if (isDev && !process.env.AIRQ_E2E) {
    mainWindow.webContents.openDevTools();
  }

  // Handle external links - open in default browser. Default-deny: only
  // http(s) is routed to the OS browser; data:/file:/blob: are blocked
  // outright so a future regression that allows renderer-initiated
  // window.open can't smuggle a preload-bearing data: window past the
  // safeHandle URL gate.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Emitted when the window is closed
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Handle navigation between apps
// Gated on `sampleReady`: reads the index for the discipline query string.
safeHandle('navigate-to-app', afterSample(async (event, appName, competitionId) => {
  let qs = competitionId ? `?competitionId=${encodeURIComponent(competitionId)}` : '';
  if (competitionId) {
    const index = readCompetitionsIndex();
    const comp = index.competitions.find(c => c.id === competitionId);
    if (comp && comp.discipline) {
      qs += `&discipline=${encodeURIComponent(comp.discipline)}`;
    }
  }
  // Flush cache on every navigation in dev so rebuilt sub-app bundles
  // replace the old ones. Electron's HTTP cache can otherwise hand the
  // navigating window a stale index.html whose <script src> points at a
  // bundle hash we've since replaced in `dist/`.
  if (isDev && mainWindow) {
    try {
      await mainWindow.webContents.session.clearCache();
    } catch (err) {
      // Don't block navigation on cache-flush failures, but do surface them —
      // a silent failure here reintroduces the stale-bundle bug documented in
      // `.claude/skills/windows-app/SKILL.md`.
      console.warn('[navigate-to-app] session.clearCache() failed; bundle may be stale:', err);
    }
  }
  if (appName === 'photo-helper') {
    mainWindow.loadURL(`app://photo-helper/index.html${qs}`);
  } else if (appName === 'map-corridors') {
    mainWindow.loadURL(`app://map-corridors/index.html${qs}`);
  } else if (appName === 'home') {
    mainWindow.loadURL('app://home/index.html');
  }
}));

// Handle going back to home
safeHandle('go-home', () => {
  mainWindow.loadURL('app://home/index.html');
});

// Handle config get/set
safeHandle('get-config', (event, key) => {
  return getConfigValue(key);
});

safeHandle('set-config', (event, key, value) => {
  return setConfigValue(key, value);
});

// Open external URL in default browser
safeHandle('open-external', (event, url) => {
  if (url && (url.startsWith('https://') || url.startsWith('http://'))) {
    shell.openExternal(url);
  }
});

// Open Mapbox token settings dialog
safeHandle('open-mapbox-settings', () => {
  showMapboxTokenDialog();
});

// Open Mapy.cz token settings dialog (Czech maps provider)
safeHandle('open-mapy-settings', () => {
  showMapyTokenDialog();
});

// Update menu language
safeHandle('set-menu-locale', (event, locale) => {
  // Map 'cz' to 'cs' for internal use
  const menuLocale = locale === 'cz' ? 'cs' : locale;
  if (menuLocale !== currentMenuLocale) {
    createMenu(menuLocale);
  }
});

// ============================================================================
// Photo Sessions Storage IPC Handlers
// ============================================================================

// Get the base path for photo sessions storage
function getPhotoSessionsPath() {
  return path.join(app.getPath('userData'), 'photo-sessions');
}

// Path validators (sanitizeFileName, validateUserDir, validateStoragePath,
// isSafeStartDir, MAX_USER_PATH_LEN) live in `lib/pathValidation.js` so they
// can be unit-tested directly. The implementations are unchanged — only the
// home is different.
const {
  MAX_USER_PATH_LEN,
  sanitizeFileName: sanitizeFileNamePure,
  isSafeStartDir,
  validateUserDir,
  validateStoragePath: validateStoragePathPure,
  coerceExportFileName,
} = require('./lib/pathValidation');

// Convenience wrapper that pins the storage root to the photo-sessions
// directory — every existing call site uses this root.
function validateStoragePath(inputPath) {
  return validateStoragePathPure(inputPath, getPhotoSessionsPath());
}

// Sanitize filename to prevent path traversal — delegates to the lib helper.
function sanitizeFileName(input) {
  return sanitizeFileNamePure(input);
}


// Defense-in-depth: only accept IPC from frames WE created.
// - `app://` = our main window + sub-apps (photo-helper, map-corridors)
// - `data:text/html` = our own Mapbox/Mapy settings dialogs (modal
//   BrowserWindows we open with a controlled CSP'd template)
//
// `will-navigate` restricts navigation to `app://`, and
// `setWindowOpenHandler` blocks http(s) window.open from the renderer,
// so only frames we control can reach these checks. A compromised
// renderer cannot conjure a fresh data: or app: frame.
//
// `data:text/html` is only legitimately used by the Mapbox/Mapy token
// dialogs created via `new BrowserWindow` in the main process. Those
// register their `webContents.id` in `trustedDataWebContentsIds` for
// the lifetime of the window — we gate any data: sender on membership
// rather than a raw URL prefix so a future regression that opens an
// unrelated `data:` window can't silently widen this gate.
const trustedDataWebContentsIds = new Set();

function isTrustedSender(event) {
  try {
    const senderUrl = event && event.senderFrame && event.senderFrame.url;
    if (typeof senderUrl !== 'string') return false;
    if (senderUrl.startsWith('app://')) return true;
    if (senderUrl.startsWith('data:text/html')) {
      const senderId = event.sender && event.sender.id;
      return typeof senderId === 'number' && trustedDataWebContentsIds.has(senderId);
    }
    return false;
  } catch {
    return false;
  }
}

// Wrap every `ipcMain.handle` so untrusted senders are rejected before the
// handler body runs. Channel name is included in the error so the renderer
// can distinguish a sender-gate failure from a regular handler error.
function safeHandle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrustedSender(event)) {
      throw new Error(`${channel}: untrusted sender`);
    }
    return fn(event, ...args);
  });
}

// Gate a handler on the background sample copy (see `sampleReady`). Wrap ONLY
// the channels that OBSERVE the competitions index or the `.sample-pending`
// marker, so the rest of the IPC surface stays instant:
//   - `storage-init` is the first call every sub-app makes (photo-helper's
//     CompetitionService.initialize → storage.init; map-corridors'
//     ElectronStorage.init), and photo-helper rewrites an index that looks
//     empty, so it must not run before the sample is in it.
//   - `competition-list` is the first call the launcher makes
//     (renderer/app.js) and what map-corridors' App.tsx calls directly at mount.
// The wait is zero in release builds, which bundle no sample.
//
// RULE: any new IPC handler that reads competitions-index.json or the
// `.sample-pending` marker must be wrapped in `afterSample` too, or it can
// observe an index without the sample.
function afterSample(fn) {
  return async (event, ...args) => {
    await sampleReady;
    return fn(event, ...args);
  };
}

// ---------------------------------------------------------------------------
// Bundled sample competition (optional; present only in local builds — the
// photos are gitignored). When packed, a "Load sample" button in Map Corridors
// imports BLUE.kml + the track photos through the normal import pipeline.
// ---------------------------------------------------------------------------
function getSampleDataPath() {
  return isDev ? path.join(__dirname, 'sample-data') : path.join(process.resourcesPath, 'sample-data');
}
const SAMPLE_EXT_TYPE = {
  '.kml': 'application/vnd.google-earth.kml+xml',
  '.gpx': 'application/gpx+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};
safeHandle('sample-manifest', async () => {
  try {
    const dir = getSampleDataPath();
    if (!fs.existsSync(dir)) return { available: false, files: [] };
    const files = fs.readdirSync(dir)
      .filter(n => SAMPLE_EXT_TYPE[path.extname(n).toLowerCase()])
      .map(n => ({ name: n, type: SAMPLE_EXT_TYPE[path.extname(n).toLowerCase()] }));
    return { available: files.length > 0, label: 'Plasy Blue', files };
  } catch (e) {
    console.warn('[sample-manifest] failed:', e);
    return { available: false, files: [] };
  }
});
safeHandle('sample-read-file', async (_event, name) => {
  if (typeof name !== 'string' || name.includes('/') || name.includes('\\') || name.includes('..')) {
    throw new Error('sample-read-file: invalid name');
  }
  const dir = getSampleDataPath();
  // Only allow the bundled sample file types (defence in depth — the bundle is
  // dev-controlled, but this keeps the handler from ever reading an unexpected
  // top-level file).
  if (!SAMPLE_EXT_TYPE[path.extname(name).toLowerCase()]) {
    throw new Error('sample-read-file: unsupported type');
  }
  const filePath = path.join(dir, path.basename(name));
  // Trailing-separator guard so the prefix match can't pass a sibling dir.
  if (filePath !== dir && !filePath.startsWith(dir + path.sep)) {
    throw new Error('sample-read-file: traversal');
  }
  return fs.readFileSync(filePath).toString('base64');
});

function isSampleAvailable() {
  try {
    const dir = getSampleDataPath();
    if (!fs.existsSync(dir)) return false;
    return fs.readdirSync(dir).some(n => SAMPLE_EXT_TYPE[path.extname(n).toLowerCase()]);
  } catch {
    return false;
  }
}

// Bundled-sample bootstrap — the fixed id, the copy/fallback algorithm and the
// photo counter live in `lib/sampleCompetition.js` so they can be unit-tested
// without Electron. The behaviour is unchanged except that the copy is now
// ASYNCHRONOUS and runs after the window is created; see `sampleReady` and
// `startSampleCompetition` below.
const { SAMPLE_COMP_ID, ensureSampleCompetition } = require('./lib/sampleCompetition');

// Kick off the background sample copy. Called from `app.whenReady()` AFTER
// `createWindow()`, so the multi-megabyte copy no longer sits on the pre-paint
// path. `validateStoragePath` can throw synchronously — it did inside the old
// sync function's own try block — so the whole body is wrapped here to keep
// that guarantee: a throw must leave `sampleReady` RESOLVED, never rejected,
// because every gated IPC handler awaits it.
function startSampleCompetition() {
  try {
    const competitionsDir = path.join(getPhotoSessionsPath(), 'competitions');
    sampleReady = ensureSampleCompetition({
      sampleDataDir: getSampleDataPath(),
      competitionsDir,
      compDir: validateStoragePath(path.join(competitionsDir, sanitizeFileName(SAMPLE_COMP_ID))),
      readIndex: readCompetitionsIndex,
      writeIndex: writeCompetitionsIndex,
      sampleAvailable: isSampleAvailable,
      log: console,
    });
  } catch (e) {
    console.warn('[sample] start failed:', e);
    // `sampleReady` keeps its resolved value — a broken sample must never wedge
    // the launcher or either sub-app.
  }
}

// Is the given competition still waiting for its bundled sample to be imported?
// Gated on `sampleReady`: reads the `.sample-pending` marker the copy writes.
safeHandle('sample-is-pending', afterSample(async (_event, competitionId) => {
  try {
    if (typeof competitionId !== 'string') return false;
    const compDir = validateStoragePath(path.join(getPhotoSessionsPath(), 'competitions', sanitizeFileName(competitionId)));
    return fs.existsSync(path.join(compDir, '.sample-pending'));
  } catch {
    return false;
  }
}));

// Clear the marker once the sample has been imported (so it won't re-import).
// Gated on `sampleReady`: clearing the marker before the copy wrote it would
// leave the fallback sample stuck as pending forever.
safeHandle('sample-clear-pending', afterSample(async (_event, competitionId) => {
  try {
    if (typeof competitionId !== 'string') return;
    const compDir = validateStoragePath(path.join(getPhotoSessionsPath(), 'competitions', sanitizeFileName(competitionId)));
    fs.rmSync(path.join(compDir, '.sample-pending'), { force: true });
  } catch (e) {
    console.warn('[sample] clear-pending failed:', e);
  }
}));

// Allowlist for `read-photo-file`: paths the user explicitly chose in a
// preceding `open-photos` dialog. Without this, a compromised renderer
// (XSS via untrusted KML, image EXIF, or Mapbox-injected content) could
// call `readPhotoFile('C:\\Users\\…\\.ssh\\id_rsa')` and exfiltrate any
// readable file <30 MB. Resetting on `will-navigate` and window destruction
// ensures the allowlist can't outlive the picker context.
const photoOpenAllowlist = new Set();
const PHOTO_OPEN_HARD_CAP = 200;

// Set keys are byte-equal compared, but NTFS is case-insensitive and
// filenames with combining marks can round-trip through Electron in
// either NFC or NFD. Without a normalization step, the picker stores
// `C:\Photos\Img.JPG` while a later `read-photo-file('c:\\photos\\img.jpg')`
// would falsely miss — a self-DoS, not an exfil bypass, but still a
// silently-failing import. Apply NFC + lowercase-on-Windows uniformly
// to both `add` and `has` so the keys collide for any FS-equivalent form.
function normalizePathKey(absPath) {
  const r = absPath.normalize('NFC');
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

// Ensure a directory exists
function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  return dirPath;
}

// Initialize storage - create root and sessions directories
// Gated on `sampleReady`: photo-helper rewrites an index that looks empty, and
// this is the first call it makes.
safeHandle('storage-init', afterSample(async () => {
  const rootPath = getPhotoSessionsPath();
  const sessionsPath = path.join(rootPath, 'sessions');

  ensureDir(rootPath);
  ensureDir(sessionsPath);

  return { rootPath, sessionsPath };
}));

// Ensure session directories exist
safeHandle('storage-ensure-session-dirs', async (event, sessionId) => {
  const sessionsPath = path.join(getPhotoSessionsPath(), 'sessions');
  const dirPath = path.join(sessionsPath, sanitizeFileName(sessionId));
  const photosPath = path.join(dirPath, 'photos');

  ensureDir(dirPath);
  ensureDir(photosPath);

  return { dirPath, photosPath };
});

// Write JSON to a file
safeHandle('storage-write-json', async (event, dirPath, name, data) => {
  const safeDirPath = validateStoragePath(dirPath);
  const safeName = sanitizeFileName(name);
  const filePath = path.join(safeDirPath, safeName);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
});

// Read JSON from a file
safeHandle('storage-read-json', async (event, dirPath, name) => {
  const safeDirPath = validateStoragePath(dirPath);
  const safeName = sanitizeFileName(name);
  const filePath = path.join(safeDirPath, safeName);
  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(content);
    }
  } catch (e) {
    console.error('Failed to read JSON:', e);
  }
  return null;
});

// Save a photo file (receives base64 data)
safeHandle('storage-save-photo', async (event, photosPath, photoId, base64Data, mimeType) => {
  const safePhotosPath = validateStoragePath(photosPath);
  const safeId = sanitizeFileName(photoId);

  // Determine file extension from mime type
  let ext = '.jpg';
  if (mimeType) {
    if (mimeType.includes('png')) ext = '.png';
    else if (mimeType.includes('gif')) ext = '.gif';
    else if (mimeType.includes('webp')) ext = '.webp';
  }

  const filePath = path.join(safePhotosPath, safeId + ext);
  const buffer = Buffer.from(base64Data, 'base64');
  fs.writeFileSync(filePath, buffer);
});

// Get a photo as base64
safeHandle('storage-get-photo', async (event, photosPath, photoId) => {
  const safePhotosPath = validateStoragePath(photosPath);
  const safeId = sanitizeFileName(photoId);

  // Try different extensions
  const extensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', ''];

  for (const ext of extensions) {
    const filePath = path.join(safePhotosPath, safeId + ext);
    if (fs.existsSync(filePath)) {
      const buffer = fs.readFileSync(filePath);
      const base64 = buffer.toString('base64');

      // Determine mime type from extension
      let mimeType = 'image/jpeg';
      if (ext === '.png') mimeType = 'image/png';
      else if (ext === '.gif') mimeType = 'image/gif';
      else if (ext === '.webp') mimeType = 'image/webp';

      return { base64, mimeType };
    }
  }

  // Signal a miss as a rejection whose message starts with `NotFound:` — the
  // renderer's ElectronStorage maps that prefix onto the same NotFoundError the
  // OPFS backend raises, which is what `getPhotoThumb`'s "regenerate on miss"
  // path keys off. Returning null here made an Electron miss indistinguishable
  // from a genuine read failure.
  throw new Error(`NotFound: no photo file for '${safeId}' in ${safePhotosPath}`);
});

// Delete a photo file
safeHandle('storage-delete-photo', async (event, photosPath, photoId) => {
  const safePhotosPath = validateStoragePath(photosPath);
  const safeId = sanitizeFileName(photoId);

  // Try different extensions
  const extensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', ''];

  for (const ext of extensions) {
    const filePath = path.join(safePhotosPath, safeId + ext);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return;
    }
  }
});

// Clear a directory (remove all contents)
safeHandle('storage-clear-directory', async (event, dirPath) => {
  const safeDirPath = validateStoragePath(dirPath);
  if (fs.existsSync(safeDirPath)) {
    const entries = fs.readdirSync(safeDirPath, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = path.join(safeDirPath, entry.name);
      if (entry.isDirectory()) {
        fs.rmSync(entryPath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(entryPath);
      }
    }
  }
});

// Delete a session directory
safeHandle('storage-delete-session', async (event, sessionId) => {
  const sessionsPath = path.join(getPhotoSessionsPath(), 'sessions');
  const sessionPath = path.join(sessionsPath, sanitizeFileName(sessionId));

  if (fs.existsSync(sessionPath)) {
    fs.rmSync(sessionPath, { recursive: true, force: true });
  }
});

// Get a directory handle (create if needed)
safeHandle('storage-get-directory', async (event, parentPath, name, create) => {
  const safeParentPath = validateStoragePath(parentPath);
  const safeName = sanitizeFileName(name);
  const dirPath = path.join(safeParentPath, safeName);

  if (create) {
    ensureDir(dirPath);
  } else if (!fs.existsSync(dirPath)) {
    throw new Error(`Directory not found: ${dirPath}`);
  }

  return dirPath;
});

// List directory contents
safeHandle('storage-list-directory', async (event, dirPath) => {
  const safeDirPath = validateStoragePath(dirPath);
  if (!fs.existsSync(safeDirPath)) {
    return [];
  }

  const entries = fs.readdirSync(safeDirPath, { withFileTypes: true });
  return entries.map(entry => ({
    name: entry.name,
    isDirectory: entry.isDirectory()
  }));
});

// Get storage statistics
safeHandle('storage-get-stats', async () => {
  try {
    const rootPath = getPhotoSessionsPath();

    // Calculate actual usage by walking the directory
    let totalSize = 0;

    function calculateDirSize(dirPath) {
      if (!fs.existsSync(dirPath)) return 0;

      let size = 0;
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        const entryPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          size += calculateDirSize(entryPath);
        } else {
          try {
            const stats = fs.statSync(entryPath);
            size += stats.size;
          } catch {
            // Ignore errors for individual files
          }
        }
      }

      return size;
    }

    totalSize = calculateDirSize(rootPath);

    // For native filesystem, we don't have a strict quota
    // Return null for quota to indicate unlimited
    return {
      usage: totalSize,
      quota: null
    };
  } catch (e) {
    console.error('Failed to get storage stats:', e);
    return { usage: null, quota: null };
  }
});

// ============================================================================
// Competition Management IPC Handlers
// ============================================================================

const COMPETITIONS_INDEX_FILE = 'competitions-index.json';

function getCompetitionsIndexPath() {
  return path.join(getPhotoSessionsPath(), COMPETITIONS_INDEX_FILE);
}

function readCompetitionsIndex() {
  const indexPath = getCompetitionsIndexPath();
  try {
    if (fs.existsSync(indexPath)) {
      return JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    }
  } catch (e) {
    console.error('Failed to read competitions index:', e);
  }
  return { competitions: [], activeCompetitionId: null, version: 1 };
}

function writeCompetitionsIndex(index) {
  const rootPath = getPhotoSessionsPath();
  ensureDir(rootPath);
  const indexPath = getCompetitionsIndexPath();
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2), 'utf8');
}

// List all competitions
// Gated on `sampleReady`: reads the competitions index.
safeHandle('competition-list', afterSample(async () => {
  return readCompetitionsIndex();
}));

// Competitions the launcher may offer for deletion (never the active one).
// Read-only: the launcher confirms with the user, then calls `competition-delete`
// per competition. Gated on `sampleReady`: reads the competitions index.
const { findCleanupCandidates } = require('./lib/cleanupCandidates');
safeHandle('competition-cleanup-candidates', afterSample(async () => (
  findCleanupCandidates(readCompetitionsIndex(), path.join(getPhotoSessionsPath(), 'competitions'))
)));

// Create a new competition
safeHandle('competition-create', async (event, name, workingDir) => {
  const id = `comp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  const index = readCompetitionsIndex();

  // Create competition directory (validate path to prevent traversal)
  const competitionsDir = path.join(getPhotoSessionsPath(), 'competitions');
  ensureDir(competitionsDir);
  const compDir = validateStoragePath(path.join(competitionsDir, sanitizeFileName(id)));
  // Defensive scrub (feedback 2026-05-03): the user expects a brand-new
  // competition to start with zero photos / corridors / markers — no
  // bleed-through from any prior session. The id is freshly generated
  // (`Date.now()` + 8 chars random), so collision is astronomically
  // unlikely, but a previous crashed run could still have left files
  // behind under a colliding id, and we'd rather wipe them than serve a
  // surprising "old photos appeared in my new competition" experience.
  // `rmSync` with `force: true` is a no-op on non-existent paths.
  if (fs.existsSync(compDir)) {
    fs.rmSync(compDir, { recursive: true, force: true });
  }
  ensureDir(compDir);
  // Empty `photos/` so photo-helper's first save lands in a clean slot
  // grid. The `corridors/` subdir is intentionally NOT pre-created — it
  // gets initialised on demand by `useCorridorSessionOPFS` the first
  // time the user opens map-corridors for this competition. If we
  // pre-created it with a stale `session.json`, the corridors session
  // would carry forward markers/discipline from whatever was there.
  ensureDir(path.join(compDir, 'photos'));

  // Write empty session.json for photo-helper
  const emptySession = {
    id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    version: 1,
    createdAt: now,
    updatedAt: now,
    mode: 'track',
    competition_name: name,
    sets: {
      set1: { title: 'SP - TPX', photos: [] },
      set2: { title: 'TPX - FP', photos: [] }
    },
    setsTrack: {
      set1: { title: 'SP - TPX', photos: [] },
      set2: { title: 'TPX - FP', photos: [] }
    },
    setsTurning: {
      set1: { title: '', photos: [] },
      set2: { title: '', photos: [] }
    }
  };
  fs.writeFileSync(path.join(compDir, 'session.json'), JSON.stringify(emptySession, null, 2), 'utf8');

  // Set all existing to inactive, add new entry
  index.competitions.forEach(c => { c.isActive = false; });
  const metadata = {
    id,
    name,
    discipline: 'rally',
    createdAt: now,
    lastModified: now,
    photoCount: 0,
    isActive: true
  };
  // Optional working folder picked on the launcher (feedback 2026-05-03 —
  // "select TRACK FOLDER when creating a new track"). Same UNC + length
  // validation as `competition-set-working-dir` so a poisoned path can't
  // ride in via the create call instead of the dedicated setter.
  //
  // If the user-supplied path is rejected (UNC, device-namespace, length cap,
  // doesn't exist, raced-deleted between pick and create), the create still
  // succeeds — but we attach `workingDirRejected: true` to the returned
  // metadata so the renderer can surface a non-blocking warning. Without
  // this flag the renderer interpreted "no workingDir on metadata" as
  // "user didn't pick one" and the user's real pick disappeared silently
  // (round-5 follow-up to feedback 2026-05-03).
  if (typeof workingDir === 'string' && workingDir.trim()) {
    const abs = validateUserDir(workingDir);
    if (abs) {
      metadata.workingDir = abs;
    } else {
      metadata.workingDirRejected = true;
    }
  }
  index.competitions.push(metadata);
  index.activeCompetitionId = id;
  writeCompetitionsIndex(index);

  // Store in config for quick access by menu shortcuts
  setConfigValue('activeCompetitionId', id);

  return metadata;
});

// Native folder-picker dialog. Used by the launcher's "New competition"
// flow so the user can lock in their project folder up front (feedback
// 2026-05-03). The path is NOT persisted here — caller is responsible for
// passing it to `competition-create` or `competition-set-working-dir`.
//
// Returns a discriminated result so the renderer can distinguish between
// (a) the user clicking Cancel, (b) the user picking a folder we had to
// reject (UNC, device namespace, length cap, vanished from disk), and
// (c) a successful pick. Round-5 follow-up: the previous shape returned
// `null` for both cancel AND validation rejection, so a UNC pick (a normal
// thing on a corporate network drive) was indistinguishable from cancel
// and the renderer flipped the OK button to "Vytvořit bez složky" without
// telling the user why.
safeHandle('pick-directory', async (event, defaultDir, title) => {
  const startDir = validateUserDir(defaultDir) || app.getPath('documents');
  const result = await dialog.showOpenDialog(mainWindow, {
    title: typeof title === 'string' && title.trim() ? title : undefined,
    defaultPath: startDir,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths || !result.filePaths.length) {
    return { canceled: true };
  }
  // Re-validate the picked path so a UNC / device-namespace pick can't
  // round-trip back into the index. Same rule as setWorkingDir. If
  // validation rejects, surface `error: 'invalid-path'` so the renderer
  // can show a real "this kind of folder isn't supported" message
  // instead of treating it as cancel.
  const raw = result.filePaths[0];
  const abs = validateUserDir(raw);
  if (!abs) {
    return { canceled: false, error: 'invalid-path', raw };
  }
  return { canceled: false, path: abs };
});

// Set active competition
safeHandle('competition-set-active', async (event, id) => {
  const index = readCompetitionsIndex();
  index.competitions.forEach(c => { c.isActive = (c.id === id); });
  const target = index.competitions.find(c => c.id === id);
  if (!target) {
    throw new Error(`Competition not found: ${id}`);
  }
  index.activeCompetitionId = id;
  writeCompetitionsIndex(index);
  setConfigValue('activeCompetitionId', id);
  return target;
});

// Set the working folder for a competition. This is the user's project
// folder (typically wherever they import the source KML from). Every
// export dialog across all sub-apps defaults to this directory so the
// user keeps their files in one place per race — feedback 2026-04-25:
// "the working folder is the same per competition, not per app".
safeHandle('competition-set-working-dir', async (event, id, workingDir) => {
  if (typeof id !== 'string' || !id) throw new Error('Invalid competition id');
  // The renderer derives `workingDir` from `dirname(savedPath)` after
  // every save dialog. A poisoned path (UNC, device namespace, oversized
  // input) would round-trip back into every subsequent dialog's
  // `defaultPath` — turning a single bad save into a persistent NTLMv2
  // hash leak primitive on Windows. `validateUserDir` enforces the
  // length cap, UNC rejection, and on-disk existence in one place.
  const abs = validateUserDir(workingDir);
  if (!abs) {
    throw new Error('Invalid working directory');
  }
  const index = readCompetitionsIndex();
  const target = index.competitions.find(c => c.id === id);
  if (!target) {
    throw new Error(`Competition not found: ${id}`);
  }
  target.workingDir = abs;
  target.lastModified = new Date().toISOString();
  writeCompetitionsIndex(index);
  return target;
});

// Read the working folder for a competition. Returns null when unset.
safeHandle('competition-get-working-dir', async (event, id) => {
  if (typeof id !== 'string' || !id) return null;
  const index = readCompetitionsIndex();
  const target = index.competitions.find(c => c.id === id);
  if (!target || typeof target.workingDir !== 'string') return null;
  // Re-validate on read-back. An older index file (written before
  // `competition-set-working-dir` enforced UNC rejection) or a
  // hand-edited config could otherwise still feed a poisoned path
  // back into save dialogs.
  return validateUserDir(target.workingDir);
});

// Set discipline for a competition
safeHandle('competition-set-discipline', async (event, id, discipline) => {
  if (discipline !== 'precision' && discipline !== 'rally') {
    throw new Error(`Invalid discipline: ${discipline}`);
  }
  const index = readCompetitionsIndex();
  const target = index.competitions.find(c => c.id === id);
  if (!target) {
    throw new Error(`Competition not found: ${id}`);
  }
  target.discipline = discipline;
  target.lastModified = new Date().toISOString();
  writeCompetitionsIndex(index);
  return target;
});

// Rename a competition. Updates the index metadata `name` (what the launcher
// dropdown and all menu shortcuts display) and, when present, the per-
// competition session.json `competition_name` so photo-helper's internal copy
// stays in sync. Feedback 2026-05-30: "on homepage it is not possible to
// rename an existing competition".
safeHandle('competition-rename', async (event, id, name) => {
  if (typeof id !== 'string' || !id) throw new Error('Invalid competition id');
  if (typeof name !== 'string') throw new Error('Invalid competition name');
  // Mirror the create form's constraints: non-empty after trim, capped at the
  // same 60 chars the name input enforces (maxlength="60").
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) throw new Error('Competition name must not be empty');

  const index = readCompetitionsIndex();
  const target = index.competitions.find(c => c.id === id);
  if (!target) {
    throw new Error(`Competition not found: ${id}`);
  }
  target.name = trimmed;
  target.lastModified = new Date().toISOString();
  writeCompetitionsIndex(index);

  // Keep session.json's competition_name in sync (best-effort — a missing or
  // unreadable session file must not fail the rename, since the index is the
  // source of truth for the displayed name).
  try {
    const competitionsDir = path.join(getPhotoSessionsPath(), 'competitions');
    const compDir = validateStoragePath(path.join(competitionsDir, sanitizeFileName(id)));
    const sessionPath = path.join(compDir, 'session.json');
    if (fs.existsSync(sessionPath)) {
      const session = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
      session.competition_name = trimmed;
      session.updatedAt = new Date().toISOString();
      fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2), 'utf8');
    }
  } catch (e) {
    console.error('competition-rename: failed to sync session.json name:', e);
  }

  return target;
});

// Delete a competition
safeHandle('competition-delete', async (event, id) => {
  const index = readCompetitionsIndex();
  const target = index.competitions.find(c => c.id === id);
  if (!target) {
    throw new Error(`Competition not found: ${id}`);
  }

  // Delete competition directory (validate path to prevent traversal)
  const compDir = validateStoragePath(path.join(getPhotoSessionsPath(), 'competitions', sanitizeFileName(id)));
  if (fs.existsSync(compDir)) {
    fs.rmSync(compDir, { recursive: true, force: true });
  }

  // Update index
  index.competitions = index.competitions.filter(c => c.id !== id);
  if (index.activeCompetitionId === id) {
    if (index.competitions.length > 0) {
      index.competitions[0].isActive = true;
      index.activeCompetitionId = index.competitions[0].id;
    } else {
      index.activeCompetitionId = null;
    }
  }
  writeCompetitionsIndex(index);

  // Update config
  if (getConfigValue('activeCompetitionId') === id) {
    setConfigValue('activeCompetitionId', index.activeCompetitionId);
  }

  return { activeCompetitionId: index.activeCompetitionId };
});

// Save map print image via native save dialog. Prefers the directory the
// source KML was imported from (feedback 2026-04-23: every export dialog
// should land in the user's race folder, not our internal storage).
safeHandle('save-map-image', async (event, imageData, defaultDir, fileNameArg) => {
  // Binary transport (Uint8Array of raw PNG bytes) — was a base64 string.
  // The 33% base64 inflation pushed legitimate A4 captures from high-DPI
  // machines over the old 50 MB string cap ("Image data too large" reported
  // 2026-07 by a client on Windows display scaling >100%). Structured-clone
  // IPC hands us the bytes directly, so the cap is now on real byte length.
  // Buffer passes the instanceof check too (it subclasses Uint8Array).
  if (!(imageData instanceof Uint8Array) || imageData.byteLength === 0) {
    throw new Error('Invalid image data');
  }
  // A normalized A4-at-300DPI PNG tops out ≈35 MB even for incompressible
  // satellite imagery; 64 MB bounds a malicious renderer with ~2× headroom.
  if (imageData.byteLength > 64 * 1024 * 1024) {
    throw new Error('Image data too large');
  }
  // Apply the same UNC + length + existence checks as `save-kml`. A
  // renderer-poisoned `defaultDir` could otherwise pre-point the dialog
  // at an attacker-controlled SMB share (NTLMv2 hash leak on Windows).
  let startDir = validateUserDir(defaultDir);
  if (!startDir) startDir = app.getPath('documents');
  // Renderer-supplied filename carries the slugified competition name when
  // available (feedback 2026-05-10 — every export should be self-identifying).
  // `coerceExportFileName` sanitises + forces the .png extension AND falls
  // back when the post-sanitisation body is empty, so a renderer-supplied
  // `".png"` can't slip through as a hidden dot-file.
  const fileName = coerceExportFileName(
    fileNameArg,
    'png',
    `map-print-${new Date().toISOString().slice(0, 10)}.png`,
  );
  const { filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: path.join(startDir, fileName),
    filters: [{ name: 'PNG Images', extensions: ['png'] }]
  });
  if (!filePath) return null;
  fs.writeFileSync(filePath, imageData);
  return filePath;
});

// Open one or more photo files via native dialog. Defaults to the
// competition's working folder (feedback 2026-04-25 — same default for
// every export AND import). The renderer only gets file paths back; it
// then asks `read-photo-file` to load each one as base64 so it can
// reconstruct File objects for the existing onFilesDropped pipeline.
//
// Picked paths are added to `photoOpenAllowlist` and ALSO returned. The
// allowlist gates the follow-up `read-photo-file` calls so a compromised
// renderer can't ask for arbitrary files outside what the user just
// explicitly selected.
safeHandle('open-photos', async (event, defaultDir, maxFiles) => {
  const startDir = validateUserDir(defaultDir) || app.getPath('pictures');
  const result = await dialog.showOpenDialog(mainWindow, {
    defaultPath: startDir,
    filters: [
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png'] },
    ],
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled || !result.filePaths || !result.filePaths.length) return [];
  // Hard server-side ceiling stops a renderer-supplied `maxFiles` of
  // Number.MAX_SAFE_INTEGER from causing the renderer to OOM trying to
  // base64-decode hundreds of 30 MB files in a row. Renderer-side cap is
  // still applied first when valid (slot capacity).
  const requested = (typeof maxFiles === 'number' && maxFiles > 0)
    ? Math.min(maxFiles, PHOTO_OPEN_HARD_CAP)
    : PHOTO_OPEN_HARD_CAP;
  const picked = result.filePaths.slice(0, requested);
  // Each `open-photos` call replaces the allowlist with its own picks.
  // Renderer pattern is `openPhotos() → await Promise.all(readPhotoFile…)`,
  // so the previous batch's reads are always finished before a new
  // open-photos is initiated. This keeps the allowlist bounded (no
  // unbounded growth across a long session) and ensures the renderer
  // can't replay paths from an older batch after a fresh dialog ran.
  photoOpenAllowlist.clear();
  for (const p of picked) {
    try { photoOpenAllowlist.add(normalizePathKey(path.resolve(p))); } catch { /* ignore */ }
  }
  return picked;
});

// Read a single photo file from disk and return base64 + metadata so the
// renderer can construct a File object. Three layers of validation:
// 1) The path must be in `photoOpenAllowlist` (set by a prior `open-photos`).
// 2) `lstat` rejects symlinks so a malicious symlink under the user's
//    Pictures folder can't redirect to ~/.ssh/id_rsa.
// 3) Extension is whitelisted explicitly — the dialog filter is UI only;
//    on Windows users can type `*.*` and pick anything.
const ALLOWED_PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.png']);
safeHandle('read-photo-file', async (event, filePath) => {
  if (typeof filePath !== 'string' || !filePath) {
    throw new Error('Invalid file path');
  }
  if (filePath.length > MAX_USER_PATH_LEN) {
    throw new Error('Invalid file path');
  }
  let abs;
  try { abs = path.resolve(filePath); } catch { throw new Error('Invalid file path'); }
  // Defence-in-depth UNC / device-namespace gate. The allowlist is the
  // primary barrier, but a future seeding path that forgets `isSafeStartDir`
  // would re-open the NTLM-hash-leak vector — keep the check here so the
  // single load-bearing line lives at the actual read sink.
  if (!isSafeStartDir(abs)) {
    throw new Error('Invalid file path');
  }
  if (!photoOpenAllowlist.has(normalizePathKey(abs))) {
    throw new Error('File not in allowlist');
  }
  // `lstat` does NOT follow symlinks, so a symlink targeting a sensitive
  // file outside the allowlist is rejected here even if its parent dir
  // was legitimately picked. `readFileSync` later WOULD follow the link.
  let lst;
  try { lst = fs.lstatSync(abs); } catch { throw new Error('File not found'); }
  if (lst.isSymbolicLink()) throw new Error('Symlinks not allowed');
  if (!lst.isFile()) throw new Error('File not found');
  // 30 MB cap — same order of magnitude as the 20 MB renderer-side check
  // in `isValidImageFile`, with a little headroom for the base64 round-trip.
  if (lst.size > 30 * 1024 * 1024) {
    throw new Error('File too large');
  }
  const ext = path.extname(abs).toLowerCase();
  if (!ALLOWED_PHOTO_EXTS.has(ext)) {
    throw new Error('Unsupported image type');
  }
  const buffer = fs.readFileSync(abs);
  const mimeType = ext === '.png' ? 'image/png' : 'image/jpeg';
  return {
    name: path.basename(abs),
    mimeType,
    base64: buffer.toString('base64'),
  };
});

// Clipboard binary-payload parsers (`parseDropfiles` for Windows CF_HDROP,
// `fileUriToPath` for RFC 8089 file:// URIs) live in `lib/clipboardParse.js`
// so the binary-format edge cases can be unit-tested without spinning up
// Electron. The orchestrator `readClipboardFilePaths` below stays in main
// because it talks to Electron's `clipboard` module.
const { parseDropfiles, fileUriToPath } = require('./lib/clipboardParse');

// Collect file paths from the OS clipboard across the three formats that
// matter for our users:
//   • Windows CF_HDROP (Total Commander, Explorer, 7-Zip) — multi-file
//   • macOS public.file-url (Finder) — single file
//   • text/uri-list (cross-platform fallback, KDE/GNOME)
// Returns absolute paths, deduplicated, in the order they appeared. Caller
// must still validate each path for ext/size/symlinks before reading.
function readClipboardFilePaths() {
  const formats = (() => {
    try { return clipboard.availableFormats(); } catch { return []; }
  })();
  const out = [];
  const seen = new Set();
  const push = (p) => {
    if (typeof p === 'string' && p && !seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  };

  // Direct OS-level format probe via `clipboard.has`, NOT `availableFormats`.
  // `availableFormats()` returns Chromium's MIME-translated names (text/plain,
  // text/html, text/uri-list, Files, image/png, …) and does NOT surface the
  // raw Win32 format names — so `formats.includes('CF_HDROP')` is always
  // false even when Windows Explorer / Total Commander / 7-Zip have populated
  // CF_HDROP via Ctrl+C. `clipboard.has(format)` bypasses the translation
  // and asks the underlying OS clipboard directly, which is what we need
  // for native Win32 formats. Reported by user 2026-05-16: Ctrl-V from
  // Explorer paste pasted nothing because this gate never opened.
  if (clipboard.has('CF_HDROP')) {
    try {
      const buf = clipboard.readBuffer('CF_HDROP');
      parseDropfiles(buf).forEach(push);
    } catch (err) {
      console.debug('[clipboard] CF_HDROP read failed:', err);
    }
  }
  // macOS single-file Finder copy populates `public.file-url`. Multi-file
  // Finder copies use the legacy `NSFilenamesPboardType` (a property-list
  // array of strings) which we deliberately do NOT parse here — the desktop
  // app currently ships Windows-only, so the plist-parser dependency isn't
  // worth pulling in. Tracked as tech debt; see docs/TECH_DEBT.md for the
  // single-file → multi-file upgrade path when we add macOS distribution.
  if (out.length === 0 && formats.includes('public.file-url')) {
    try {
      const uri = clipboard.read('public.file-url');
      const p = fileUriToPath(uri);
      if (p) push(p);
    } catch (err) {
      console.debug('[clipboard] public.file-url read failed:', err);
    }
  }
  if (out.length === 0 && formats.includes('text/uri-list')) {
    try {
      const list = clipboard.read('text/uri-list') || '';
      list.split(/\r?\n/).forEach(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;
        const p = fileUriToPath(trimmed);
        if (p) push(p);
      });
    } catch (err) {
      console.debug('[clipboard] text/uri-list read failed:', err);
    }
  }
  return out;
}

// Read photos from the OS clipboard. Two-shot contract — either:
//   • `paths`: file paths the user copied from Total Commander/Explorer/Finder.
//              Paths are added to the same `photoOpenAllowlist` that gates
//              `read-photo-file`, so the renderer reuses the existing
//              import pipeline (parallel base64 reads, partial-failure shape).
//   • `image`: raw bitmap from a screenshot or browser "Copy image" — the
//              renderer constructs a File directly without another IPC hop.
//
// Path validation mirrors `read-photo-file` (ext allowlist, no symlinks,
// 30 MB cap, real on-disk file) — done up front so we don't seed the
// allowlist with anything we wouldn't read anyway.
//
// `maxFiles` mirrors `open-photos` so the renderer can cap by available
// slot capacity. The hard cap (PHOTO_OPEN_HARD_CAP) still applies as a
// floor of last resort against a renderer that sends `Infinity`.
safeHandle('read-clipboard-photos', async (event, maxFiles) => {
  const rawPaths = readClipboardFilePaths();
  if (rawPaths.length > 0) {
    const requested = (typeof maxFiles === 'number' && maxFiles > 0)
      ? Math.min(maxFiles, PHOTO_OPEN_HARD_CAP)
      : PHOTO_OPEN_HARD_CAP;
    const accepted = [];
    const rejected = [];
    for (const raw of rawPaths) {
      if (accepted.length >= requested) break;
      if (typeof raw !== 'string' || !raw || raw.length > MAX_USER_PATH_LEN) {
        rejected.push({ path: raw, reason: 'invalid' });
        continue;
      }
      let abs;
      try { abs = path.resolve(raw); } catch { rejected.push({ path: raw, reason: 'invalid' }); continue; }
      // UNC / device-namespace gate. Must run BEFORE lstat — on Windows,
      // `fs.lstatSync('\\\\attacker\\share\\x.jpg')` triggers the SMB
      // redirector, leaking the user's NTLMv2 hash to the attacker
      // regardless of whether the eventual read succeeds. A clipboard
      // payload from a hostile app (RDP clipboard sync, malicious browser
      // ext, Total Commander plugin) is an entirely realistic source.
      if (!isSafeStartDir(abs)) { rejected.push({ path: raw, reason: 'invalid' }); continue; }
      const ext = path.extname(abs).toLowerCase();
      if (!ALLOWED_PHOTO_EXTS.has(ext)) {
        rejected.push({ path: raw, reason: 'unsupported-type' });
        continue;
      }
      let lst;
      try { lst = fs.lstatSync(abs); } catch { rejected.push({ path: raw, reason: 'not-found' }); continue; }
      if (lst.isSymbolicLink()) { rejected.push({ path: raw, reason: 'symlink' }); continue; }
      if (!lst.isFile()) { rejected.push({ path: raw, reason: 'not-file' }); continue; }
      // 20 MB matches the renderer's `isValidImageFile` filter and the OPFS
      // session ceiling. The 30 MB headroom on `read-photo-file` exists for
      // older import paths; here, accepting a 25 MB file would just have it
      // silently filtered out by the renderer's filter with no user
      // feedback. Aligning at 20 MB keeps the count in the toast honest.
      if (lst.size > 20 * 1024 * 1024) { rejected.push({ path: raw, reason: 'too-large' }); continue; }
      accepted.push(abs);
    }
    // Merge into the allowlist — do NOT clear first. `open-photos` clears
    // because its dialog gesture is implicitly serial (the renderer awaits
    // the dialog before starting reads), but a document-level Ctrl+V can
    // fire while a previous batch's `read-photo-file` calls are still in
    // flight. Clearing here would invalidate those in-flight reads and
    // surface as a spurious "File not in allowlist" partial failure. The
    // set is bounded by PHOTO_OPEN_HARD_CAP per batch and entries are
    // cheap; drop normalize-failures into `rejected` instead of silently
    // mismatching the returned `accepted` array with what's reachable.
    const finalAccepted = [];
    for (const p of accepted) {
      try {
        photoOpenAllowlist.add(normalizePathKey(p));
        finalAccepted.push(p);
      } catch (err) {
        rejected.push({ path: p, reason: 'normalize-failed' });
      }
    }
    return { kind: 'paths', paths: finalAccepted, rejected };
  }

  // Fallback: in-memory bitmap (screenshot, "Copy image" from a browser).
  // PNG is the universal interchange format for clipboard images.
  try {
    const img = clipboard.readImage();
    if (img && !img.isEmpty()) {
      const png = img.toPNG();
      // 20 MB ceiling matches the renderer's `isValidImageFile` so a paste
      // accepted here never silently disappears from the user's count, and
      // a screenshot of a 30k-monitor wall can't spike main's memory.
      if (png && png.length > 0 && png.length <= 20 * 1024 * 1024) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        return {
          kind: 'image',
          name: `pasted-${stamp}.png`,
          mimeType: 'image/png',
          base64: png.toString('base64'),
        };
      }
    }
  } catch (err) {
    console.debug('[clipboard] readImage failed:', err);
  }
  return { kind: 'empty' };
});

// Save a PDF (base64) via native save dialog. Defaults to the
// competition's working directory so photo-sheet PDFs land beside the
// rest of the user's project (feedback 2026-04-25).
safeHandle('save-pdf', async (event, base64Data, fileName, defaultDir) => {
  if (typeof base64Data !== 'string' || base64Data.length === 0) {
    throw new Error('Invalid PDF data');
  }
  // 200 MB ceiling — 18 photos at full quality stay well under this; the
  // limit is here to stop a malformed call from allocating unbounded memory.
  if (base64Data.length > 200 * 1024 * 1024) {
    throw new Error('PDF data too large');
  }
  const safeName = coerceExportFileName(
    fileName,
    'pdf',
    `photo-sheet-${new Date().toISOString().slice(0, 10)}.pdf`,
  );
  // Same UNC + length validation as save-kml / save-map-image.
  let startDir = validateUserDir(defaultDir);
  if (!startDir) startDir = app.getPath('documents');
  const { filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: path.join(startDir, safeName),
    filters: [{ name: 'PDF documents', extensions: ['pdf'] }]
  });
  if (!filePath) return null;
  const buffer = Buffer.from(base64Data, 'base64');
  fs.writeFileSync(filePath, buffer);
  return filePath;
});

// Save KML text via native save dialog. Prefers the directory the source
// KML was imported from (users care about their own project folders, not
// our internal competition storage). Falls back to the competition folder
// and finally to ~/Documents (feedback 2026-04-23).
safeHandle('save-kml', async (event, kmlText, fileName, defaultDir, competitionId) => {
  if (typeof kmlText !== 'string' || kmlText.length === 0) {
    throw new Error('Invalid KML content');
  }
  if (kmlText.length > 50 * 1024 * 1024) {
    throw new Error('KML content too large');
  }
  const safeName = coerceExportFileName(
    fileName,
    'kml',
    `corridors_export_${new Date().toISOString().slice(0, 10)}.kml`,
  );

  // 1) User-supplied directory (the folder they imported the KML from) —
  //    `validateUserDir` enforces type, length cap, UNC/device rejection,
  //    and on-disk existence in one place, shared with every other
  //    path-accepting handler so a future tweak to the rules can't miss
  //    a caller.
  let startDir = validateUserDir(defaultDir);
  // 2) Competition folder fallback
  if (!startDir && typeof competitionId === 'string' && competitionId.trim()) {
    const compDir = path.join(getPhotoSessionsPath(), 'competitions', sanitizeFileName(competitionId));
    if (fs.existsSync(compDir)) startDir = compDir;
  }
  // 3) Documents fallback
  if (!startDir) startDir = app.getPath('documents');

  const { filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: path.join(startDir, safeName),
    filters: [{ name: 'KML files', extensions: ['kml'] }]
  });
  if (!filePath) return null;
  fs.writeFileSync(filePath, kmlText, 'utf8');
  return filePath;
});

// Show Mapbox token dialog - single window with input field
async function showMapboxTokenDialog() {
  const currentToken = getConfigValue('mapboxToken') || '';
  const nonce = newCspNonce();

  const inputWindow = new BrowserWindow({
    width: 520,
    height: 280,
    parent: mainWindow,
    modal: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'none'; img-src 'none';">
      <style>
        * { box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 24px; background: #ffffff; margin: 0; }
        h3 { margin: 0 0 8px; font-size: 18px; font-weight: 600; color: #1a1a1a; }
        .hint { font-size: 13px; color: #666; margin-bottom: 16px; }
        .hint a { color: #1976D2; text-decoration: none; cursor: pointer; }
        .hint a:hover { text-decoration: underline; }
        input { width: 100%; padding: 10px 12px; font-size: 14px; border: 1px solid #d0d0d0; border-radius: 6px; outline: none; }
        input:focus { border-color: #1976D2; box-shadow: 0 0 0 2px rgba(25,118,210,0.15); }
        .buttons { display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px; }
        button { padding: 9px 18px; font-size: 14px; cursor: pointer; border-radius: 6px; border: 1px solid #d0d0d0; background: #fff; color: #333; }
        button:hover { background: #f5f5f5; }
        button.primary { background: #1976D2; color: white; border: none; }
        button.primary:hover { background: #1565C0; }
      </style>
    </head>
    <body>
      <h3>Mapbox Access Token</h3>
      <div class="hint">Required for satellite imagery. Get a free token at <a id="link-mapbox">mapbox.com</a></div>
      <input type="text" id="token" placeholder="pk.eyJ1Ijo..." value="${escapeHtmlAttr(currentToken)}">
      <div class="buttons">
        <button id="btn-cancel">Cancel</button>
        <button class="primary" id="btn-save">Save</button>
      </div>
      <script nonce="${nonce}">
        var input = document.getElementById('token');
        function save() {
          var api = window.electronAPI;
          if (!api || typeof api.setConfig !== 'function') {
            console.error('[mapbox-dialog] window.electronAPI.setConfig is unavailable');
            alert('Preload bridge unavailable. Please restart the app.');
            return;
          }
          var token = input.value.trim();
          api.setConfig('mapboxToken', token)
            .then(function () { window.close(); })
            .catch(function (err) {
              console.error('[mapbox-dialog] setConfig failed:', err);
              alert('Failed to save token: ' + ((err && err.message) || err));
            });
        }
        document.getElementById('btn-save').addEventListener('click', save);
        document.getElementById('btn-cancel').addEventListener('click', function () { window.close(); });
        document.getElementById('link-mapbox').addEventListener('click', function () {
          if (window.electronAPI && typeof window.electronAPI.openExternal === 'function') {
            window.electronAPI.openExternal('https://mapbox.com');
          }
        });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') window.close();
        });
        input.focus();
        input.select();
      </script>
    </body>
    </html>
  `;

  // Track this window's webContents.id so the IPC sender gate accepts
  // its `setConfig` calls without trusting *any* `data:text/html` URL.
  const mapboxId = inputWindow.webContents.id;
  trustedDataWebContentsIds.add(mapboxId);
  inputWindow.on('closed', () => { trustedDataWebContentsIds.delete(mapboxId); });

  inputWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  inputWindow.setMenu(null);
}

// Show Mapy.cz API key dialog. Mirrors the Mapbox dialog: single-input window
// that writes to `mapyToken` in the Electron config. The renderer reads that
// key on startup and calls `setProviderToken('mapy', ...)` so the
// `MapStyleSelector` can offer Mapy.com styles.
async function showMapyTokenDialog() {
  const currentToken = getConfigValue('mapyToken') || '';
  const nonce = newCspNonce();

  const inputWindow = new BrowserWindow({
    width: 520,
    height: 300,
    parent: mainWindow,
    modal: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'none'; img-src 'none';">
      <style>
        * { box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 24px; background: #ffffff; margin: 0; }
        h3 { margin: 0 0 8px; font-size: 18px; font-weight: 600; color: #1a1a1a; }
        .hint { font-size: 13px; color: #666; margin-bottom: 16px; line-height: 1.5; }
        .hint a { color: #1976D2; text-decoration: none; cursor: pointer; }
        .hint a:hover { text-decoration: underline; }
        input { width: 100%; padding: 10px 12px; font-size: 14px; border: 1px solid #d0d0d0; border-radius: 6px; outline: none; }
        input:focus { border-color: #1976D2; box-shadow: 0 0 0 2px rgba(25,118,210,0.15); }
        .buttons { display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px; }
        button { padding: 9px 18px; font-size: 14px; cursor: pointer; border-radius: 6px; border: 1px solid #d0d0d0; background: #fff; color: #333; }
        button:hover { background: #f5f5f5; }
        button.primary { background: #1976D2; color: white; border: none; }
        button.primary:hover { background: #1565C0; }
      </style>
    </head>
    <body>
      <h3>Mapy.cz API Key</h3>
      <div class="hint">Enables Czech street/aerial maps (dense village-level labels). Register a free key at <a id="link-mapy">developer.mapy.com</a>.</div>
      <input type="text" id="token" placeholder="your-mapy-api-key" value="${escapeHtmlAttr(currentToken)}">
      <div class="buttons">
        <button id="btn-cancel">Cancel</button>
        <button class="primary" id="btn-save">Save</button>
      </div>
      <script nonce="${nonce}">
        var input = document.getElementById('token');
        function save() {
          var api = window.electronAPI;
          if (!api || typeof api.setConfig !== 'function') {
            console.error('[mapy-dialog] window.electronAPI.setConfig is unavailable');
            alert('Preload bridge unavailable. Please restart the app.');
            return;
          }
          var token = input.value.trim();
          api.setConfig('mapyToken', token)
            .then(function () { window.close(); })
            .catch(function (err) {
              console.error('[mapy-dialog] setConfig failed:', err);
              alert('Failed to save token: ' + ((err && err.message) || err));
            });
        }
        document.getElementById('btn-save').addEventListener('click', save);
        document.getElementById('btn-cancel').addEventListener('click', function () { window.close(); });
        document.getElementById('link-mapy').addEventListener('click', function () {
          if (window.electronAPI && typeof window.electronAPI.openExternal === 'function') {
            window.electronAPI.openExternal('https://developer.mapy.com/en/rest-api-mapy-com/');
          }
        });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') window.close();
        });
        input.focus();
        input.select();
      </script>
    </body>
    </html>
  `;

  const mapyId = inputWindow.webContents.id;
  trustedDataWebContentsIds.add(mapyId);
  inputWindow.on('closed', () => { trustedDataWebContentsIds.delete(mapyId); });

  inputWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  inputWindow.setMenu(null);
}

// Menu translations
const menuTranslations = {
  en: {
    navigation: 'Navigation',
    home: 'Home',
    photoHelper: 'Photo Editor',
    mapCorridors: 'Photo Placement',
    back: 'Back',
    forward: 'Forward',
    reload: 'Reload',
    view: 'View',
    toggleFullScreen: 'Toggle Full Screen',
    toggleDevTools: 'Toggle Developer Tools',
    zoomIn: 'Zoom In',
    zoomOut: 'Zoom Out',
    resetZoom: 'Reset Zoom',
    settings: 'Settings',
    mapboxToken: 'Mapbox Token...',
    mapyToken: 'Mapy.cz API Key...',
    help: 'Help',
    about: 'About',
    aboutDetail: 'Desktop application for FAI Rally Flying competitions.'
  },
  cs: {
    navigation: 'Navigace',
    home: 'Domů',
    photoHelper: 'Foto editor',
    mapCorridors: 'Umístění fotek',
    back: 'Zpět',
    forward: 'Vpřed',
    reload: 'Obnovit',
    view: 'Zobrazení',
    toggleFullScreen: 'Celá obrazovka',
    toggleDevTools: 'Vývojářské nástroje',
    zoomIn: 'Přiblížit',
    zoomOut: 'Oddálit',
    resetZoom: 'Obnovit zvětšení',
    settings: 'Nastavení',
    mapboxToken: 'Mapbox Token...',
    mapyToken: 'Mapy.cz API klíč...',
    help: 'Nápověda',
    about: 'O aplikaci',
    aboutDetail: 'Desktopová aplikace pro soutěže FAI Rally Flying.'
  }
};

// Current menu locale
let currentMenuLocale = 'cs';

// Create application menu
function createMenu(locale = 'cs') {
  currentMenuLocale = locale;
  const t = menuTranslations[locale] || menuTranslations.cs;

  const template = [
    {
      label: t.navigation,
      submenu: [
        {
          label: t.home,
          accelerator: 'Alt+Home',
          click: () => {
            if (mainWindow) {
              mainWindow.loadURL('app://home/index.html');
            }
          }
        },
        {
          label: t.photoHelper,
          accelerator: 'Alt+1',
          click: () => {
            if (mainWindow) {
              const compId = getConfigValue('activeCompetitionId');
              let qs = compId ? `?competitionId=${encodeURIComponent(compId)}` : '';
              if (compId) {
                const idx = readCompetitionsIndex();
                const comp = idx.competitions.find(c => c.id === compId);
                if (comp && comp.discipline) qs += `&discipline=${encodeURIComponent(comp.discipline)}`;
              }
              mainWindow.loadURL(`app://photo-helper/index.html${qs}`);
            }
          }
        },
        {
          label: t.mapCorridors,
          accelerator: 'Alt+2',
          click: () => {
            if (mainWindow) {
              const compId = getConfigValue('activeCompetitionId');
              let qs = compId ? `?competitionId=${encodeURIComponent(compId)}` : '';
              if (compId) {
                const idx = readCompetitionsIndex();
                const comp = idx.competitions.find(c => c.id === compId);
                if (comp && comp.discipline) qs += `&discipline=${encodeURIComponent(comp.discipline)}`;
              }
              mainWindow.loadURL(`app://map-corridors/index.html${qs}`);
            }
          }
        },
        { type: 'separator' },
        {
          label: t.back,
          accelerator: 'Alt+Left',
          click: () => {
            if (mainWindow && mainWindow.webContents.canGoBack()) {
              mainWindow.webContents.goBack();
            }
          }
        },
        {
          label: t.forward,
          accelerator: 'Alt+Right',
          click: () => {
            if (mainWindow && mainWindow.webContents.canGoForward()) {
              mainWindow.webContents.goForward();
            }
          }
        },
        { type: 'separator' },
        {
          label: t.reload,
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (mainWindow) {
              mainWindow.reload();
            }
          }
        }
      ]
    },
    {
      label: t.view,
      submenu: [
        {
          label: t.toggleFullScreen,
          accelerator: 'F11',
          click: () => {
            if (mainWindow) {
              mainWindow.setFullScreen(!mainWindow.isFullScreen());
            }
          }
        },
        {
          label: t.toggleDevTools,
          accelerator: 'CmdOrCtrl+Shift+I',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.toggleDevTools();
            }
          }
        },
        { type: 'separator' },
        {
          label: t.zoomIn,
          accelerator: 'CmdOrCtrl+Plus',
          click: () => {
            if (mainWindow) {
              const currentZoom = mainWindow.webContents.getZoomLevel();
              mainWindow.webContents.setZoomLevel(currentZoom + 0.5);
            }
          }
        },
        {
          label: t.zoomOut,
          accelerator: 'CmdOrCtrl+-',
          click: () => {
            if (mainWindow) {
              const currentZoom = mainWindow.webContents.getZoomLevel();
              mainWindow.webContents.setZoomLevel(currentZoom - 0.5);
            }
          }
        },
        {
          label: t.resetZoom,
          accelerator: 'CmdOrCtrl+0',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.setZoomLevel(0);
            }
          }
        }
      ]
    },
    {
      label: t.settings,
      submenu: [
        {
          label: t.mapboxToken,
          click: () => showMapboxTokenDialog()
        },
        {
          label: t.mapyToken,
          click: () => showMapyTokenDialog()
        }
      ]
    },
    {
      label: t.help,
      submenu: [
        {
          label: t.about,
          click: () => {
            const { dialog } = require('electron');
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: t.about,
              message: 'AirQ Competition Helpers',
              detail: `${t.aboutDetail}\n\nVersion: ${app.getVersion()}\n\nTools:\n- ${t.photoHelper}\n- ${t.mapCorridors}`
            });
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// This method will be called when Electron has finished initialization
app.whenReady().then(async () => {
  // Clear disk cache in dev so rebuilt files are always loaded fresh
  if (isDev) {
    const { session } = require('electron');
    await session.defaultSession.clearCache();
  }
  setupProtocol();
  createMenu();
  createWindow();

  app.on('activate', () => {
    // On macOS it's common to re-create a window when the dock icon is clicked
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });

  // Sample copy LAST: the window is created and its `loadURL` already issued,
  // so the (potentially multi-megabyte) copy happens while the renderer boots
  // instead of before the first pixel. `activate` is registered above it so a
  // throw inside `startSampleCompetition` can never skip the handler.
  startSampleCompetition();
});

// Quit when all windows are closed
app.on('window-all-closed', () => {
  // On macOS, apps typically stay active until the user quits explicitly
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Security: Prevent new window creation
app.on('web-contents-created', (event, contents) => {
  contents.on('will-navigate', (event, navigationUrl) => {
    const parsedUrl = new URL(navigationUrl);

    // Allow navigation within our app protocol
    if (parsedUrl.protocol === 'app:') {
      // The photo-open allowlist is scoped to the current renderer
      // context — clear it on navigation so paths picked under one app
      // (e.g. photo-helper) can't be replayed by `read-photo-file`
      // after the user navigates to a different app under app://.
      photoOpenAllowlist.clear();
      return;
    }

    // Block all other navigation and open in external browser
    event.preventDefault();
    shell.openExternal(navigationUrl);
  });
});
