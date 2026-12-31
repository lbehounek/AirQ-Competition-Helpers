/** Where a competition lives in the storage, the locks around it, and its list. */
import {
  addCompetition,
  forgetOpenedHere,
  loadCompetitionsIndex,
  removeCompetition,
  saveCompetitionsIndex,
  type CompetitionMetadata,
} from '@airq/competitions';
import { withIndexLock, withSessionLock, type DirectoryHandle, type SafeReadStorage } from '@airq/shared-storage';

export const COMPETITIONS_DIR = 'competitions';
export const SESSION_FILE = 'session.json';
export const PHOTOS_DIR = 'photos';
export const CORRIDORS_DIR = 'corridors';

/**
 * How the package keeps other tabs out. Order everywhere: a competition first, the
 * list inside it, never two of the same kind.
 */
export interface ProjectLocks {
  withCompetition<T>(id: string, run: () => Promise<T>): Promise<T>;
  /**
   * The same lock for somebody in a hurry. False, and `run` was not called, when another
   * page keeps it: the clean-up must not hold up a second start page for as long as the
   * first one writes a competition.
   */
  tryCompetition(id: string, run: () => Promise<void>): Promise<boolean>;
  /** Rejects when another page keeps the list for longer than `waitMs`, or 10 s when left out. */
  withList<T>(run: () => Promise<T>, waitMs?: number): Promise<T>;
}

/**
 * How long the clean-up waits. Not zero: after a reload the browser needs a moment to
 * free the lock of the page that is gone, and that is just when there is work to do.
 */
export const TRY_MS = 1000;

/** `withSessionLock` with a short wait. It has no such form, so the name of its lock is here again. */
async function trySessionLock(id: string, run: () => Promise<void>): Promise<boolean> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) {
    await run();
    return true;
  }
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), TRY_MS);
  let started = false;
  try {
    await locks.request(`airq-session-${id}`, { signal: waiting.signal }, async () => {
      started = true;
      clearTimeout(timer);
      await run();
    });
    return true;
  } catch (error) {
    if (started) throw error; // it comes from `run`, not from the waiting
    return false;
  }
}

export const defaultLocks: ProjectLocks = {
  withCompetition: withSessionLock,
  tryCompetition: trySessionLock,
  withList: withIndexLock,
};

/**
 * The list of competitions, as far as opening needs it. Each call is one step for
 * everybody else, so the implementation takes the lock of the list by itself.
 *
 * In the Windows app the main process is the only one who writes the list, so there it
 * is asked instead (`windowsList`); `storedList` would be refused.
 */
export interface ProjectList {
  /**
   * Names in the list with their ids. Rejects when the list cannot be read, or on the web
   * when another tab keeps its lock: the competition could not be added to it then either,
   * and it is better to say so before gigabytes of photos are written.
   */
  load(): Promise<Array<Pick<CompetitionMetadata, 'id' | 'name'>>>;
  /**
   * Add the finished competition and make it the open one. `beforeWrite` is called at the
   * last moment before that happens, after any waiting for a lock, with the names of the
   * others in the list; what it returns is the entry that is added. When it rejects, the
   * list stays as it is and `add` rejects with the same.
   */
  add(entry: CompetitionMetadata, beforeWrite?: (taken: string[]) => Promise<CompetitionMetadata>): Promise<void>;
  /**
   * Take a competition out whose files are already gone. Needed although only a finished
   * one is ever added: an empty list is rebuilt from the folders by whichever page loads
   * it, and takes in one that is just being written.
   */
  remove(id: string): Promise<void>;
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
    add: (entry, beforeWrite) => locks.withList(async () => {
      const { location, index } = await read();
      // An empty list is compared with the folders when it is read, and ours exists by
      // now. Without the filter the first competition would be listed twice.
      const competitions = index.competitions.filter((c) => c.id !== entry.id);
      const added = (await beforeWrite?.(competitions.map((c) => c.name))) ?? entry;
      await saveCompetitionsIndex(storage, location, addCompetition({ ...index, competitions }, added));
      // The one from the file is the later choice. Left noted, a competition opened in this
      // tab before would take its place on the start page (2026-12-31).
      forgetOpenedHere();
    }),
    remove: (id) => locks.withList(async () => {
      const { location, index } = await read();
      await saveCompetitionsIndex(storage, location, removeCompetition(index, id).index);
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
