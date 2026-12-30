// The two short locks around single changes of files, and waiting for them.
// The long one, held while a tool has a competition open, is in tabLocks.ts.

/** One read-change-write of the list of competitions (indexLock.ts). */
export const INDEX_LOCK = 'airq-competitions-index';

/** One save or one delete of a competition (`withSessionLock`). */
export const sessionLockName = (id: string): string => `airq-session-${id}`;

/**
 * How long to wait for a short lock. A change takes milliseconds and the deletion of
 * a large competition seconds; only a tab that hangs in the middle of one takes
 * longer. Then an error with a retry is better than "Saving…" for ever.
 */
const WAIT_MS = 10_000;

/**
 * A signal that aborts after `ms`. `AbortSignal.timeout` does the same, but Safari has
 * had it only since 16.0 and Web Locks since 15.4; in between every save would fail.
 */
export function signalAfter(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException('The lock was not free in time', 'TimeoutError')), ms);
  return controller.signal;
}

/**
 * Run `run` while this page holds the lock `name`. Rejects with a `TimeoutError`, and
 * does not run it, when the lock is not free in time. A run that has begun may take as
 * long as it needs.
 */
export async function runWithLock<T>(locks: LockManager, name: string, run: () => Promise<T>): Promise<T> {
  return await locks.request(name, { signal: signalAfter(WAIT_MS) }, run);
}
