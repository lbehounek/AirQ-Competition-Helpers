const { app, BrowserWindow, protocol, ipcMain, shell, globalShortcut, Menu, dialog, net, clipboard, nativeImage, session, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const { atomicWriteFileSync, sweepStaleTempFiles } = require('./lib/atomicWrite');
const { createConfigStore } = require('./lib/configStore');
const { createStorageFiles } = require('./lib/storageFiles');
const { loadCompetitionsIndex, saveCompetitionsIndex } = require('./lib/competitionsIndex');
const { createCompetitionLibrary, requireCompetition } = require('./lib/competitionLibrary');
const { openExternalSafely, handleNavigation } = require('./lib/externalUrl');
const { buildTokenDialogHtml } = require('./lib/tokenDialog');
const { createProjectFiles, freeBytesOf } = require('./lib/projectFiles');
const { APP_FOLDERS, resolveAppUrl } = require('./lib/appFiles');
const { MAX_PHOTO_BYTES, MAX_PHOTOS_AT_ONCE, inspectPhotoFile } = require('./lib/photoFiles');

// What was repaired and the user has not acknowledged yet, by kind: `index` (the
// list of competitions) and `config` (settings with the map keys). A repair can
// happen in any handler, even before the start page has loaded, so it is kept here
// until the start page has shown it and the user has dismissed it.
const recoveryNotices = new Map();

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

const configStore = createConfigStore({
  getPath: getConfigPath,
  onRecovery: (recovery) => recoveryNotices.set('config', recovery),
});

// Get a config value
function getConfigValue(key) {
  return configStore.get(key);
}

// Set a config value. Returns false when it could not be saved.
function setConfigValue(key, value) {
  return configStore.set(key, value);
}

// Open a link in the user's browser or mail client; see lib/externalUrl.js.
function openExternal(url) {
  return openExternalSafely(url, (safeUrl) => shell.openExternal(safeUrl));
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

// The app runs only once per folder with data. Every copy would keep its own state of
// the open competition and write it over the work of the other one (STO-11,
// 2026-12-29); within one copy this process does one change at a time. The lock belongs
// to the user-data directory, so the end-to-end tests, each with its own, are free to
// run several. The copy that comes second ends at once and does nothing else here.
const isOnlyInstance = app.requestSingleInstanceLock();
if (!isOnlyInstance) app.quit();

// Somebody started the app again: they want to see it, so show the window there is.
app.on('second-instance', () => {
  if (!mainWindow) {
    // Not ready yet: the window is about to be created anyway.
    if (app.isReady()) createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  // One that is still loading shows itself when it has something to show.
  if (mainWindow.isVisible()) mainWindow.focus();
});

// Without waiting for the end of the process: a start right after closing the app would
// otherwise be sent to a copy that is just ending, and no window would appear.
app.on('will-quit', () => app.releaseSingleInstanceLock());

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

const CSP = "default-src 'self' app: blob: data:; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' app:; style-src 'self' 'unsafe-inline' app:; img-src 'self' app: blob: data: https:; connect-src 'self' app: blob: data: https:; worker-src 'self' blob:";

// Create custom protocol to serve local files
// Uses protocol.handle() (modern API) to set proper response headers
function setupProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const filePath = resolveAppUrl(request.url, { resourcePath: getResourcePath(), isDev });
      // `null` = a missing build asset or an unknown app; see lib/appFiles.js.
      if (filePath === null) {
        console.warn(`Protocol handler: nothing to serve for ${request.url}`);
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

// What the app calls itself towards the server of the Mapy.com tiles: the same name in
// every version. The one Electron sends by itself changes with each. Do not change it.
const MAP_TILES_USER_AGENT = 'AirQ-Competition-Helpers';

/**
 * Send that name with every request for the tiles, and with no other request. A page
 * cannot do it: the browser does not let a map library set this header. Never throws,
 * because without the name there may be another map, but without a window there is no app.
 */
function nameAppToMapTiles() {
  try {
    session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://api.mapy.com/*'] }, ({ requestHeaders }, send) => {
      // The header may be there in another case, and two of them would be sent.
      const others = Object.entries(requestHeaders).filter(([name]) => name.toLowerCase() !== 'user-agent');
      send({ requestHeaders: { ...Object.fromEntries(others), 'User-Agent': MAP_TILES_USER_AGENT } });
    });
  } catch (err) {
    console.warn('The map tiles will be asked for under the default name:', err);
  }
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

  // Load the start page (frontend/landing)
  mainWindow.loadURL('app://home/index.html');

  // Open DevTools in development — but NOT under E2E, where the DevTools window
  // would be picked up by Playwright's firstWindow() instead of the app window.
  if (isDev && !process.env.AIRQ_E2E) {
    mainWindow.webContents.openDevTools();
  }

  // Handle external links - open in default browser. Default-deny: only
  // http(s) and mailto reach the OS; data:/file:/blob: are blocked
  // outright so a future regression that allows renderer-initiated
  // window.open can't smuggle a preload-bearing data: window past the
  // safeHandle URL gate.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });

  // Whoever was saving or opening a file is gone with the page, whatever took it away: a
  // step to another app, a reload from the menu or by a key, or a crash. Listened for
  // here, because a reload does not go through `openPage` (2026-12-29). Not waited for:
  // it never fails, and leaving must not depend on a slow disk.
  mainWindow.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (!isMainFrame || isSameDocument) return;
    void projectFiles.closeAll();
    // The page that waited for Google's answer is gone too. Without this the next page
    // could not start a sign-in until the old wait ran out after five minutes.
    driveSignIn?.abort();
  });
  mainWindow.webContents.on('render-process-gone', () => {
    void projectFiles.closeAll();
    driveSignIn?.abort();
  });

  // Emitted when the window is closed
  mainWindow.on('closed', () => {
    mainWindow = null;
    void projectFiles.closeAll();
  });
}

