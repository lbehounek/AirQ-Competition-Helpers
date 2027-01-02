const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Expose protected methods that allow the renderer process to use
// ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // Navigate to a specific app (with optional competition context)
  navigateToApp: (appName, competitionId) => ipcRenderer.invoke('navigate-to-app', appName, competitionId),

  // Bundled sample competition (local builds only). manifest() → {available,
  // label, files:[{name,type}]}; readFile(name) → base64 string.
  sample: {
    manifest: () => ipcRenderer.invoke('sample-manifest'),
    readFile: (name) => ipcRenderer.invoke('sample-read-file', name),
    isPending: (competitionId) => ipcRenderer.invoke('sample-is-pending', competitionId),
    clearPending: (competitionId) => ipcRenderer.invoke('sample-clear-pending', competitionId),
  },

  // Go back to the home/landing page
  goHome: () => ipcRenderer.invoke('go-home'),

  // Config management
  getConfig: (key) => ipcRenderer.invoke('get-config', key),
  setConfig: (key, value) => ipcRenderer.invoke('set-config', key, value),

  // Open external URL in default browser
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  // Open Mapbox token settings dialog
  openMapboxSettings: () => ipcRenderer.invoke('open-mapbox-settings'),

  // Calls back after a Mapbox token was saved in that dialog. Returns the function
  // that stops it.
  onMapboxTokenSaved: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('mapbox-token-saved', listener);
    return () => { ipcRenderer.removeListener('mapbox-token-saved', listener); };
  },

  // Open Mapy.cz API-key settings dialog (Czech maps provider — feedback 2026-04-18)
  openMapySettings: () => ipcRenderer.invoke('open-mapy-settings'),

  // Update menu language
  setMenuLocale: (locale) => ipcRenderer.invoke('set-menu-locale', locale),

  // Competition management
  competitions: {
    list: () => ipcRenderer.invoke('competition-list'),
    // The same list with the last change and the number of photos read from disk.
    library: () => ipcRenderer.invoke('competition-library'),
    // `workingDir` (optional, feedback 2026-05-03): folder picked in the form of
    // the start page. Persists immediately so subsequent export dialogs default
    // there before the user even imports a KML. `discipline` defaults to rally.
    create: (name, workingDir, discipline) => ipcRenderer.invoke('competition-create', name, workingDir, discipline),
    setActive: (id) => ipcRenderer.invoke('competition-set-active', id),
    setDiscipline: (id, discipline) => ipcRenderer.invoke('competition-set-discipline', id, discipline),
    rename: (id, name) => ipcRenderer.invoke('competition-rename', id, name),
    delete: (id) => ipcRenderer.invoke('competition-delete', id),
    // The Photo Editor saved a competition with this many photos on its sheets.
    reportSaved: (id, photoCount) => ipcRenderer.invoke('competition-report-saved', id, photoCount),
    // Old / over-limit competitions to suggest for deletion, active one excluded.
    cleanupCandidates: () => ipcRenderer.invoke('competition-cleanup-candidates'),
    // Per-competition working folder: every export dialog defaults here
    // (feedback 2026-04-25). Persisted in the competitions index.
    setWorkingDir: (id, workingDir) => ipcRenderer.invoke('competition-set-working-dir', id, workingDir),
    getWorkingDir: (id) => ipcRenderer.invoke('competition-get-working-dir', id),
    // Opening from a file: list the finished competition, which becomes the active one,
    // or take an unfinished one out again.
    addOpened: (entry) => ipcRenderer.invoke('competition-add-opened', entry),
    removeUnfinished: (id) => ipcRenderer.invoke('competition-remove-unfinished', id),
  },

  // Repairs the user has to be told about (rebuilt list of competitions, restored
  // settings). get() → { index?, config? }; dismiss('index' | 'config').
  recovery: {
    get: () => ipcRenderer.invoke('recovery-notices-get'),
    dismiss: (kind) => ipcRenderer.invoke('recovery-notices-dismiss', kind),
  },

  // Native folder-picker dialog. Used by the start page's "New competition"
  // form (feedback 2026-05-03) so the user picks the project folder up
  // front. Returns a discriminated object so the renderer can distinguish
  // between cancel and validation rejection:
  //   • { canceled: true }                                  — user clicked Cancel
  //   • { canceled: false, error: 'invalid-path', raw }     — picked but rejected (UNC, device-ns, vanished)
  //   • { canceled: false, path: '<abs>' }                  — picked and validated
  pickDirectory: (defaultDir, title) => ipcRenderer.invoke('pick-directory', defaultDir, title),

  // Save map print image via native save dialog. `imageData` is a Uint8Array
  // of raw PNG bytes — binary IPC avoids the 33% base64 inflation that pushed
  // high-DPI A4 captures over the old 50 MB string cap. `fileName` is optional
  // — when provided the renderer's slug-based name (e.g. map-print-plzen-2026-…)
  // is used; otherwise the main-process handler falls back to the legacy
  // date-only default.
  saveMapImage: (imageData, defaultDir, fileName) => ipcRenderer.invoke('save-map-image', imageData, defaultDir, fileName),

  // Save a photo-sheet PDF via native save dialog. defaultDir is the
  // competition's working folder (set when the user imports a KML).
  savePdf: (base64Data, fileName, defaultDir) =>
    ipcRenderer.invoke('save-pdf', base64Data, fileName, defaultDir),

  // Photo import via native open dialog. Returns `{ paths, omitted }`: what the
  // user picked, and the files above the limit of 200. Renderer then calls
  // `readPhotoFile` for each path to reconstruct File objects; it answers
  // `{ refused: reason }` for a file the editor does not take.
  openPhotos: (defaultDir) => ipcRenderer.invoke('open-photos', defaultDir),
  readPhotoFile: (filePath) => ipcRenderer.invoke('read-photo-file', filePath),

  // Read photos pasted from the OS clipboard. Returns one of:
  //   { kind: 'paths', paths: string[], rejected: {path,reason}[] }
  //     — file paths copied from Total Commander/Explorer/Finder. Each
  //       path is allowlisted for the follow-up `readPhotoFile` calls,
  //       same as `openPhotos`.
  //   { kind: 'image', name, mimeType, base64 }
  //     — raw bitmap from a screenshot or browser "Copy image". The
  //       renderer constructs a File directly; no follow-up IPC needed.
  //   { kind: 'empty' } — clipboard has nothing we can use.
  readClipboardPhotos: () => ipcRenderer.invoke('read-clipboard-photos'),

  // A whole competition in one ZIP file, written and read in parts of 8 MB. `startSave`
  // and `startOpen` show the native window and give a token for the calls after them.
  projectFile: {
    startSave: (name, size, competitionId) => ipcRenderer.invoke('project-file-save-start', name, size, competitionId),
    writePart: (token, bytes) => ipcRenderer.invoke('project-file-save-write', token, bytes),
    finishSave: (token) => ipcRenderer.invoke('project-file-save-finish', token),
    abortSave: (token) => ipcRenderer.invoke('project-file-save-abort', token),
    startOpen: (competitionId) => ipcRenderer.invoke('project-file-open-start', competitionId),
    readPart: (token, from, length) => ipcRenderer.invoke('project-file-open-read', token, from, length),
    closeOpened: (token) => ipcRenderer.invoke('project-file-open-close', token),
    // A photo of the storage in parts, for saving.
    photoSize: (photosPath, photoId) => ipcRenderer.invoke('storage-photo-size', photosPath, photoId),
    readPhotoPart: (photosPath, photoId, from, length) =>
      ipcRenderer.invoke('storage-read-photo-part', photosPath, photoId, from, length),
    // Free bytes on the disk with the competitions, or null.
    freeSpace: () => ipcRenderer.invoke('storage-free-space'),
  },

  // Backup to Google Drive. No token ever comes through here: `request` hands one of
  // the listed requests to the main process, which adds the token itself.
  drive: {
    state: () => ipcRenderer.invoke('drive-state'),
    signIn: (remember, locale) => ipcRenderer.invoke('drive-sign-in', remember, locale),
    cancelSignIn: () => ipcRenderer.invoke('drive-cancel-sign-in'),
    signOut: () => ipcRenderer.invoke('drive-sign-out'),
    disconnect: () => ipcRenderer.invoke('drive-disconnect'),
    request: (request) => ipcRenderer.invoke('drive-request', request),
    askForBackup: () => ipcRenderer.invoke('drive-ask-backup'),
    takeBackupRequest: () => ipcRenderer.invoke('drive-take-backup-request'),
  },

  // Save KML text via native save dialog. The renderer passes the directory
  // the source KML was imported from (see `getPathForFile`) so the export
  // dialog lands in the user's own project folder (feedback 2026-04-23).
  saveKml: (kmlText, fileName, defaultDir, competitionId) =>
    ipcRenderer.invoke('save-kml', kmlText, fileName, defaultDir, competitionId),

  // Resolve the full filesystem path of a File picked / dropped in the
  // renderer. Electron 32+ removed `File.path`; webUtils replaces it.
  // Returns '' if the File has no disk backing (e.g. generated Blob).
  getPathForFile: (file) => {
    try { return webUtils.getPathForFile(file) || ''; } catch { return ''; }
  },

  // Check if running in Electron
  isElectron: true,

  // Get platform information
  platform: process.platform,

  // Storage API for photo sessions
  storage: {
    // Initialize storage - creates root and sessions directories
    init: () => ipcRenderer.invoke('storage-init'),

    // Ensure session directories exist
    ensureSessionDirs: (sessionId) => ipcRenderer.invoke('storage-ensure-session-dirs', sessionId),

    // Write JSON data to a file
    writeJSON: (dirPath, name, data) => ipcRenderer.invoke('storage-write-json', dirPath, name, data),

    // Read JSON data from a file
    readJSON: (dirPath, name) => ipcRenderer.invoke('storage-read-json', dirPath, name),

    // Same, but tells a missing file from an unreadable one (ReadJSONResult)
    readJSONResult: (dirPath, name) => ipcRenderer.invoke('storage-read-json-result', dirPath, name),

    // Save a photo file (base64 encoded)
    savePhotoFile: (photosPath, photoId, base64Data, mimeType) =>
      ipcRenderer.invoke('storage-save-photo', photosPath, photoId, base64Data, mimeType),

    // Get a photo as base64
    getPhotoBlob: (photosPath, photoId) => ipcRenderer.invoke('storage-get-photo', photosPath, photoId),

    // Delete a photo file
    deletePhotoFile: (photosPath, photoId) => ipcRenderer.invoke('storage-delete-photo', photosPath, photoId),

    // Clear a directory (remove all contents)
    clearDirectory: (dirPath) => ipcRenderer.invoke('storage-clear-directory', dirPath),

    // Delete a session directory
    deleteSessionDir: (sessionId) => ipcRenderer.invoke('storage-delete-session', sessionId),

    // Get a directory handle (create if needed)
    getDirectoryHandle: (parentPath, name, create) =>
      ipcRenderer.invoke('storage-get-directory', parentPath, name, create),

    // List directory contents
    listDirectory: (dirPath) => ipcRenderer.invoke('storage-list-directory', dirPath),

    // Get storage statistics
    getStorageStats: () => ipcRenderer.invoke('storage-get-stats')
  }
});
