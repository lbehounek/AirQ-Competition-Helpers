// Locks that say which tab has a competition open, and the way to ask that tab for
// its lock. Used by a tab of an app (competitionTab.ts) and by the start page
// before it deletes a competition (closeCompetitionTabs).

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
  | { type: 'give-up'; lock: string; request: string; reason: GiveUpReason }
  | { type: 'answer'; request: string; answer: 'saving' | 'refused' };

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
  const isWeb = typeof window !== 'undefined' && !window.electronAPI?.isElectron;
  return {
    locks: isWeb ? navigator.locks ?? null : null,
    openChannel: () => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('airq-tabs')),
    timing: { grace: 1500, repeat: 1000, settle: 3000, silent: 4000, slow: 20_000 },
  };
}

/** Name of the lock of one app and one competition. */
export const tabLockName = (app: TabApp, id: string): string => `airq-tab-${app}-${id}`;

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
  reason: GiveUpReason,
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
      channel?.postMessage({ type: 'give-up', lock: name, request, reason } satisfies TabMessage);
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

/**
 * Close the competition in every tab before the start page deletes it, and keep it
 * closed until the returned function is called.
 *
 * A tab that does not answer is closed by force: the user has just confirmed the
 * deletion, so there is no work in it to protect, and the storage refuses its
 * writes from then on (writeGuard.ts). Call it before any other lock is taken.
 */
export async function closeCompetitionTabs(id: string, env = browserTabEnvironment()): Promise<() => void> {
  const { locks } = env;
  if (!locks) return () => {};
  const held: HeldLock[] = [];
  const release = () => held.forEach((lock) => lock.release());
  try {
    // One after the other and always in this order, so that two start pages cannot
    // each hold what the other one waits for.
    for (const app of TAB_APPS) {
      const name = tabLockName(app, id);
      const free = await holdLock(locks, name, { ifAvailable: true });
      held.push(free ?? await takeForDeletion({ ...env, locks }, app, id));
    }
    return release;
  } catch (err) {
    release();
    throw err;
  }
}

/** Get the lock from the tab that holds it, by force once it does not cooperate. */
async function takeForDeletion(env: TabEnvironment & { locks: LockManager }, app: TabApp, id: string): Promise<HeldLock> {
  const stop = new AbortController();
  const lock = await askForLock(env, tabLockName(app, id), 'delete', (progress) => {
    if (progress === 'silent' || progress === 'slow') stop.abort();
  }, stop.signal);
  if (typeof lock === 'object') return lock;
  return takeByForce(env.locks, app, id);
}