/**
 * Query string that opens a sub-app on a competition: its id and discipline.
 * Returns '' without a competition.
 *
 * An unreadable index must not block the navigation. The discipline is then left
 * out, and the sub-apps fall back to what the competition's own session says.
 */
function buildCompetitionQuery(competitionId) {
  if (!competitionId) return '';
  const qs = `?competitionId=${encodeURIComponent(competitionId)}`;
  try {
    const comp = readCompetitionsIndex().competitions.find((c) => c.id === competitionId);
    return comp && comp.discipline ? `${qs}&discipline=${encodeURIComponent(comp.discipline)}` : qs;
  } catch (err) {
    console.error('Navigating without a discipline, the index is unavailable:', err);
    return qs;
  }
}

/**
 * Show one of the built apps in the main window.
 *
 * In development the HTTP cache is flushed first: it can otherwise hand the
 * window a stale index.html whose <script src> points at a bundle hash that has
 * since been replaced in `dist/`. A failed flush does not block the navigation,
 * but it is logged, because it brings back the stale-bundle bug documented in
 * `.claude/skills/windows-app/SKILL.md`.
 */
async function openPage(url) {
  if (!mainWindow) return;
  if (isDev) {
    try {
      await mainWindow.webContents.session.clearCache();
    } catch (err) {
      console.warn('[openPage] session.clearCache() failed; bundle may be stale:', err);
    }
  }
  mainWindow.loadURL(url);
}

// Handle navigation between apps
// Gated on `sampleReady`: reads the index for the discipline query string.
safeHandle('navigate-to-app', afterSample(async (event, appName, competitionId) => {
  if (!Object.hasOwn(APP_FOLDERS, appName)) throw new Error(`Unknown app: ${appName}`);
  const query = appName === 'home' ? '' : buildCompetitionQuery(competitionId);
  await openPage(`app://${appName}/index.html${query}`);
}));

// Handle going back to home
safeHandle('go-home', () => openPage('app://home/index.html'));

// Handle config get/set
safeHandle('get-config', (event, key) => {
  return getConfigValue(key);
});

safeHandle('set-config', (event, key, value) => {
  const saved = setConfigValue(key, value);
  // The settings dialog is a window of its own, so the map in the main window would
  // not learn of a new token (2026-12-29). The value is left out on purpose: the page
  // asks for it with `get-config`, like at the start.
  if (saved && key === 'mapboxToken' && mainWindow) mainWindow.webContents.send('mapbox-token-saved');
  return saved;
});

