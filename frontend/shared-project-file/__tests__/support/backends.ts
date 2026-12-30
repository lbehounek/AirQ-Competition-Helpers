/** Both storages the apps run on, each on its own empty place. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ElectronStorage, OPFSStorage, type DirectoryHandle, type SafeReadStorage } from '@airq/shared-storage';
import { createElectronBridge } from '../../../shared-storage/__tests__/support/electronBridge';
import { installOpfs, MemoryDirectory } from '../../../shared-storage/__tests__/support/inMemoryOpfs';

export interface Backend {
  storage: SafeReadStorage;
  dispose(): void;
}

/** The browser: the real `OPFSStorage` over a file system in memory. */
function opfs(): Backend {
  const root = new MemoryDirectory();
  const dispose = installOpfs(async () => root);
  // The stand-in offers one byte, which is enough for no competition.
  navigator.storage.estimate = async () => ({ usage: 0, quota: 1e9 });
  return { storage: new OPFSStorage(), dispose };
}

/** Windows: the real `ElectronStorage` and the real code of the main process. */
function electron(): Backend {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-project-file-'));
  window.electronAPI = createElectronBridge(root);
  return {
    storage: new ElectronStorage(),
    dispose: () => {
      delete window.electronAPI;
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

export const BACKENDS = [
  { name: 'browser', create: opfs },
  { name: 'Windows', create: electron },
];

/** Every file below `dir` with its content; JSON parsed, the rest as hexadecimal text. */
export async function allFiles(storage: SafeReadStorage, dir?: DirectoryHandle, prefix = ''): Promise<Record<string, unknown>> {
  const at = dir ?? (await storage.init()).root;
  const result: Record<string, unknown> = {};
  for (const { name, isDirectory } of await storage.listDirectory(at)) {
    if (isDirectory) {
      Object.assign(result, await allFiles(storage, await storage.getDirectoryHandle(at, name), `${prefix}${name}/`));
    } else if (name.endsWith('.json')) {
      result[prefix + name] = await storage.readJSON(at, name);
    } else {
      // Windows keeps the extension in the name, the browser does not.
      const id = name.replace(/\.(jpg|png)$/, '');
      result[prefix + id] = Buffer.from(await (await storage.getPhotoBlob(at, id)).arrayBuffer()).toString('hex');
    }
  }
  return result;
}

/** Files of one competition, by their path inside its folder. */
export async function competitionFiles(storage: SafeReadStorage, id: string): Promise<Record<string, unknown>> {
  const { root } = await storage.init();
  const all = await storage.getDirectoryHandle(root, 'competitions');
  return allFiles(storage, await storage.getDirectoryHandle(all, id));
}

/**
 * The same storage with `before` called ahead of every step that changes something,
 * with the number of the step from 1. It can throw, or cancel. `estimate` replaces
 * what the storage says about free space.
 */
export function watched(
  storage: SafeReadStorage,
  before: (step: number, method: string, args: unknown[]) => void,
  estimate?: { usage: number | null; quota: number | null },
): SafeReadStorage {
  let step = 0;
  return new Proxy(storage, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (key === 'getStorageEstimate' && estimate) return async () => estimate;
      if (typeof value !== 'function') return value;
      return async (...args: unknown[]) => {
        const creates = key === 'getDirectoryHandle' && (args[2] as { create?: boolean } | undefined)?.create;
        if (creates || key === 'writeJSON' || key === 'savePhotoFile') before(++step, String(key), args);
        return value.apply(target, args);
      };
    },
  });
}
