// The one place every write to the browser's storage passes through.
//
// WHY here and not in the pages: a page that lost its competition to another tab
// must not write it any more, whatever asks for the write: a save already running,
// a delayed one, the last save while the page is closing. Only the storage sees
// all of them (STO-09, 2026-12-29). See competitionTab.ts for who sets the guard.

/**
 * Runs one write. `path` is the directory it goes to. `run` must await `mayWrite()`
 * right before the step that changes a file; that rejects when this page may not
 * write any more.
 */
export type WriteGuard = <T>(path: string, run: (mayWrite: () => Promise<void>) => Promise<T>) => Promise<T>;

/** Nothing is guarded: the start page, tests, and browsers without Web Locks. */
const unguarded: WriteGuard = (_path, run) => run(async () => {});

let guard: WriteGuard = unguarded;

/** Set the guard of this page; null removes it. */
export function setWriteGuard(next: WriteGuard | null): void {
  guard = next ?? unguarded;
}

/** Run a write under the guard of this page. */
export const guardedWrite: WriteGuard = (path, run) => guard(path, run);