// Open external URL in default browser
safeHandle('open-external', (event, url) => {
  openExternal(url);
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
//     ElectronStorage.init). It holds back everything they do next, before the
//     sample is in the index.
//   - `competition-library` is the first call the start page makes
//     (landing/src/services/desktopStorage.ts), and `competition-list` is what
//     map-corridors' App.tsx calls directly at mount.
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
    // the start page or either sub-app.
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
// readable file of up to 20 MB. Resetting on `will-navigate` and window destruction
// ensures the allowlist can't outlive the picker context.
const photoOpenAllowlist = new Set();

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

// Bodies live in `lib/storageFiles.js`; here they are only bound to channels.
const storageFiles = createStorageFiles(getPhotoSessionsPath);

// Initialize storage - create root and sessions directories
// Gated on `sampleReady`: the first call every sub-app makes, so nothing after it
// sees an index without the sample.
safeHandle('storage-init', afterSample(async () => storageFiles.init()));

safeHandle('storage-ensure-session-dirs', (event, ...args) => storageFiles.ensureSessionDirs(...args));
safeHandle('storage-write-json', (event, ...args) => storageFiles.writeJsonFromPage(...args));
safeHandle('storage-read-json', (event, ...args) => storageFiles.readJson(...args));
safeHandle('storage-read-json-result', (event, ...args) => storageFiles.readJsonResult(...args));
safeHandle('storage-save-photo', (event, ...args) => storageFiles.savePhoto(...args));
safeHandle('storage-get-photo', (event, ...args) => storageFiles.getPhoto(...args));
safeHandle('storage-photo-size', (event, ...args) => storageFiles.photoSize(...args));
safeHandle('storage-read-photo-part', (event, ...args) => storageFiles.readPhotoPart(...args));
safeHandle('storage-delete-photo', (event, ...args) => storageFiles.deletePhoto(...args));
safeHandle('storage-clear-directory', (event, ...args) => storageFiles.clearDirectory(...args));
safeHandle('storage-delete-session', (event, ...args) => storageFiles.deleteSession(...args));
safeHandle('storage-get-directory', (event, ...args) => storageFiles.getDirectory(...args));
safeHandle('storage-list-directory', (event, ...args) => storageFiles.listDirectory(...args));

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

/**
 * Current competitions index. A damaged or missing one is rebuilt from the
 * competition folders and the user is told; one that cannot be read throws, so no
 * caller can go on and overwrite it (lib/competitionsIndex.js).
 */
function readCompetitionsIndex() {
  const { index, recovery } = loadCompetitionsIndex(getPhotoSessionsPath());
  if (recovery) {
    recoveryNotices.set('index', recovery);
    // The menu shortcuts open the competition named in the config. Keep it equal
    // to the one the start page now shows as active.
    if (getConfigValue('activeCompetitionId') !== index.activeCompetitionId) {
      setConfigValue('activeCompetitionId', index.activeCompetitionId);
    }
  }
  return index;
}

function writeCompetitionsIndex(index) {
  saveCompetitionsIndex(getPhotoSessionsPath(), index);
}

// Create, rename and delete; the bodies live in `lib/competitionLibrary.js`.
const competitionLibrary = createCompetitionLibrary({
  getRoot: getPhotoSessionsPath,
  readIndex: readCompetitionsIndex,
  writeIndex: writeCompetitionsIndex,
});

// Repairs the user has not acknowledged yet, as `{ index?, config? }`. They stay
// until dismissed, so a reload of the start page shows them again.
safeHandle('recovery-notices-get', async () => Object.fromEntries(recoveryNotices));
safeHandle('recovery-notices-dismiss', async (event, kind) => {
  recoveryNotices.delete(kind);
});

// List all competitions
// Gated on `sampleReady`: reads the competitions index.
safeHandle('competition-list', afterSample(async () => {
  return readCompetitionsIndex();
}));

const { findCleanupCandidates, withFactsFromDisk } = require('./lib/cleanupCandidates');
const getCompetitionsPath = () => path.join(getPhotoSessionsPath(), 'competitions');

// The same list for the start page, which shows when each competition was last
// changed and how many photos it has. The index alone is wrong about both: Map
// Corridors saves the route without touching it, and it counts only the photos on
// the sheets. Read here rather than in the page, which would have to pull every
// route through IPC for one date. Gated on `sampleReady`: reads the index.
safeHandle('competition-library', afterSample(async () => {
  const index = readCompetitionsIndex();
  const competitions = await Promise.all(
    index.competitions.map((c) => withFactsFromDisk(c, getCompetitionsPath())),
  );
  return { ...index, competitions };
}));

// Competitions the start page may offer for deletion (never the active one).
// Read-only: the page confirms with the user, then calls `competition-delete`
// per competition. Gated on `sampleReady`: reads the competitions index.
safeHandle('competition-cleanup-candidates', afterSample(async () => (
  findCleanupCandidates(readCompetitionsIndex(), getCompetitionsPath())
)));

// Create a new competition
safeHandle('competition-create', async (event, name, workingDir, discipline) => {
  const metadata = competitionLibrary.create(name, workingDir, discipline);
  // Store in config for quick access by menu shortcuts
  setConfigValue('activeCompetitionId', metadata.id);
  return metadata;
});

// Native folder-picker dialog. Used by the start page's "New competition"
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
// and the renderer went on without a folder without telling the user why.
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
  const target = requireCompetition(index, id);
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
  const target = requireCompetition(index, id);
  target.workingDir = abs;
  target.lastModified = new Date().toISOString();
  writeCompetitionsIndex(index);
  return target;
});

