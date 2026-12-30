// Locks that say which tab has a competition open, and the way to ask that tab for
// its lock. Used by a tab of an app (competitionTab.ts) and by the start page
// before it deletes a competition (closeCompetitionTabs).

import { isWindowsApp } from '@airq/shared-platform';
import { INDEX_LOCK, sessionLockName } from './lockRequest';

/** The two apps that keep a competition open. One tab of EACH is a normal way of work. */
export const TAB_APPS = ['map', 'editor'] as const;
export type TabApp = (typeof TAB_APPS)[number];

/** Why a tab is asked for its competition. */
export type GiveUpReason = 'take-over' | 'delete';

/** What the asking page may tell the user while it waits for the other tab. */
export type AskProgress =
  /** Asked; no answer yet. */
  | 'waiting'
  /** The other tab answered and is finishing its save. */
  | 'saving'
  /** It is still saving after a long time. */
  | 'slow'
  /** It does not answer: frozen by the browser, or it hangs. */
  | 'silent';

/** What tabs say to each other. Everybody hears everything; `lock` says who is meant. */
export type TabMessage =
  /** For `delete` only a question to get ready: nothing is given up yet. */
  | { type: 'give-up'; lock: string; request: string; reason: GiveUpReason }
  /** `ready`: everything is finished, and the tab waits for the deletion. `from` is the tab's client id. */
  | { type: 'answer'; request: string; answer: 'saving' | 'refused' | 'ready'; from?: string }
  /** The deletion can no longer be cancelled; the lock is taken right after this. */
  | { type: 'deleting'; lock: string };

/** The part of `BroadcastChannel` that is used, so that tests can stand in for it. */
export type TabChannel = Pick<BroadcastChannel, 'postMessage' | 'close' | 'onmessage'>;

/** What this module needs from the browser; `locks` is null where there are none. */
export interface TabEnvironment {
  locks: LockManager | null;
  openChannel: () => TabChannel | null;
  /** Waiting times in milliseconds. */
  timing: {
    /** After a reload the lock of the page before may take a moment to be freed. */
    grace: number;
    /** How often the holder is asked again, and a waiting tab looks for a free lock. */
    repeat: number;
    /**
     * A lock has to stay free for this long before a waiting tab opens the competition
     * by itself: a tab that is only loading again gets it back within that time.
     */
    settle: number;
    /** Without an answer for this long, the other tab counts as not responding. */
    silent: number;
    /** With an answer but no result for this long, the user may stop waiting. */
    slow: number;
  };
}

/**
 * The real browser. Read when used, not when loaded: tests install their own.
 *
 * The Windows app counts as having no locks: it runs once and has one window, so
 * nothing else can have the competition open (`requestSingleInstanceLock` in
 * desktop/main.js).
 */
export function browserTabEnvironment(): TabEnvironment {
  const isWeb = typeof window !== 'undefined' && !isWindowsApp();
  return {
    locks: isWeb ? navigator.locks ?? null : null,
    openChannel: () => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('airq-tabs')),
    timing: { grace: 1500, repeat: 1000, settle: 3000, silent: 4000, slow: 20_000 },
  };
}

/** Name of the lock of one app and one competition. */
export const tabLockName = (app: TabApp, id: string): string => `airq-tab-${app}-${id}`;

/**
 * Name of the lock of one deletion. The start page holds it from the click on, so it says
 * two things: tabs that got ready stay so only while somebody has it, and a second start
 * page waits for the first one.
 */
export const deletionLockName = (id: string): string => `airq-delete-${id}`;

/** A lock this page holds until it calls `release`, closes, or somebody steals it. */
export interface HeldLock {
  name: string;
  release: () => void;
  /** Resolves when another page took the lock by force; otherwise never. */
  stolen: Promise<void>;
}

/**
 * Ask the browser for a lock. Resolves to null when it was not free
 * (`ifAvailable`) or when `signal` ended the wait. Rejects only when the browser
 * refuses locks altogether.
 */
export function holdLock(locks: LockManager, name: string, options: LockOptions = {}): Promise<HeldLock | null> {
  return new Promise((resolve, reject) => {
    let markStolen = () => {};
    const stolen = new Promise<void>((done) => { markStolen = done; });
    locks.request(name, options, (lock) => {
      if (!lock) {
        resolve(null);
        return undefined;
      }
      // The browser keeps the lock for as long as this promise is pending.
      return new Promise<void>((release) => resolve({ name, release, stolen }));
    }).catch((err: unknown) => {
      // After the lock was granted the only failure is that it was stolen, and
      // then the two calls below do nothing any more.
      markStolen();
      if (options.signal?.aborted) resolve(null);
      else reject(err);
    });
  });
}

