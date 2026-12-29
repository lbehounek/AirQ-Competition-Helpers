// Runs the real `main.js` with a stand-in for the `electron` module.
//
// The IPC handlers are where the extracted libraries, the settings and the
// notices come together, and a unit test of a library cannot notice that a
// handler forgot to use it. Only Electron itself is faked: the handlers, the
// sender check and every file operation are the real ones, on a real directory.

import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const MAIN = require.resolve('../../main.js');
const PRELOAD = require.resolve('../../preload.js');

/** Load a fresh copy of a CommonJS module that gets `electron` from here. */
function loadWithElectron(file, electron) {
  const originalLoad = Module._load;
  Module._load = function load(request, ...rest) {
    return request === 'electron' ? electron : originalLoad.call(this, request, ...rest);
  };
  try {
    delete require.cache[file]; // each start is a new run of the app
    require(file);
  } finally {
    Module._load = originalLoad;
  }
}

/**
 * Start the main process over `userData`.
 *
 * `resourcesPath` is where a packaged app looks for the bundled sample; an empty
 * directory means a release without one. Returns `invoke(channel, ...args)`,
 * which calls a handler as the start page would, plus what the app opened outside,
 * the windows it created, its menu, and `request(url)` for its `app://` files.
 * `bridge()` is `window.electronAPI` as the real preload script makes it, and
 * `pickFolder` is what the user does in the native folder window, also in the one
 * for choosing photos. `clipboard` is empty until a test puts something on it.
 */
export async function startMainProcess({ userData, resourcesPath }) {
  const handlers = new Map();
  const appEvents = new Map();
  const external = [];
  const windows = [];
  const listeners = new Map();
  let menuTemplate = null;
  let serve = null;
  const clipboard = {
    has: () => false,
    availableFormats: () => [],
    readImage: () => ({ isEmpty: () => true }),
  };
  const user = { pickFolder: async () => ({ canceled: true, filePaths: [] }) };

  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.loaded = [];
      this.webContents = {
        id: windows.length + 1,
        on: () => {},
        session: { clearCache: async () => {} },
        setWindowOpenHandler: (handler) => { this.openHandler = handler; },
        openDevTools: () => {},
        // Reaches a page only over `bridge()`, as in the app.
        send: (channel, ...args) => { (listeners.get(channel) ?? []).forEach((listener) => listener({}, ...args)); },
      };
      windows.push(this);
    }
    static getAllWindows() { return windows; }
    once() {}
    on() {}
    setMenu() {}
    loadURL(url) { this.loaded.push(url); }
  }

  const electron = {
    app: {
      isPackaged: true,
      whenReady: () => Promise.resolve(),
      getPath: (name) => (name === 'userData' ? userData : path.join(userData, name)),
      getVersion: () => '0.0.0',
      on: (name, handler) => { appEvents.set(name, handler); },
      quit: () => {},
    },
    BrowserWindow,
    protocol: { registerSchemesAsPrivileged: () => {}, handle: (_scheme, handler) => { serve = handler; } },
    ipcMain: { handle: (channel, handler) => { handlers.set(channel, handler); } },
    shell: { openExternal: async (url) => { external.push(url); } },
    globalShortcut: {},
    Menu: {
      buildFromTemplate: (template) => { menuTemplate = template; return template; },
      setApplicationMenu: () => {},
    },
    dialog: { showOpenDialog: (_window, options) => user.pickFolder(options) },
    // The path itself is the answer: the tests ask which file would be sent.
    net: { fetch: async (url) => new Response(fileURLToPath(url)) },
    clipboard,
    nativeImage: {},
    session: { defaultSession: { clearCache: async () => {} } },
  };

  process.resourcesPath = resourcesPath;
  loadWithElectron(MAIN, electron);
  await new Promise((resolve) => { setImmediate(resolve); }); // whenReady().then(…)

  const event = { senderFrame: { url: 'app://home/index.html' }, sender: { id: 1 } };
  const invoke = (channel, ...args) => handlers.get(channel)(event, ...args);
  return {
    invoke,
    user,
    clipboard,
    /** Copy files, as in a file manager. */
    copyFiles: (paths) => Object.assign(clipboard, {
      availableFormats: () => ['text/uri-list'],
      read: () => paths.map((file) => pathToFileURL(file).href).join('\r\n'),
    }),
    menuLabels: () => menuTemplate.map((m) => m.label),
    request: (url) => serve({ url }),
    bridge: () => {
      let exposed;
      // The two things a page meets on the way: values arrive as copies, and an
      // error as a new one with a prefixed message.
      const overIpc = async (channel, ...args) => {
        try {
          return structuredClone(await invoke(channel, ...structuredClone(args)));
        } catch (err) {
          throw new Error(`Error invoking remote method '${channel}': ${err}`);
        }
      };
      loadWithElectron(PRELOAD, {
        contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api; } },
        ipcRenderer: {
          invoke: overIpc,
          on: (channel, listener) => { listeners.set(channel, [...(listeners.get(channel) ?? []), listener]); },
          removeListener: (channel, listener) => {
            listeners.set(channel, (listeners.get(channel) ?? []).filter((l) => l !== listener));
          },
        },
        webUtils: {},
      });
      return exposed;
    },
    external,
    windows,
    /** Click a menu item, found by a predicate over its template. */
    clickMenu: (matches) =>
      menuTemplate.flatMap((m) => m.submenu ?? []).find(matches).click(),
    /** Fire `will-navigate` in the main window; returns whether it was cancelled. */
    navigate: (url) => {
      let willNavigate;
      appEvents.get('web-contents-created')({}, {
        on: (name, handler) => { if (name === 'will-navigate') willNavigate = handler; },
      });
      let cancelled = false;
      willNavigate({ preventDefault: () => { cancelled = true; } }, url);
      return cancelled;
    },
  };
}