// The Photo Editor saved a competition, which now has `photoCount` photos on its
// sheets. The whole change is one synchronous step here; the editor used to read the
// list and write it back itself, and lost whatever this process changed in between
// (STO-10, 2026-12-29). Gated on `sampleReady`: reads the competitions index.
safeHandle('competition-report-saved', afterSample(async (event, id, photoCount) => (
  competitionLibrary.reportSaved(id, photoCount)
)));

/** The working folder of a competition, or null when it has none that can be used. */
function workingDirOf(id) {
  if (typeof id !== 'string' || !id) return null;
  const index = readCompetitionsIndex();
  const target = index.competitions.find(c => c.id === id);
  if (!target || typeof target.workingDir !== 'string') return null;
  // Re-validate on read-back. An older index file (written before
  // `competition-set-working-dir` enforced UNC rejection) or a
  // hand-edited config could otherwise still feed a poisoned path
  // back into save dialogs.
  return validateUserDir(target.workingDir);
}

// Read the working folder for a competition. Returns null when unset.
safeHandle('competition-get-working-dir', async (event, id) => workingDirOf(id));

// Set discipline for a competition
safeHandle('competition-set-discipline', async (event, id, discipline) => {
  if (discipline !== 'precision' && discipline !== 'rally') {
    throw new Error(`Invalid discipline: ${discipline}`);
  }
  const index = readCompetitionsIndex();
  const target = requireCompetition(index, id);
  target.discipline = discipline;
  target.lastModified = new Date().toISOString();
  writeCompetitionsIndex(index);
  return target;
});

// Rename a competition. Updates the index metadata `name` (what the start page
// dropdown and all menu shortcuts display) and the per-competition session.json.
// Feedback 2026-05-30: "on homepage it is not possible to rename an existing
// competition".
safeHandle('competition-rename', async (event, id, name) => competitionLibrary.rename(id, name));

// Delete a competition
safeHandle('competition-delete', async (event, id) => {
  const activeCompetitionId = competitionLibrary.remove(id);
  // Update config
  if (getConfigValue('activeCompetitionId') === id) {
    setConfigValue('activeCompetitionId', activeCompetitionId);
  }
  return { activeCompetitionId };
});

// A whole competition in one file (docs/architecture/project-file-design.md). The page
// reads and writes the content of the competition through the storage channels; these are
// the file outside, in parts, and the two changes of the list. See lib/projectFiles.js.
const projectFiles = createProjectFiles({
  showSaveDialog: (options) => dialog.showSaveDialog(mainWindow, options),
  showOpenDialog: (options) => dialog.showOpenDialog(mainWindow, options),
});

/** Where the native window starts. A list that cannot be read must not stop a backup. */
function projectFileDir(competitionId) {
  try {
    return workingDirOf(competitionId) || app.getPath('documents');
  } catch {
    return app.getPath('documents');
  }
}