/**
 * Take the competition from a tab that does not give it up. Returns its lock.
 *
 * WHY the short locks too: a tab that hangs, or that the browser stopped, in the middle
 * of a save holds them until it is closed. Whoever took the competition over opened it,
 * but could never save (review of 2026-12-29). The tab they are taken from cannot do
 * harm: without its tab lock the storage refuses its writes (writeGuard.ts).
 *
 * They are therefore taken only from a tool. The start page holds the locks of BOTH
 * tools, and only while it deletes; its writes are not guarded, so its short locks are
 * left alone and a save meanwhile fails with a message.
 */
export async function takeByForce(locks: LockManager, app: TabApp, id: string): Promise<HeldLock> {
  const { held = [] } = await locks.query();
  const holderOf = (name: string) => held.find((lock) => lock.name === name)?.clientId;
  const holder = holderOf(tabLockName(app, id));
  const isTool = holder !== undefined
    && TAB_APPS.every((other) => other === app || holderOf(tabLockName(other, id)) !== holder);

  // First, so that the old tab may not write any more when the others are free.
  const taken = (await holdLock(locks, tabLockName(app, id), { steal: true }))!; // `steal` never waits
  for (const name of [sessionLockName(id), INDEX_LOCK]) {
    if (isTool && holderOf(name) === holder) (await holdLock(locks, name, { steal: true }))!.release();
  }
  return taken;
}

/** An id for one request; `randomUUID` is missing on insecure origins. */
const newRequestId = (): string => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Ask the tab that holds `name` to give it up, and wait for it.
 *
 * Resolves with the lock; or 'refused' when the other tab could not save its work;
 * or 'stopped' after `stop`. It waits as long as it takes and only reports how it
 * goes: whether to use force is up to the caller.
 */
export async function askForLock(
  { locks, openChannel, timing }: TabEnvironment & { locks: LockManager },
  name: string,
  report: (progress: AskProgress) => void,
  stop: AbortSignal,
): Promise<HeldLock | 'refused' | 'stopped'> {
  const request = newRequestId();
  const startedAt = Date.now();
  let answeredAt: number | null = null;
  let refused = false;
  const waiting = new AbortController();
  const stopWaiting = () => waiting.abort();
  if (stop.aborted) return 'stopped';
  stop.addEventListener('abort', stopWaiting);

  const tell = () => {
    const now = Date.now();
    if (now - (answeredAt ?? startedAt) >= timing.silent) report('silent');
    else if (answeredAt === null) report('waiting');
    else report(now - startedAt >= timing.slow ? 'slow' : 'saving');
  };
  const channel = openChannel();
  if (channel) {
    channel.onmessage = ({ data }: MessageEvent<TabMessage>) => {
      if (data.type !== 'answer' || data.request !== request) return;
      answeredAt = Date.now();
      if (data.answer === 'refused') {
        refused = true;
        stopWaiting();
      } else tell();
    };
  }

  // In the queue BEFORE the holder is asked: it gives the lock up only when it
  // sees somebody waiting for it, and nobody else can then get in between. The
  // query comes back after the browser has dealt with the request.
  const granted = holdLock(locks, name, { signal: waiting.signal });
  granted.catch(() => {}); // reported by the await below
  let repeat: ReturnType<typeof setInterval> | undefined;
  try {
    await locks.query();
    // Asked again and again: each answer proves that the other tab still runs, and
    // needs no timer there (browsers slow the timers of hidden tabs down).
    const ask = () => {
      tell();
      channel?.postMessage({ type: 'give-up', lock: name, request, reason: 'take-over' } satisfies TabMessage);
    };
    ask();
    repeat = setInterval(ask, timing.repeat);
    return (await granted) ?? (refused ? 'refused' : 'stopped');
  } finally {
    clearInterval(repeat);
    stop.removeEventListener('abort', stopWaiting);
    channel?.close();
  }
}

