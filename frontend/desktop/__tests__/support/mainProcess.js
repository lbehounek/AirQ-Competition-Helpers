// Runs the real `main.js` with a stand-in for the `electron` module.
//
// The IPC handlers are where the extracted libraries, the settings and the
// notices come together, and a unit test of a library cannot notice that a
// handler forgot to use it. Only Electron itself is faked: the handlers, the
// sender check and every file operation are the real ones, on a real directory.

import Module, { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const MAIN = require.resolve('../../main.js');

/**
 * Start the main process over `userData`.
 *
 * `resourcesPath` is where a packaged app looks for the bundled sample; an empty
 * directory means a release without one. Returns `invoke(channel, ...args)`,
 * which calls a handler as the launcher would, plus what the app opened outside,
 * the windows it created and its menu.
 */
export async function startMainProcess({ userData, resourcesPath }) {
  const handlers = new Map();
  const appEvents = new Map();
  const external = [];
  const windows = [];
  let menuTemplate = null;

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
    protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
    ipcMain: { handle: (channel, handler) => { handlers.set(channel, handler); } },
    shell: { openExternal: async (url) => { external.push(url); } },
    globalShortcut: {},
    Menu: {
      buildFromTemplate: (template) => { menuTemplate = template; return template; },
      setApplicationMenu: () => {},
    },
    dialog: {},
    net: {},
    clipboard: {},
    nativeImage: {},
    session: { defaultSession: { clearCache: async () => {} } },
  };

  const originalLoad = Module._load;
  Module._load = function load(request, ...rest) {
    return request === 'electron' ? electron : originalLoad.call(this, request, ...rest);
  };
  process.resourcesPath = resourcesPath;
  try {
    delete require.cache[MAIN]; // each start is a new run of the app
    require(MAIN);
    await new Promise((resolve) => { setImmediate(resolve); }); // whenReady().then(…)
  } finally {
    Module._load = originalLoad;
  }

  const event = { senderFrame: { url: 'app://home/index.html' }, sender: { id: 1 } };
  return {
    invoke: (channel, ...args) => handlers.get(channel)(event, ...args),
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