safeHandle('project-file-save-start', async (event, name, size, competitionId) => (
  projectFiles.startSave(name, size, projectFileDir(competitionId))
));
safeHandle('project-file-save-write', async (event, token, bytes) => projectFiles.writePart(token, bytes));
safeHandle('project-file-save-finish', async (event, token) => projectFiles.finishSave(token));
safeHandle('project-file-save-abort', async (event, token) => projectFiles.abortSave(token));
safeHandle('project-file-open-start', async (event, competitionId) => projectFiles.startOpen(projectFileDir(competitionId)));
safeHandle('project-file-open-read', async (event, token, from, length) => projectFiles.readPart(token, from, length));
safeHandle('project-file-open-close', async (event, token) => projectFiles.closeOpened(token));
// Room for the photos of an opened competition: `storage-get-stats` has no limit to tell.
safeHandle('storage-free-space', async () => freeBytesOf(app.getPath('userData')));

// ---------------------------------------------------------------------------
// Backup to the user's own Google Drive (docs/DRIVE_BACKUP.md).
//
// Everything that touches Google is here, in the main process: the system browser is
// opened from here, the tokens never leave it, and a page can only ask for one of the
// requests on the list of `lib/driveGate.js`. A build that was given no Google client
// has none of it: every call answers "not signed in" and the pages show no sign-in.
// ---------------------------------------------------------------------------
const { GOOGLE, asDriveClient, readDriveClient, standInEndpoints } = require('./lib/driveClient');
const { signInWithGoogle } = require('./lib/driveOAuth');
const { createDriveVault } = require('./lib/driveVault');
const { createDriveTokens } = require('./lib/driveTokens');
const { createDriveGate } = require('./lib/driveGate');

// A stand-in for Google, for the tests of an unpackaged app only, and only on 127.0.0.1.
const driveEndpoints = standInEndpoints(process.env.AIRQ_GOOGLE_STAND_IN, app.isPackaged) ?? GOOGLE;
// The build writes the client into a file; a developer's run may take it from the environment.
const driveClient = readDriveClient() ?? (app.isPackaged ? null : asDriveClient({
  clientId: process.env.GOOGLE_DESKTOP_CLIENT_ID,
  clientSecret: process.env.GOOGLE_DESKTOP_CLIENT_SECRET,
}));
// Node's own `fetch`: the same code the tests of `lib/` run against the stand-in.
const driveFetch = (address, init) => fetch(address, init);
const driveVault = createDriveVault({ getPath: () => path.join(app.getPath('userData'), 'google-sign-in.bin'), safeStorage });
const driveTokens = driveClient && createDriveTokens({ client: driveClient, endpoints: driveEndpoints, fetch: driveFetch, vault: driveVault });
const driveGate = driveTokens && createDriveGate({ endpoints: driveEndpoints, tokens: driveTokens, fetch: driveFetch });
// A sign-in kept from last time is read once; the encryption of the system works only when the app is ready.
const driveReady = app.whenReady().then(() => driveTokens?.restore()).catch(() => false);
/** Stops the waiting for the browser; set while a sign-in is open. */
let driveSignIn = null;
/** When the map or the editor asked the start page to open the backup. */
let backupAskedAt = 0;
/** Longer than any save before leaving; shorter than a wish the user has forgotten about. */
const BACKUP_ASKED_FOR_MS = 2 * 60 * 1000;

safeHandle('drive-state', async () => {
  await driveReady;
  return {
    signedIn: driveTokens ? driveTokens.isSignedIn() : false,
    remembered: driveTokens ? driveTokens.isRemembered() : false,
    canRemember: driveTokens ? await driveVault.available() : false,
  };
});

safeHandle('drive-sign-in', async (event, remember, locale) => {
  if (!driveTokens) return { status: 'failed', kind: 'refused' };
  await driveReady;
  // One browser window at a time: a second answer would have nobody waiting for it.
  if (driveSignIn) return { status: 'cancelled' };
  driveSignIn = new AbortController();
  try {
    const result = await signInWithGoogle({
      client: driveClient,
      endpoints: driveEndpoints,
      fetch: driveFetch,
      locale: locale === 'en' ? 'en' : 'cz',
      signal: driveSignIn.signal,
      // Google requires the system browser; the address is made here, from Google's own.
      openBrowser: (address) => shell.openExternal(address),
    });
    if (result.status !== 'signed-in') return result;
    await driveTokens.adopt(result.tokens, remember === true);
    // The user is in the browser now: bring the app back to the front.
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    return { status: 'signed-in', remembered: driveTokens.isRemembered() };
  } finally {
    driveSignIn = null;
  }
});

