/**
 * Competitions that are just being opened, noted in a file of the storage.
 *
 * WHY: a failure or a cancel removes what it wrote by itself. A closed window or a
 * power cut cannot, and the photos would take up space with nothing pointing at them.
 * With an empty list it would be worse: the list is then rebuilt from the folders, and
 * half a competition would appear in it. The note lets the next start find them.
 */
import { COMPETITIONS_INDEX_FILE } from '@airq/competitions';
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage';
import { COMPETITIONS_DIR, defaultLocks, existingDir, type ProjectLocks } from './places';

export const OPENING_FILE = 'opening-projects.json';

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

/**
 * Is the competition in the list? Read from the file as it is, because loading the
 * list the usual way may rebuild it from the very folders in question. `null` when it
 * cannot be told, and then nothing may be deleted.
 */
export async function isListed(storage: SafeReadStorage, root: DirectoryHandle, id: string): Promise<boolean | null> {
  const read = await storage.readJSONResult<{ competitions?: unknown } | null>(root, COMPETITIONS_INDEX_FILE);
  if (read.status === 'missing') return false;
  const list = read.status === 'ok' ? read.data?.competitions : null;
  return Array.isArray(list) ? list.some((c: { id?: unknown } | null) => c?.id === id) : null;
}

/**
 * Remove the files of a competition that is not in the list. True when nothing is
 * left. The empty folder stays: the storage has no way to remove it, and it never
 * shows up as a competition.
 */
export async function removeUnlisted(storage: SafeReadStorage, root: DirectoryHandle, id: string): Promise<boolean> {
  try {
    if ((await isListed(storage, root, id)) !== false) return false;
    const all = await existingDir(storage, root, COMPETITIONS_DIR);
    const dir = all && (await existingDir(storage, all, id));
    if (!dir) return true;
    await storage.clearDirectory(dir);
    // The browser's storage ignores a file it cannot delete, so look.
    return (await storage.listDirectory(dir)).length === 0;
  } catch (error) {
    console.warn('An unfinished competition could not be removed:', error);
    return false;
  }
}

/**
 * Remove what an interrupted opening left behind. Call it at the start BEFORE the list
 * is loaded for the first time. Resolves to the number of competitions removed; never
 * rejects, and without any note it reads one small file and ends.
 */
export async function cleanUpInterruptedOpenings(storage: SafeReadStorage, locks: ProjectLocks = defaultLocks): Promise<number> {
  let removed = 0;
  try {
    const { root } = await storage.init();
    for (const id of await notedIds(storage, root)) {
      // Another tab may be opening it right now; it holds the lock until it has finished.
      const done = await locks.withCompetition(id, async () => {
        if ((await isListed(storage, root, id)) === true) return true;
        const gone = await removeUnlisted(storage, root, id);
        if (gone) removed++;
        return gone;
      });
      if (done) await forgetOpening(storage, root, id, locks);
    }
  } catch (error) {
    console.warn('Unfinished competitions were not cleaned up:', error);
  }
  return removed;
}
