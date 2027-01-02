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
 * `window.electronAPI` as the real preload script makes it, over the given stand-ins
 * for `ipcRenderer` and `webUtils`.
 */
export function loadBridge(ipcRenderer, webUtils = {}) {
  let exposed;
  loadWithElectron(PRELOAD, {
    contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api; } },
    ipcRenderer,
    webUtils,
  });
  return exposed;
}

/**
 * Start the main process over `userData`.
 *
 * `resourcesPath` is where a packaged app looks for the bundled sample; an empty
 * directory means a release without one. Returns `invoke(channel, ...args)`,
 * which calls a handler as the start page would, plus what the app opened outside,
 * the windows it created, its menu, and `request(url)` for its `app://` files.
 * `bridge()` is `window.electronAPI` as the real preload script makes it, and
 * `pickFolder`, `pickFile` and `saveFile` are what the user does in the native windows;
 * `pickFile` is also the one for choosing photos. `clipboard` is empty until a test puts
 * something on it.
 *
 * `channels()` names everything the main process answers to.
 *
 * `isPackaged: false` is a developer's run, `browser(url)` plays the system browser, and
 * `canEncrypt: false` a system that cannot keep a secret.
 *
 * `alreadyRunning` starts it as a second copy of the app. `emit(name)` fires an event of
 * `app`, and `calls` lists what was done to the app and its windows, in order.
 */
export async function startMainProcess({ userData, resourcesPath, alreadyRunning = false, isPackaged = true, browser = null, canEncrypt = true }) {
  const handlers = new Map();
  const appEvents = new Map();
  const external = [];
  const windows = [];
  const listeners = new Map();
  const calls = [];
  const headerRules = [];
  let menuTemplate = null;
  let serve = null;
  const clipboard = {
    has: () => false,
    availableFormats: () => [],
    readImage: () => ({ isEmpty: () => true }),
  };
  const user = {
    pickFolder: async () => ({ canceled: true, filePaths: [] }),
    pickFile: async () => ({ canceled: true, filePaths: [] }),
    saveFile: async () => ({ canceled: true }),
  };

  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.loaded = [];
      this.webContents = {
        id: windows.length + 1,
        events: new Map(),
        on(name, handler) { this.events.set(name, handler); },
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
    on(name, handler) { if (name === 'closed') this.close = handler; }
    setMenu() {}
    minimized = false;
    visible = true;
    isMinimized() { return this.minimized; }
    isVisible() { return this.visible; }
    restore() { calls.push('restore'); this.minimized = false; }
    focus() { calls.push('focus'); }
    loadURL(url) {
      this.loaded.push(url);
      this.navigate();
    }
    reload() { this.navigate(); }
    /** What Electron reports before a page goes away; also for frames and for `#anchors`. */
    navigate(details = {}) {
      this.webContents.events.get('did-start-navigation')?.({ isMainFrame: true, isSameDocument: false, ...details });
    }
  }

  const electron = {
    app: {
      isPackaged,
      whenReady: () => Promise.resolve(),
      getPath: (name) => (name === 'userData' ? userData : path.join(userData, name)),
      getVersion: () => '0.0.0',
      on: (name, handler) => { appEvents.set(name, handler); },
      quit: () => { calls.push('quit'); },
      isReady: () => true,
      requestSingleInstanceLock: () => !alreadyRunning,
      releaseSingleInstanceLock: () => { calls.push('release'); },
    },
    BrowserWindow,
    protocol: { registerSchemesAsPrivileged: () => {}, handle: (_scheme, handler) => { serve = handler; } },
    ipcMain: { handle: (channel, handler) => { handlers.set(channel, handler); } },
    // `browser` plays the system browser for an address the app opens; without it the address is only noted.
    shell: { openExternal: async (url) => { external.push(url); await browser?.(url); } },
    // The encryption of the system: not readable as text, and tied to "this user".
    safeStorage: {
      isAsyncEncryptionAvailable: async () => canEncrypt,
      encryptStringAsync: async (text) => Buffer.from(`locked:${Buffer.from(text).toString('hex')}`),
      decryptStringAsync: async (bytes) => {
        const [, hex] = /^locked:([0-9a-f]+)$/.exec(bytes.toString()) ?? [];
        if (!hex) throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptStringAsync.');
        return { result: Buffer.from(hex, 'hex').toString(), shouldReEncrypt: false };
      },
    },
    globalShortcut: {},
    Menu: {
      buildFromTemplate: (template) => { menuTemplate = template; return template; },
      setApplicationMenu: () => {},
    },
    dialog: {
      showOpenDialog: (_window, options) => (
        options.properties.includes('openFile') ? user.pickFile(options) : user.pickFolder(options)
      ),
      showSaveDialog: (_window, options) => user.saveFile(options),
    },
    // The path itself is the answer: the tests ask which file would be sent.
    net: { fetch: async (url) => new Response(fileURLToPath(url)) },
    clipboard,
    nativeImage: {},
    session: {
      defaultSession: {
        clearCache: async () => {},
        webRequest: { onBeforeSendHeaders: ({ urls }, listener) => { headerRules.push({ urls, listener }); } },
      },
    },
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
    /** The headers a request to `url` leaves with, and the patterns that touched it. */
    sentHeaders: async (url, requestHeaders) => {
      const [scheme, rest] = url.split('://');
      const rules = headerRules.filter(({ urls }) => urls.some((one) => one === `${scheme}://${rest.split('/')[0]}/*`));
      let headers = requestHeaders;
      for (const { listener } of rules) headers = (await new Promise((send) => { listener({ url, requestHeaders: headers }, send); })).requestHeaders;
      return headers;
    },
    channels: () => [...handlers.keys()],
    /** A handler as the main process registered it, to call it as somebody else than a page of the app. */
    handler: (channel) => handlers.get(channel),
    bridge: () => {
      // The two things a page meets on the way: values arrive as copies, and an
      // error as a new one with a prefixed message.
      const overIpc = async (channel, ...args) => {
        try {
          return structuredClone(await invoke(channel, ...structuredClone(args)));
        } catch (err) {
          throw new Error(`Error invoking remote method '${channel}': ${err}`);
        }
      };
      return loadBridge({
        invoke: overIpc,
        on: (channel, listener) => { listeners.set(channel, [...(listeners.get(channel) ?? []), listener]); },
        removeListener: (channel, listener) => {
          listeners.set(channel, (listeners.get(channel) ?? []).filter((l) => l !== listener));
        },
      });
    },
    external,
    windows,
    calls,
    emit: (name) => appEvents.get(name)({}),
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
