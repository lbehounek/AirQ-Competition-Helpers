/**
 * What saving and opening need from the main process of the Windows app: photos in
 * parts, the list of competitions and the free space. The names are those of
 * `desktop/preload.js`; what stands behind them is `desktop/lib/projectFiles.js`.
 */
import type { CompetitionMetadata } from '@airq/competitions';
import type { DirectoryHandle } from '@airq/shared-storage';
import { remoteBytes, type ByteSource } from './bytes';
import type { ProjectList } from './places';

/** Answer to `startSave`, the native window for saving included. */
export type StartedSave =
  | { status: 'cancelled' }
  | { status: 'not-enough-space'; neededBytes: number; freeBytes: number | null }
  | { status: 'ready'; token: string; fileName: string };

/** Answer to `writePart`. Anything else that goes wrong rejects. */
export type WrittenPart =
  | { status: 'written' }
  | { status: 'not-enough-space'; neededBytes: number; freeBytes: number | null };

/** The part of `window.electronAPI` this package uses besides the storage. */
export interface WindowsBridge {
  competitions: {
    list(): Promise<{ competitions: CompetitionMetadata[] }>;
    addOpened(entry: CompetitionMetadata): Promise<unknown>;
    removeUnfinished(id: string): Promise<unknown>;
  };
  projectFile: {
    startSave(name: string, size: number, competitionId: string): Promise<StartedSave>;
    writePart(token: string, bytes: Uint8Array): Promise<WrittenPart>;
    finishSave(token: string): Promise<string>;
    abortSave(token: string): Promise<void>;
    startOpen(competitionId: string | null): Promise<{ canceled: true } | { canceled: false; token: string; name: string; size: number }>;
    readPart(token: string, from: number, length: number): Promise<Uint8Array>;
    closeOpened(token: string): Promise<void>;
    photoSize(photosPath: string, photoId: string): Promise<number>;
    readPhotoPart(photosPath: string, photoId: string, from: number, length: number): Promise<Uint8Array>;
    freeSpace(): Promise<number | null>;
  };
}

/** The bridge of the Windows app; null in a browser. */
export function windowsBridge(): WindowsBridge | null {
  const api = (globalThis as { electronAPI?: Partial<WindowsBridge> }).electronAPI;
  return api?.projectFile ? (api as WindowsBridge) : null;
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
