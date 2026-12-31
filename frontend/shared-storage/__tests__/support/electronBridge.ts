/**
 * Fake of the preload bridge (`window.electronAPI.storage`) whose other end is
 * the REAL main-process code, `desktop/lib/storageFiles.js`, on a temporary
 * directory. Only the Electron transport is faked, and it keeps the transport's
 * two properties the renderer depends on: values are structured-cloned, and a
 * rejection arrives re-wrapped as a plain `Error` with a prefixed message.
 */
import { createRequire } from 'node:module';
import type { ElectronBridge } from '@airq/shared-platform';

const require = createRequire(import.meta.url);
const { createStorageFiles } = require('../../../desktop/lib/storageFiles.js') as {
  createStorageFiles: (getRoot: () => string) => Record<string, (...args: unknown[]) => unknown>;
};

/** The bridge with only its storage: nothing here may touch the rest. */
export function createElectronBridge(rootPath: string): ElectronBridge {
  const files = createStorageFiles(() => rootPath);
  const invoke = (method: string) => async (...args: unknown[]) => {
    try {
      return structuredClone(files[method](...structuredClone(args)));
    } catch (err) {
      throw new Error(`Error invoking remote method '${method}': ${String(err)}`);
    }
  };
  return {
    isElectron: true,
    storage: {
      init: invoke('init'),
      ensureSessionDirs: invoke('ensureSessionDirs'),
      writeJSON: invoke('writeJson'),
      readJSON: invoke('readJson'),
      readJSONResult: invoke('readJsonResult'),
      savePhotoFile: invoke('savePhoto'),
      getPhotoBlob: invoke('getPhoto'),
      deletePhotoFile: invoke('deletePhoto'),
      clearDirectory: invoke('clearDirectory'),
      deleteSessionDir: invoke('deleteSession'),
      getDirectoryHandle: invoke('getDirectory'),
      listDirectory: invoke('listDirectory'),
      getStorageStats: async () => ({ usage: 0, quota: null }),
    } as ElectronBridge['storage'],
  } as ElectronBridge;
}
