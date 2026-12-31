/**
 * Competitions that are just being opened, noted in a file of the storage.
 *
 * WHY: a failure or a cancel removes what it wrote by itself. A closed window or a
 * power cut cannot, and the photos would take up space with nothing pointing at them.
 * The note lets the next start find them, and a list that is being rebuilt from the
 * folders leave them out.
 *
 * An older version of the page, open in another tab, still takes them in. So being in
 * the list does not mean finished; only the editor's session, which is written last, does.
 */
import { COMPETITIONS_INDEX_FILE, OPENING_PROJECTS_FILE, type JsonReadResult } from '@airq/competitions';
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage';
import {
  COMPETITIONS_DIR,
  CORRIDORS_DIR,
  SESSION_FILE,
  TRY_MS,
  defaultLocks,
  existingDir,
  storedList,
  type ProjectList,
  type ProjectLocks,
} from './places';

/** Rebuilding an empty list reads it too, and leaves the unfinished ones out. */
export const OPENING_FILE = OPENING_PROJECTS_FILE;

/** Only ids we give ourselves: the file decides what gets deleted. */
const COMPETITION_ID = /^comp-[A-Za-z0-9-]+$/;

/** Ids noted now; a missing or damaged note means none. */
async function notedIds(storage: SafeReadStorage, root: DirectoryHandle): Promise<string[]> {
  const read = await storage.readJSONResult<{ ids?: unknown } | null>(root, OPENING_FILE);
  const ids = read.status === 'ok' ? read.data?.ids : null;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && COMPETITION_ID.test(id)) : [];
}

/** Note that `id` is being written. Rejects when that is impossible: then nothing starts. */
export async function noteOpening(storage: SafeReadStorage, root: DirectoryHandle, id: string, locks: ProjectLocks): Promise<void> {
  await locks.withList(async () => {
    await storage.writeJSON(root, OPENING_FILE, { ids: [...(await notedIds(storage, root)), id] });
  });
}

/** It is finished or removed. Best effort: a note left behind is checked at the next start. */
export async function forgetOpening(storage: SafeReadStorage, root: DirectoryHandle, id: string, locks: ProjectLocks): Promise<void> {
  try {
    await locks.withList(async () => {
      const ids = await notedIds(storage, root);
      await storage.writeJSON(root, OPENING_FILE, { ids: ids.filter((other) => other !== id) });
    });
  } catch (error) {
    console.warn('The note about an opened competition stayed:', error);
  }
}

/** What the list says about one competition; it comes from a file, so nothing is certain. */
type ListedEntry = { id?: unknown; name?: unknown; discipline?: unknown };

/**
 * The entry of a competition, read from the file as it is, because loading the list the
 * usual way may rebuild it from the very folders in question. `undefined` when it is not
 * in the list, `null` when that cannot be told.
 */
export async function listedEntry(storage: SafeReadStorage, root: DirectoryHandle, id: string): Promise<ListedEntry | undefined | null> {
  const read = await storage.readJSONResult<{ competitions?: unknown } | null>(root, COMPETITIONS_INDEX_FILE);
  if (read.status === 'missing') return undefined;
  const list = read.status === 'ok' ? read.data?.competitions : null;
  return Array.isArray(list) ? list.find((c: ListedEntry | null) => c?.id === id) : null;
}

/**
 * Is there no list, or an empty one? The next page then rebuilds it from the folders.
 * `null` when that cannot be told.
 */
async function willBeRebuilt(storage: SafeReadStorage, root: DirectoryHandle): Promise<boolean | null> {
  const read = await storage.readJSONResult<{ competitions?: unknown } | null>(root, COMPETITIONS_INDEX_FILE);
  if (read.status === 'missing') return true;
  const list = read.status === 'ok' ? read.data?.competitions : null;
  return Array.isArray(list) ? list.length === 0 : null;
}

/** The folder of a competition, or null when there is none. */
async function folderOf(storage: SafeReadStorage, root: DirectoryHandle, id: string): Promise<DirectoryHandle | null> {
  const all = await existingDir(storage, root, COMPETITIONS_DIR);
  return all && existingDir(storage, all, id);
}

/**
 * Remove a competition that was not finished: its files, and its entry if another page
 * has taken it into the list. True when nothing is left. The empty folder stays: the
 * storage has no way to remove it, and it never shows up as a competition.
 */