/** The apps that have this competition open in some tab now. Empty without Web Locks. */
export async function appsWithOpenCompetition(id: string, env = browserTabEnvironment()): Promise<TabApp[]> {
  if (!env.locks) return [];
  const { held = [] } = await env.locks.query();
  return TAB_APPS.filter((app) => held.some((lock) => lock.name === tabLockName(app, id)));
}

/** The user gave the deletion up while another tab was still saving. Nothing was deleted. */
export class DeletionCancelledError extends Error {
  override name = 'DeletionCancelledError';
}

/** How the page that deletes lets the user decide while another tab is still saving. */
export interface DeletionWait {
  /**
   * What the deletion waits for: a tab that is saving, or that is saving for a long time
   * (`slow`). Null: it waits no longer, and `cancel` is not looked at any more.
   */
  report: (progress: 'saving' | 'slow' | null) => void;
  /** Aborted when the user does not want to wait: the work of the other tab is cut off. */
  force: AbortSignal;
  /** Aborted when the user gives the deletion up. */
  cancel: AbortSignal;
}

/**
 * Close the competition in every tab before the start page deletes it, and keep it
 * closed until the returned function is called.
 *
 * In two steps, because the user may cancel while one tab is still saving (2026-12-30):
 *
 * 1. Every tab that has the competition is asked to finish and save. It locks its screen
 *    and says that it is ready, but keeps the competition. When the deletion is cancelled,
 *    or this page is gone, it goes on with all it has.
 * 2. Only when all are ready, and the deletion can no longer be cancelled, their locks
 *    are taken, at once and past any other tab that waits for them.
 *
 * Before, each tab gave up as soon as it was done. A cancel then came too late for it, and
 * a tool opened anew during the wait was never asked at all.
 *
 * A tab that never answers does not hold the deletion up: the user has just confirmed it,
 * and the storage refuses the writes of that tab from then on (writeGuard.ts). A tab that
 * answers is still saving, perhaps the competition into a file, and is waited for: cut
 * off, it would leave neither the file nor the competition. Only the user may end that
 * wait, by `wait`. Without it nobody can be asked, so after a long time the deletion is
 * given up. Rejects with `DeletionCancelledError` when it was given up.
 *
 * Call it before any other lock is taken.
 */
export async function closeCompetitionTabs(id: string, env = browserTabEnvironment(), wait?: DeletionWait): Promise<() => void> {
  const { locks } = env;
  if (!locks) return () => {};
  const held: HeldLock[] = [await holdDeletion({ ...env, locks }, id, wait)];
  const release = () => held.forEach((lock) => lock.release());
  try {
    const page = (await holdersOf(locks)).get(deletionLockName(id));
    for (;;) {
      await untilTabsAreReady({ ...env, locks }, id, page, wait);
      tellTabs(env, TAB_APPS.map((app) => ({ type: 'deleting', lock: tabLockName(app, id) })));
      for (const app of TAB_APPS) held.push(await takeByForce(locks, app, id));
      // Another tab may have used force in this very moment. It has the competition open
      // now and was not asked, so all begins again.
      const holders = await holdersOf(locks);
      if (held.every((lock) => holders.get(lock.name) === page)) return release;
      held.splice(1).forEach((lock) => lock.release());
    }
  } catch (err) {
    release();
    throw err;
  }
}

/** Which page holds which lock now, by the name of the lock. */
async function holdersOf(locks: LockManager): Promise<Map<string | undefined, string | undefined>> {
  const { held = [] } = await locks.query();
  return new Map(held.map((lock) => [lock.name, lock.clientId]));
}

/** Send messages that need no answer. */
function tellTabs({ openChannel }: TabEnvironment, messages: TabMessage[]): void {
  const channel = openChannel();
  messages.forEach((message) => channel?.postMessage(message));
  channel?.close();
}

/**
 * Get the lock of the deletion. When another start page is deleting the same competition,
 * wait for it as for a tab that is saving, which is what that one waits for too.
 */
