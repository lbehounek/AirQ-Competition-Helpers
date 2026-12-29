import { createSerialQueue } from './serialQueue';

const INDEX_LOCK = 'airq-competitions-index';

/**
 * How long to wait for the list before giving up. A change of the list takes
 * milliseconds; only a tab that hangs in the middle of one holds it longer, and
 * then an error with a retry is better than a page that loads for ever.
 */
const WAIT_MS = 10_000;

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
 * these: both would wait for ever.
 */
export async function withIndexLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return queue(run);
  return await locks.request(INDEX_LOCK, { signal: AbortSignal.timeout(WAIT_MS) }, run);
}
