/**
 * What saving and opening need from the main process of the Windows app: photos in
 * parts, the list of competitions and the free space. The bridge is described in
 * `@airq/shared-platform`; what stands behind it is `desktop/lib/projectFiles.js`.
 */
import type { ElectronBridge } from '@airq/shared-platform';
import type { DirectoryHandle } from '@airq/shared-storage';
import { remoteBytes, type ByteSource } from './bytes';
import type { ProjectList } from './places';

/** The part of `window.electronAPI` this package uses besides the storage. */
export interface WindowsBridge extends Pick<ElectronBridge, 'projectFile'> {
  competitions: Pick<ElectronBridge['competitions'], 'list' | 'addOpened' | 'removeUnfinished'>;
}

/** The bridge of the Windows app; null in a browser. */
export function windowsBridge(): WindowsBridge | null {
  const api = globalThis.window?.electronAPI;
  return api?.projectFile ? api : null;
}

/** The list, whose only writer is the main process. It needs no lock here: it does one thing at a time. */
export const windowsList = ({ competitions }: WindowsBridge): ProjectList => ({
  load: async () => (await competitions.list()).competitions,
  add: async (entry, beforeWrite) => {
    const { competitions: listed } = await competitions.list();
    const taken = listed.filter((c) => c.id !== entry.id).map((c) => c.name);
    await competitions.addOpened((await beforeWrite?.(taken)) ?? entry);
  },
  remove: async (id) => { await competitions.removeUnfinished(id); },
});

/** `SaveProjectOptions.readPhoto` for Windows: only the part being read is in memory. */
export const windowsPhotoReader = ({ projectFile }: WindowsBridge) =>
  async ({ path }: DirectoryHandle, photoId: string): Promise<ByteSource> => {
    try {
      const size = await projectFile.photoSize(path, photoId);
      return remoteBytes(size, (from, length) => projectFile.readPhotoPart(path, photoId, from, length));
    } catch (error) {
      // Only the text of an error gets through the bridge, and "is not there" has to be
      // told apart from "cannot be read".
      if (/NotFound:/.test(String(error))) throw Object.assign(new Error(`Photo not found: ${photoId}`), { name: 'NotFoundError' });
      throw error;
    }
  };
