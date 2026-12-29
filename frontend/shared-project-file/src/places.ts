/** Where a competition lives in the storage, the locks around it, and its list. */
import {
  addCompetition,
  loadCompetitionsIndex,
  saveCompetitionsIndex,
  type CompetitionMetadata,
} from '@airq/competitions';
import { withSessionLock, type DirectoryHandle, type SafeReadStorage } from '@airq/shared-storage';

export const COMPETITIONS_DIR = 'competitions';
export const SESSION_FILE = 'session.json';
export const PHOTOS_DIR = 'photos';
export const CORRIDORS_DIR = 'corridors';

/**
 * How the package keeps other tabs out. Order everywhere: a competition first, the
 * list inside it, never two of the same kind.
 *
 * SEAM: `withIndexLock` of `@airq/shared-storage` belongs into `withList` as soon as
 * it is on main (branch fix/one-writer); until then nobody locks the list, so a lock
 * of our own would only pretend to protect it.
 */
export interface ProjectLocks {
  withCompetition<T>(id: string, run: () => Promise<T>): Promise<T>;
  withList<T>(run: () => Promise<T>): Promise<T>;
}

export const defaultLocks: ProjectLocks = {
  withCompetition: withSessionLock,
  withList: (run) => run(),
};

/**
 * The list of competitions, as far as opening needs it. Each call is one step for
 * everybody else, so the implementation takes the lock of the list by itself.
 *
 * SEAM: with fix/one-writer the main process of the Windows app is the only one who
 * writes the list, so there `add` has to ask it instead (`storedList` is refused).
 */
export interface ProjectList {
  /** Names in the list with their ids. Rejects when the list cannot be read. */
  load(): Promise<Array<Pick<CompetitionMetadata, 'id' | 'name'>>>;
  /** Add the finished competition and make it the open one. */
  add(entry: CompetitionMetadata): Promise<void>;
}

/** The list kept in a file of the storage. */
export function storedList(storage: SafeReadStorage, locks: ProjectLocks): ProjectList {
  /** Read the list; reading may repair it, so only inside the lock. */
  const read = async () => {
    const { root } = await storage.init();
    const location = { root, competitionsDir: await storage.getDirectoryHandle(root, COMPETITIONS_DIR, { create: true }) };
    return { location, index: (await loadCompetitionsIndex(storage, location)).index };
  };
  return {
    load: () => locks.withList(async () => (await read()).index.competitions),
    add: (entry) => locks.withList(async () => {
      const { location, index } = await read();
      // An empty list is compared with the folders when it is read, and ours exists by
      // now. Without the filter the first competition would be listed twice.
      const competitions = index.competitions.filter((c) => c.id !== entry.id);
      await saveCompetitionsIndex(storage, location, addCompetition({ ...index, competitions }, entry));
    }),
  };
}

export const isNotFound = (error: unknown): boolean => (error as { name?: string } | null)?.name === 'NotFoundError';

/** A directory that may not exist: null then. Any other failure rejects. */
export async function existingDir(storage: SafeReadStorage, parent: DirectoryHandle, name: string): Promise<DirectoryHandle | null> {
  try {
    return await storage.getDirectoryHandle(parent, name, { create: false });
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** Readable text of anything thrown, for logs. Not meant for the screen. */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
