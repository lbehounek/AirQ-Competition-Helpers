import { hasVariants, isUntouchedCorridorsSession, VARIANTS_FILE } from '../../competitions/src/corridorsContent';
import { runWithLock, sessionLockName } from './lockRequest';
import type { DirectoryHandle, SafeReadStorage } from './types';

/**
 * Id of the competition whose folder `path` is in, or null for shared files. The web has
 * slashes in its paths, the Windows app backslashes: with slashes only, no competition was
 * found there and the map could not tell whether a photo is in the editor (2027-01-01).
 * The last such folder counts, the ones before it can be the name of a Windows account.
 */
export const competitionOfPath = (path: string): string | null =>
  /.*[\\/](?:competitions|sessions)[\\/]([^\\/]+)/.exec(path)?.[1] ?? null;

const isNotFound = (e: unknown): boolean => (e as { name?: string } | null)?.name === 'NotFoundError';

/**
 * Was this competition deleted while a page still had it open, or did it never
 * exist? True only when BOTH the list was read and does not have it, AND its
 * folder has neither the editor's `session.json` nor a map with any work in it, nor
 * variants of a course, which is also what a rebuilt list would bring back. Whatever cannot be read
 * counts as "no": the caller closes the user's work on a yes.
 *
 * WHY: only the start page deletes, and a map or editor left open (another tab,
 * the browser's Back button) went on saving. The new file in the emptied folder
 * then brought the deleted competition back into the list (review of 2026-12-28).
 */
export async function wasCompetitionDeleted(
  storage: Pick<SafeReadStorage, 'readJSON' | 'readJSONResult' | 'getDirectoryHandle' | 'listDirectory'>,
  root: DirectoryHandle,
  id: string,
): Promise<boolean> {
  try {
    const index = await storage.readJSON<{ competitions?: Array<{ id?: unknown } | null> }>(root, 'competitions-index.json');
    if (!Array.isArray(index?.competitions) || index.competitions.some((c) => c?.id === id)) return false;
    // A folder with a session is a competition the list lost, not a deleted one.
    const all = await storage.getDirectoryHandle(root, 'competitions', { create: false });
    const folder = await storage.getDirectoryHandle(all, id, { create: false });
    const entries = (await storage.listDirectory(folder)).map((e) => e.name);
    if (entries.includes('session.json')) return false;
    if (!entries.includes('corridors')) return true;
    const corridors = await storage.getDirectoryHandle(folder, 'corridors', { create: false });
    const map = await storage.readJSONResult(corridors, 'session.json');
    const variants = await storage.readJSONResult(corridors, VARIANTS_FILE);
    return (map.status === 'missing' || (map.status === 'ok' && isUntouchedCorridorsSession(map.data)))
      && (variants.status === 'missing' || (variants.status === 'ok' && !hasVariants(variants.data)));
  } catch (e) {
    return isNotFound(e);
  }
}

/**
 * Run a write of the editor's `session.json`, or the deletion of the whole
 * competition, while no other tab does either. Never nest two for one id: the
 * inner one would only wait until it fails.
 *
 * The start page copies a new name into that file by reading and rewriting it
 * whole. Without the lock, a save of the editor in another tab that landed in
 * between was replaced by the older content. A deletion holds it too, so that a
 * save is either finished before the folder is emptied, or finds the competition
 * gone from the list. The browser frees the lock when a
 * tab closes. Where locks do not exist (tests), it simply runs.
 *
 * Rejects when a tab that hangs keeps the lock: the save then counts as failed and
 * the user can repeat it. It used to wait without a limit, and "Saving…" never ended
 * (review of 2026-12-29). Taking a competition by force takes this lock as well, see
 * `takeByForce`.
 */
export async function withSessionLock<T>(id: string, run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? await runWithLock(locks, sessionLockName(id), run) : run();
}
