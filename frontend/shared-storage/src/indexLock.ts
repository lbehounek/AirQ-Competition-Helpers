import { INDEX_LOCK, runWithLock } from './lockRequest';
import { createSerialQueue } from './serialQueue';

/** Without Web Locks at least the changes of this one page do not overlap. */
const queue = createSerialQueue();

/**
 * Run one read-change-write of `competitions-index.json` while no other tab does
 * one. A plain read needs it too, because reading can repair the file.
 *
 * WHY: the start page, the editor and a second tab each used to read the whole
 * list, change it and write it back. Of two changes at the same time one was
 * lost, for example a new competition (STO-10, 2026-12-29).
 *
 * ORDER OF LOCKS: competition first (`withSessionLock`, the lock of an open tab),
 * then this one. Never ask for a competition inside `run`, and never nest two of
 * these: both would only wait until they fail.
 */
export async function withIndexLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return queue(run);
  return await runWithLock(locks, INDEX_LOCK, run);
}
