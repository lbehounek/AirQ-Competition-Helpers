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
 * The lock was not free in time: another tab holds it, and hangs or is stopped by the
 * browser. A class of its own, so that a page can say "another tab is in the way" instead
 * of a general failure (2026-12-31). The name is the one the browser gives a timeout.
 */
export class LockBusyError extends Error {
  override name = 'TimeoutError';
}

/** Did this fail only because another tab did not give a short lock back? */
export const isLockBusy = (error: unknown): boolean => error instanceof LockBusyError;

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
 * Run `run` while this page holds the lock `name`. Rejects with a `LockBusyError`, and
 * does not run it, when the lock is not free within `waitMs`. A run that has begun may
 * take as long as it needs.
 */
export async function runWithLock<T>(locks: LockManager, name: string, run: () => Promise<T>, waitMs = WAIT_MS): Promise<T> {
  const signal = signalAfter(waitMs);
  let started = false;
  try {
    return await locks.request(name, { signal }, () => {
      started = true;
      return run();
    });
  } catch (err) {
    // Recognised by what happened, not by the error: browsers differ in what they reject
    // with. An error of `run` itself has nothing to do with the lock.
    if (!started && signal.aborted) throw new LockBusyError(`Another tab holds ${name}`, { cause: err });
    throw err;
  }
}