async function holdDeletion(
  { locks, timing }: TabEnvironment & { locks: LockManager },
  id: string,
  wait: DeletionWait | undefined,
): Promise<HeldLock> {
  const name = deletionLockName(id);
  const free = await holdLock(locks, name, { ifAvailable: true });
  if (free) return free;
  if (!wait) throw new DeletionCancelledError('Another page is deleting the competition');

  const decided = new AbortController();
  const stopWaiting = () => decided.abort();
  const decisions = [wait.force, wait.cancel];
  decisions.forEach((decision) => decision.addEventListener('abort', stopWaiting));
  const reports = [
    setTimeout(() => wait.report('saving'), timing.repeat),
    setTimeout(() => wait.report('slow'), timing.slow),
  ];
  try {
    const lock = await holdLock(locks, name, { signal: decided.signal });
    if (lock) return lock;
  } finally {
    reports.forEach(clearTimeout);
    decisions.forEach((decision) => decision.removeEventListener('abort', stopWaiting));
  }
  if (wait.cancel.aborted) throw new DeletionCancelledError('The deletion was cancelled');
  return (await holdLock(locks, name, { steal: true }))!; // `steal` never waits
}

/** What a deletion knows about one tab that has the competition open. */
interface AskedTab {
  askedAt: number;
  answeredAt: number | null;
  isReady: boolean;
}

/**
 * Ask the tabs that have the competition open to finish, and wait until all are ready.
 * Looks again and again who has it: a tool can be opened, closed or taken over by another
 * tab meanwhile, and the new one has to be asked as well. `page` is this page.
 *
 * When it resolves, the deletion can no longer be cancelled, and `wait` was told so.
 */
async function untilTabsAreReady(
  { locks, openChannel, timing }: TabEnvironment & { locks: LockManager },
  id: string,
  page: string | undefined,
  wait: DeletionWait | undefined,
): Promise<void> {
  const request = newRequestId();
  const startedAt = Date.now();
  const tabs = new Map<string | undefined, AskedTab>();
  let lookNow = () => {};
  const wake = () => lookNow();
  const decisions = wait ? [wait.force, wait.cancel] : [];
  decisions.forEach((decision) => decision.addEventListener('abort', wake));
  const channel = openChannel();
  if (channel) {
    channel.onmessage = ({ data }: MessageEvent<TabMessage>) => {
      const tab = data.type === 'answer' && data.request === request ? tabs.get(data.from) : undefined;
      if (!tab || data.type !== 'answer') return;
      const wasReady = tab.isReady;
      tab.answeredAt = Date.now();
      tab.isReady = data.answer === 'ready';
      // Not at every answer: each look asks again, and that would never rest.
      if (tab.isReady && !wasReady) wake();
    };
  }

  try {
    for (;;) {
      // Before the look, so that an answer that comes during it is not missed.
      const nextLook = new Promise<void>((done) => {
        lookNow = done;
        setTimeout(done, timing.repeat);
      });
      const holders = await holdersOf(locks);
      // No `await` from here to the return: no cancel is promised and then ignored.
      if (wait?.cancel.aborted) throw new DeletionCancelledError('The deletion was cancelled');
      if (holders.get(deletionLockName(id)) !== page) throw new DeletionCancelledError('Another page deletes the competition');
      const now = Date.now();
      const open = TAB_APPS.map((app) => tabLockName(app, id)).filter((name) => holders.has(name)).map((name) => {
        const holder = holders.get(name);
        const tab = tabs.get(holder) ?? { askedAt: now, answeredAt: null, isReady: false };
        tabs.set(holder, tab);
        return { name, tab };
      });
      const busy = open.map(({ tab }) => tab)
        .filter(({ askedAt, answeredAt, isReady }) => !isReady && (answeredAt !== null || now - askedAt < timing.silent));
      if (busy.length === 0 || wait?.force.aborted) {
        wait?.report(null);
        return;
      }

      const answered = busy.flatMap(({ answeredAt }) => answeredAt ?? []);
      // Also when one that answered fell silent: it may be in the middle of a file.
      const isSlow = now - startedAt >= timing.slow || answered.some((at) => now - at >= timing.silent);
      if (answered.length > 0 && isSlow) {
        if (!wait) throw new DeletionCancelledError('Another tab is still saving the competition');
        wait.report('slow');
      } else if (answered.length > 0 && now - startedAt >= timing.repeat) {
        // Nearly every tab needs only a moment; the page must not flicker with it.
        wait?.report('saving');
      }
      open.forEach(({ name }) =>
        channel?.postMessage({ type: 'give-up', lock: name, request, reason: 'delete' } satisfies TabMessage));
      await nextLook;
    }
  } finally {
    decisions.forEach((decision) => decision.removeEventListener('abort', wake));
    channel?.close();
  }
}