safeHandle('drive-cancel-sign-in', async () => {
  driveSignIn?.abort();
});

safeHandle('drive-sign-out', async () => {
  driveGate?.forgetUploads();
  driveTokens?.forget();
});

safeHandle('drive-disconnect', async () => {
  driveGate?.forgetUploads();
  return driveTokens ? driveTokens.revoke() : false;
});

safeHandle('drive-request', async (event, request) => (driveGate ? driveGate.request(request) : { offline: true }));

// The pages of the app have a store each, so the wish is kept here while one replaces the other.
safeHandle('drive-ask-backup', async () => {
  backupAskedAt = Date.now();
});
safeHandle('drive-take-backup-request', async () => {
  const waited = Date.now() - backupAskedAt;
  backupAskedAt = 0;
  return waited >= 0 && waited < BACKUP_ASKED_FOR_MS;
});

// The page has written all files of an opened competition; list it and open it. Gated on
// `sampleReady`: reads the competitions index.
safeHandle('competition-add-opened', afterSample(async (event, entry) => {
  const added = competitionLibrary.addOpened(entry);
  setConfigValue('activeCompetitionId', added.id);
  return added;
}));
// Opening was given up, but the competition is in the list. Same gate.
safeHandle('competition-remove-unfinished', afterSample(async (event, id) => {
  const activeCompetitionId = competitionLibrary.removeUnfinished(id);
  if (getConfigValue('activeCompetitionId') === id) setConfigValue('activeCompetitionId', activeCompetitionId);
}));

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
  atomicWriteFileSync(filePath, imageData);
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
//
// Every picked file comes back, in `paths` or, above the limit, in `omitted`. The
// page used to send the number of free places and the selection was cut to it
// without a word (LPH-12, 2026-12-29); now it places the photos itself.
safeHandle('open-photos', async (event, defaultDir) => {
  const startDir = validateUserDir(defaultDir) || app.getPath('pictures');
  const names = menuTranslations[currentMenuLocale] || menuTranslations.cs;
  const result = await dialog.showOpenDialog(mainWindow, {
    defaultPath: startDir,
    filters: [
      { name: names.photos, extensions: ['jpg', 'jpeg', 'png'] },
      // HEIC photos are invisible under the first one, and the user would look for
      // them in vain. Chosen here, they are refused with a hint how to get a JPG.
      { name: names.allFiles, extensions: ['*'] },
    ],
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled || !result.filePaths || !result.filePaths.length) return { paths: [], omitted: [] };
  // The ceiling stops the renderer from running out of memory over hundreds of
  // base64-decoded photos.
  const picked = result.filePaths.slice(0, MAX_PHOTOS_AT_ONCE);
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
  return { paths: picked, omitted: result.filePaths.slice(MAX_PHOTOS_AT_ONCE) };
});

// Read a single photo file from disk and return base64 + metadata so the
// renderer can construct a File object, or `{ refused: reason }` for a file the
// editor does not take. Three layers of validation:
// 1) The path must be in `photoOpenAllowlist` (set by a prior `open-photos`).
// 2) `lstat` rejects symlinks so a malicious symlink under the user's
//    Pictures folder can't redirect to ~/.ssh/id_rsa.
// 3) The extension or the content must be that of a photo — the dialog filter
//    is UI only, the user can pick anything.
// 2 and 3 are in `lib/photoFiles.js`.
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
  const { mimeType, refused } = inspectPhotoFile(abs);
  if (refused) return { refused };
  const buffer = fs.readFileSync(abs);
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
// Path validation is that of `read-photo-file` (`lib/photoFiles.js`), done up
// front so we don't seed the allowlist with anything we wouldn't read anyway.
// Every other path is in `rejected`, also those above the limit.
safeHandle('read-clipboard-photos', async () => {
  const rawPaths = readClipboardFilePaths();
  if (rawPaths.length > 0) {
    const accepted = [];
    const rejected = [];
    for (const raw of rawPaths) {
      if (typeof raw !== 'string' || !raw || raw.length > MAX_USER_PATH_LEN) {
        rejected.push({ path: raw, reason: 'unreadable' });
        continue;
      }
      let abs;
      try { abs = path.resolve(raw); } catch { rejected.push({ path: raw, reason: 'unreadable' }); continue; }
      // UNC / device-namespace gate. Must run BEFORE lstat — on Windows,
      // `fs.lstatSync('\\\\attacker\\share\\x.jpg')` triggers the SMB
      // redirector, leaking the user's NTLMv2 hash to the attacker
      // regardless of whether the eventual read succeeds. A clipboard
      // payload from a hostile app (RDP clipboard sync, malicious browser
      // ext, Total Commander plugin) is an entirely realistic source.
      if (!isSafeStartDir(abs)) { rejected.push({ path: raw, reason: 'unreadable' }); continue; }
      const { refused } = inspectPhotoFile(abs);
      if (refused) { rejected.push({ path: raw, reason: refused }); continue; }
      if (accepted.length >= MAX_PHOTOS_AT_ONCE) { rejected.push({ path: raw, reason: 'too-many' }); continue; }
      accepted.push(abs);
    }
    // Merge into the allowlist — do NOT clear first. `open-photos` clears
    // because its dialog gesture is implicitly serial (the renderer awaits
    // the dialog before starting reads), but a document-level Ctrl+V can
    // fire while a previous batch's `read-photo-file` calls are still in
    // flight. Clearing here would invalidate those in-flight reads and
    // surface as a spurious "File not in allowlist" partial failure. The
    // set is bounded by MAX_PHOTOS_AT_ONCE per batch and entries are
    // cheap; drop normalize-failures into `rejected` instead of silently
    // mismatching the returned `accepted` array with what's reachable.
    const finalAccepted = [];
    for (const p of accepted) {
      try {
        photoOpenAllowlist.add(normalizePathKey(p));
        finalAccepted.push(p);
      } catch (err) {
        rejected.push({ path: p, reason: 'unreadable' });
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
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const name = `pasted-${stamp}.png`;
      // Refused by name instead of "nothing to paste": a copied photo easily
      // gets this big as a PNG.
      if (png && png.length > MAX_PHOTO_BYTES) {
        return { kind: 'paths', paths: [], rejected: [{ path: name, reason: 'too-large' }] };
      }
      if (png && png.length > 0) {
        return {
          kind: 'image',
          name,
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
  atomicWriteFileSync(filePath, buffer);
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
  atomicWriteFileSync(filePath, kmlText);
  return filePath;
});

/**
 * Open one modal "paste your map key" window; `options` are those of
 * `buildTokenDialogHtml` that differ between the providers, plus its height.
 * `title` and `hintHtml` are functions of the menu translations, so that no text of
 * the window can stay in one language (the English hint did, 2026-12-29).
 * The renderer reads the saved keys on start-up; Photo Placement is also told about
 * a new Mapbox token while it is open (see `set-config`).
 */
function showTokenDialog({ height, configKey, title, hintHtml, ...rest }) {
  const lang = Object.hasOwn(menuTranslations, currentMenuLocale) ? currentMenuLocale : 'cs';
  const t = menuTranslations[lang];
  const inputWindow = new BrowserWindow({
    width: 520,
    height,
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

  const html = buildTokenDialogHtml({
    ...rest,
    lang,
    title: title(t),
    hintHtml: hintHtml(t),
    configKey,
    currentToken: getConfigValue(configKey) || '',
    nonce: newCspNonce(),
    buttons: { save: t.tokenSave, cancel: t.tokenCancel },
    messages: { saveFailed: t.tokenSaveFailed, bridgeMissing: t.tokenBridgeMissing },
  });

  // Track this window's webContents.id so the IPC sender gate accepts
  // its `setConfig` calls without trusting *any* `data:text/html` URL.
  const windowId = inputWindow.webContents.id;
  trustedDataWebContentsIds.add(windowId);
  inputWindow.on('closed', () => { trustedDataWebContentsIds.delete(windowId); });

  inputWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  inputWindow.setMenu(null);
}

// Mapbox access token. Optional: it only adds the Mapbox maps to the ESRI ones.
function showMapboxTokenDialog() {
  showTokenDialog({
    height: 320,
    configKey: 'mapboxToken',
    title: (t) => t.mapboxDialogTitle,
    hintHtml: (t) => t.mapboxDialogHintHtml,
    linkUrl: 'https://mapbox.com',
    placeholder: 'pk.eyJ1Ijo...',
  });
}

// Mapy.com API key. The renderer passes it to `setProviderToken('mapy', ...)` so
// the `MapStyleSelector` can offer Mapy.com styles.
function showMapyTokenDialog() {
  showTokenDialog({
    height: 340,
    configKey: 'mapyToken',
    title: (t) => t.mapyDialogTitle,
    hintHtml: (t) => t.mapyDialogHintHtml,
    linkUrl: 'https://developer.mapy.com/en/rest-api-mapy-com/',
    placeholder: 'your-mapy-api-key',
  });
}

// Texts of the menu and of the windows for the map keys. A name ending in `Html` goes
// into the page as it is; its <a id="link"> opens the provider's page.
const menuTranslations = {
  en: {
    // Kinds of files offered in the window for choosing photos.
    photos: 'Photos (JPG, PNG)',
    allFiles: 'All files',
    navigation: 'Navigation',
    home: 'Home',
    photoHelper: 'Photo Editor',
    mapCorridors: 'Course and photos',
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
    mapboxDialogTitle: 'Mapbox access token',
    mapboxDialogHintHtml: 'Optional. The ESRI maps, satellite included, work without it; a token only adds the Mapbox maps. You can get one for free at <a id="link">mapbox.com</a>.',
    mapyDialogTitle: 'Mapy.cz API key',
    mapyDialogHintHtml: 'Adds the Czech maps, basic and aerial, with detailed names of villages. You can register a key for free at <a id="link">developer.mapy.com</a>.',
    tokenSave: 'Save',
    tokenCancel: 'Cancel',
    tokenSaveFailed: 'The key could not be saved. Check the free disk space and try again.',
    tokenBridgeMissing: 'The key cannot be saved right now. Restart the app and try again.',
    help: 'Help',
    about: 'About',
    aboutDetail: 'Desktop application for FAI Rally Flying competitions.'
  },
  cs: {
    photos: 'Fotky (JPG, PNG)',
    allFiles: 'Všechny soubory',
    navigation: 'Navigace',
    home: 'Domů',
    photoHelper: 'Foto editor',
    mapCorridors: 'Trať a fotky',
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
    mapboxDialogTitle: 'Přístupový token Mapbox',
    mapboxDialogHintHtml: 'Nepovinné. Mapy ESRI včetně satelitní fungují i bez tokenu, token jen přidá mapy Mapbox. Zdarma ho získáte na <a id="link">mapbox.com</a>.',
    mapyDialogTitle: 'Mapy.cz API klíč',
    mapyDialogHintHtml: 'Přidá české mapy, základní a leteckou, s podrobnými názvy obcí. Klíč si zdarma zaregistrujete na <a id="link">developer.mapy.com</a>.',
    tokenSave: 'Uložit',
    tokenCancel: 'Zrušit',
    tokenSaveFailed: 'Klíč se nepodařilo uložit. Zkontrolujte volné místo na disku a zkuste to znovu.',
    tokenBridgeMissing: 'Klíč teď nelze uložit. Restartujte aplikaci a zkuste to znovu.',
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
          click: () => openPage('app://home/index.html')
        },
        {
          label: t.photoHelper,
          accelerator: 'Alt+1',
          click: () => openPage(`app://photo-helper/index.html${buildCompetitionQuery(getConfigValue('activeCompetitionId'))}`)
        },
        {
          label: t.mapCorridors,
          accelerator: 'Alt+2',
          click: () => openPage(`app://map-corridors/index.html${buildCompetitionQuery(getConfigValue('activeCompetitionId'))}`)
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
  if (!isOnlyInstance) return;
  // Clear disk cache in dev so rebuilt files are always loaded fresh
  if (isDev) {
    await session.defaultSession.clearCache();
  }
  setupProtocol();
  nameAppToMapTiles();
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

  // Leftovers of writes that a power cut or a kill interrupted. After the window
  // is up, for the same reason; the walk is asynchronous and never rejects.
  sweepStaleTempFiles(getPhotoSessionsPath(), { recursive: true });
  sweepStaleTempFiles(app.getPath('userData'));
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
    const staysInApp = handleNavigation(event, navigationUrl, (url) => shell.openExternal(url));
    // The photo-open allowlist is scoped to the current renderer context: clear
    // it on navigation so paths picked under one app (e.g. photo-helper) can't be
    // replayed by `read-photo-file` after the user navigates to a different app
    // under app://.
    if (staysInApp) photoOpenAllowlist.clear();
  });
});
