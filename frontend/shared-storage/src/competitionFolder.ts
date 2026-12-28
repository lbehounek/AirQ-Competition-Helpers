import type { DirectoryHandle, StorageInterface } from './types';

const isNotFound = (e: unknown): boolean => (e as { name?: string } | null)?.name === 'NotFoundError';

/**
 * Was this competition deleted while a page still had it open, or did it never
 * exist? True only when BOTH the list was read and does not have it, AND its
 * folder has no `session.json`. Whatever cannot be read counts as "no": the
 * caller closes the user's work on a yes.
 *
 * WHY: only the start page deletes, and a map or editor left open (another tab,
 * the browser's Back button) went on saving. The new file in the emptied folder
 * then brought the deleted competition back into the list (review of 2026-12-28).
 */
export async function wasCompetitionDeleted(
  storage: Pick<StorageInterface, 'readJSON' | 'getDirectoryHandle' | 'listDirectory'>,
  root: DirectoryHandle,
  id: string,
): Promise<boolean> {
  try {
    const index = await storage.readJSON<{ competitions?: Array<{ id?: unknown } | null> }>(root, 'competitions-index.json');
    if (!Array.isArray(index?.competitions) || index.competitions.some((c) => c?.id === id)) return false;
    // A folder with a session is a competition the list lost, not a deleted one.
    const all = await storage.getDirectoryHandle(root, 'competitions', { create: false });
    const folder = await storage.getDirectoryHandle(all, id, { create: false });
    return !(await storage.listDirectory(folder)).some((e) => e.name === 'session.json');
  } catch (e) {
    return isNotFound(e);
  }
}

/**
 * Run a write of the editor's `session.json` while no other tab writes it.
 *
 * The start page copies a new name into that file by reading and rewriting it
 * whole. Without the lock, a save of the editor in another tab that landed in
 * between was replaced by the older content. The browser frees the lock when a
 * tab closes. Where locks do not exist (tests), it simply runs.
 */
export async function withSessionLock<T>(id: string, run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? await locks.request(`airq-session-${id}`, run) : run();
}
