// A sign of the editor for the map: "what is stored is older than what is on my screen".
//
// WHY (2027-01-01): the map deletes the file of a photo unless the stored session of the
// editor needs it. With a full storage the editor could not store the photo it had just
// taken over, so the map did not see it there and deleted the only file of a photo that
// lay on a sheet. Nothing can be written into a full storage, but a lock takes no room.
//
// A lock rather than a message: an editor that is frozen cannot answer, and one that has
// crashed or was closed has no work left to protect, and the browser frees its locks.
import { browserTabEnvironment, holdLock, type TabEnvironment } from './tabLocks';

/** Name of the sign for one competition. Nobody ever waits for this lock. */
export const unsavedLockName = (id: string): string => `airq-unsaved-${id}`;

type Env = Pick<TabEnvironment, 'locks'>;

/**
 * Show the sign for competition `id` until the returned function is called, or the page is
 * closed or crashes. Shared, so that a tab which took the competition over can show its own
 * beside the one of a frozen tab. Without Web Locks it does nothing.
 */
export function showUnsavedEdits(id: string, { locks }: Env = browserTabEnvironment()): () => void {
  if (!locks) return () => {};
  const shown = holdLock(locks, unsavedLockName(id), { mode: 'shared' }).catch((err: unknown) => {
    console.warn('[storage] the sign about unsaved edits could not be shown', err);
    return null;
  });
  return () => { void shown.then(lock => lock?.release()); };
}

/**
 * Does an editor have edits of this competition that are not stored? Only looks who holds
 * the lock, so it never waits. Rejects when the browser does not say.
 *
 * Ask BEFORE the stored session is read: once the sign is gone, everything is stored. The
 * other way round, a save that ended in between would leave an old answer without the sign.
 */
export async function hasUnsavedEdits(id: string, { locks }: Env = browserTabEnvironment()): Promise<boolean> {
  if (!locks) return false;
  const { held = [] } = await locks.query();
  return held.some(lock => lock.name === unsavedLockName(id));
}