export async function removeOpening(storage: SafeReadStorage, root: DirectoryHandle, list: ProjectList, id: string): Promise<boolean> {
  try {
    // The files first. The other way round, a page loading the list in between would
    // take the folder in again.
    const dir = await folderOf(storage, root, id);
    if (dir) await storage.clearDirectory(dir);
    // The browser's storage ignores a file it cannot delete, so look.
    const emptied = !dir || (await storage.listDirectory(dir)).length === 0;
    const listed = await listedEntry(storage, root, id);
    if (listed) await list.remove(id);
    return emptied && listed !== null;
  } catch (error) {
    console.warn('An unfinished competition could not be removed:', error);
    return false;
  }
}

/** An empty file is what a browser leaves when it dies while creating one. */
const isEmpty = (read: JsonReadResult<unknown>): boolean => read.status === 'unreadable' && read.reason === 'parse' && read.text === '';

/**
 * How far the writing of a competition got.
 * - `whole`     the editor's session, written last, is there
 * - `worked-on` not whole, but somebody has already worked with it on the map
 * - `partial`   what an interrupted opening leaves behind
 * - `unknown`   a file is there and could not be read: then nothing may be deleted
 */
async function stateOf(storage: SafeReadStorage, root: DirectoryHandle, id: string): Promise<'whole' | 'worked-on' | 'partial' | 'unknown'> {
  const dir = await folderOf(storage, root, id);
  if (!dir) return 'partial';
  const session = await storage.readJSONResult<unknown>(dir, SESSION_FILE);
  if (session.status === 'unreadable' && session.reason === 'io') return 'unknown';
  if (session.status !== 'missing' && !isEmpty(session)) return 'whole';
  // The editor does not open a competition without its session, the map does. It counts
  // every change in `version`, which is 1 in what is written here.
  const mapDir = await existingDir(storage, dir, CORRIDORS_DIR);
  const map = mapDir ? await storage.readJSONResult<{ version?: unknown } | null>(mapDir, SESSION_FILE) : null;
  // A damaged one may hold work as well: opening writes it whole or leaves it empty.
  if (map?.status === 'unreadable' && !isEmpty(map)) return 'unknown';
  return map?.status === 'ok' && Number(map.data?.version) > 1 ? 'worked-on' : 'partial';
}

export interface CleanUpOptions {
  locks?: ProjectLocks;
  list?: ProjectList;
}

/**
 * Remove what an interrupted opening left behind. Call it at the start BEFORE the list
 * is loaded for the first time. Resolves to the number of competitions removed; never
 * rejects, and without any note it reads one small file and ends. For a page that is
 * opening a competition right now it waits a second at most.
 *
 * Deletes only what is certainly a leftover. Whatever could not be found out keeps its
 * files and its note, and the next start looks again (2026-12-31).
 */
export async function cleanUpInterruptedOpenings(storage: SafeReadStorage, options: CleanUpOptions = {}): Promise<number> {
  const given = options.locks ?? defaultLocks;
  // It waits for the list while it holds a competition, and nobody can save that one
  // meanwhile. With the usual 10 s a tab that hung with the list blocked it for as long
  // (2026-12-31). Whatever is not done in time stays noted for the next start.
  const locks: ProjectLocks = { ...given, withList: (run) => given.withList(run, TRY_MS) };
  const { list = storedList(storage, locks) } = options;
  let removed = 0;
  try {
    const { root } = await storage.init();
    for (const id of await notedIds(storage, root)) {
      let settled = false;
      // Whoever is opening it holds the lock until it has finished, and settles it itself.
      await locks.tryCompetition(id, async () => {
        const state = await stateOf(storage, root, id);
        // Under the lock of the list, because it decides about deleting: nobody is just
        // adding this competition, or replacing the file.
        const { listed, isListLost } = await locks.withList(async () => ({
          listed: await listedEntry(storage, root, id),
          isListLost: await willBeRebuilt(storage, root),
        }));
        if (state === 'unknown' || listed === null || isListLost === null) return;
        if (state === 'worked-on' || (state === 'whole' && listed)) settled = true;
        // Complete, and the list is gone: it may be a competition the user has worked in,
        // with a note that could not be removed. Rebuilding the list brings it back.
        else if (state === 'whole' && isListLost) settled = false;
        else {
          settled = await removeOpening(storage, root, list, id);
          if (settled) removed++;
        }
      });
      if (settled) await forgetOpening(storage, root, id, locks);
    }
  } catch (error) {
    console.warn('Unfinished competitions were not cleaned up:', error);
  }
  return removed;
}
