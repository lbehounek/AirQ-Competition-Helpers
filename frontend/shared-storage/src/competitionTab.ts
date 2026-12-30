// One tab per app and competition (STO-09, 2026-12-29).
//
// WHY: the map and the editor keep a competition in memory and write it back as a
// whole. With the same one open in two tabs, each save replaced what the other tab
// had saved. So a tab opens a competition only while it holds the browser's lock
// for it (Web Locks), and the storage refuses the writes of a tab that lost it.
// The map in one tab and the editor in another have different locks on purpose.
//
// The browser frees the lock when a tab closes, reloads or crashes. A live tab
// gives it up when another one asks for it, after saving; a tab that does not
// answer can have it taken. See docs/PERSISTENCE.md, "One tab per competition".
import { signalAfter } from './lockRequest';
import {
  askForLock,
  browserTabEnvironment,
  deletionLockName,
  holdLock,
  tabLockName,
  takeByForce,
  type AskProgress,
  type GiveUpReason,
  type HeldLock,
  type TabApp,
  type TabChannel,
  type TabEnvironment,
  type TabMessage,
} from './tabLocks';
import { setWriteGuard, type WriteGuard } from './writeGuard';

/** What the page should show. */
export type TabState =
  /** Asking the browser; takes a moment only after a reload. */
  | { phase: 'opening' }
  /** The competition is ours: show the app. */
  | { phase: 'open' }
  /** Open in another tab. `asking` is set after the user chose to continue here. */
  | { phase: 'elsewhere'; asking: AskProgress | null; refused: boolean }
  /**
   * Another tab asked for it: the app stays on screen, locked, and saves. `deleting` is
   * there when the start page wants to delete it, which the user may still cancel.
   */
  | { phase: 'handing-over'; deleting?: true }
  /**
   * Given up for good. Nothing this page still does can be saved. `saved` is false
   * when the competition was taken by force, so its last changes may be missing.
   * `fileLost` is there when a file outside the storage was being written and is not
   * whole (`waitForFile`); its dialog has gone with the app and cannot say so.
   */
  | { phase: 'moved'; reason: GiveUpReason; saved: boolean; fileLost?: true };

export interface CompetitionTab {
  getState: () => TabState;
  subscribe: (onChange: () => void) => () => void;
  /**
   * Open the competition `id` in this tab as soon as no other tab has it. Call it
   * once per page, before the app reads anything.
   */
  start: (app: TabApp, id: string) => Promise<void>;
  /** The user wants to continue here: ask the other tab to save and give it up. */
  takeOver: () => Promise<void>;
  /** The other tab does not answer, or takes too long: go on without it. */
  takeOverByForce: () => Promise<void>;
  /** In a tab that gave the competition up: load the page again and take it back. */
  reopenHere: () => void;
  /**
   * Set what saves the work of the app before it gives the competition up. It
   * resolves to false when something could not be saved; the tab then keeps it.
   * Returns a function that removes it.
   */
  onHandOver: (save: () => Promise<boolean>) => () => void;
  /**
   * The competition is being written into a file outside the storage. Keep it until
   * `written` ends, which says whether the file is whole: giving it up closes the app,
   * and that stopped the writing without a word (2026-12-30). Must be called when the
   * writing starts.
   */
  waitForFile: (written: Promise<boolean>) => void;
}

/** Thrown by every write of a tab that does not have the competition. */
export class CompetitionOpenElsewhereError extends Error {
  override name = 'CompetitionOpenElsewhereError';
}

/** A confirmation from the browser that the lock is ours holds for this long. */
const CONFIRMED_FOR_MS = 1000;

/** sessionStorage: take the competition over right after the reload. */
const REOPEN_KEY = 'airq-tab-reopen';
/**
 * sessionStorage: which page of this tab was put aside for the Back button, and may
 * hold the lock `name` there. One note per lock: the other tool, opened in between,
 * must not remove it (2026-12-29).
 */
const leftKey = (name: string) => `airq-tab-left-${name}`;
/**
 * Lock held by a page that came back from that cache, for as long as it is shown. A
 * duplicated tab has a copy of the notes, and without this sign it would take the
 * competition from a page that is in use again.
 */
const backLockName = (clientId: string | undefined) => `airq-tab-back-${clientId}`;

/** Read a note this tab left for its next page, and remove it. */
function takeNote(key: string): string | null {
  try {
    const value = window.sessionStorage.getItem(key);
    window.sessionStorage.removeItem(key);
    return value;
  } catch {
    return null; // refused by the browser; the notes only save the user a click
  }
}

/** Leave a note for the next page of this tab. */
function leaveNote(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // as above
  }
}

/** Id of the competition whose folder `path` is in, or null for shared files. */
const competitionOfPath = (path: string): string | null =>
  /\/(?:competitions|sessions)\/([^/]+)/.exec(path)?.[1] ?? null;

/** Wait for `ms`. */
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Let the page show a new state before going on. */
const nextTask = () => pause(0);

/** Create the tab object. The apps share one, `competitionTab`; tests make their own. */
export function createCompetitionTab(
  getEnvironment: () => TabEnvironment = browserTabEnvironment,
  reload: () => void = () => window.location.reload(),
  installGuard: (guard: WriteGuard | null) => void = setWriteGuard,
): CompetitionTab {
  let env = getEnvironment();
  let state: TabState = { phase: 'opening' };
  const listeners = new Set<() => void>();
  let lockOf = (id: string) => id;
  let wanted = '';
  /** What `wanted` is the lock of. */
  let wantedOf: [app: TabApp, id: string] = ['editor', ''];
  let channel: TabChannel | null = null;
  let save: () => Promise<boolean> = async () => true;

  /** Locks held now: the one of the open competition, plus any the app wrote to. */
  const held = new Map<string, HeldLock>();
  /** The same names, kept after they are given up, to recognise a late question. */
  const ours = new Set<string>();
  /** How the browser calls this page in the list of locks. */
  let clientId: string | undefined;
  /** The sign that this page is back from the browser's cache; see `backLockName`. */
  let back: Promise<HeldLock | null> | null = null;
  let confirmedAt = 0;
  let confirming: Promise<void> | null = null;

  /** Writes running now, and who waits for the last one to end. */
  let running = 0;
  let onIdle: Array<() => void> = [];
  /** One of them has ended. */
  const oneEnded = () => {
    running -= 1;
    if (running === 0) onIdle.splice(0).forEach((done) => done());
  };
  /** Files outside the storage being written now; each counts in `running` as well. */
  let filesRunning = 0;
  /** One of them failed while the competition was being handed over. */
  let fileFailed = false;

  /** Requests the running hand-over has to answer. */
  const requests = new Map<string, GiveUpReason>();
  /** Why the competition will be gone from here. `delete` only when that is certain. */
  let goneFor: GiveUpReason = 'take-over';
  /**
   * Set while only the deletion is waited for: nothing runs here any more. `saved` is
   * false when the work could not be stored; it is still in the app then.
   */
  let ready: { saved: boolean } | null = null;
  let lastRefused = '';
  let stopAsking: AbortController | null = null;
  let looking = false;
  /** Taking by force now. A second click would take the lock from ourselves. */
  let forcing = false;
  let lookAgain: ReturnType<typeof setInterval> | undefined;

  const show = (next: TabState) => {
    state = next;
    listeners.forEach((notify) => notify());
  };
  const answer = (request: string, text: 'saving' | 'refused' | 'ready') =>
    channel?.postMessage({ type: 'answer', request, answer: text, from: clientId } satisfies TabMessage);
  const mayWrite = () => state.phase === 'open' || state.phase === 'handing-over';

  /** Give everything up. From here on every write of this page is refused. */
  function giveUp(saved: boolean, reason = goneFor) {
    const locks = [...held.values()];
    held.clear();
    const fileLost = filesRunning > 0 || fileFailed;
    show({ phase: 'moved', reason, saved, ...(fileLost ? { fileLost } : {}) });
    // After the state, so that no write can slip in once the lock is free.
    locks.forEach((lock) => lock.release());
  }

  /**
   * The lock `name` was taken from this tab. What it had is stored only if it was ready
   * for that.
   *
   * This is heard before the news why. A tab that was waiting for a deletion takes it for
   * the reason, or the screen would first say something else for a moment, and then looks:
   * another tab may have used force.
   */
  function cutOff(name: string) {
    const isGuess = goneFor !== 'delete' && state.phase === 'handing-over' && state.deleting === true;
    giveUp(ready?.saved ?? false, isGuess ? 'delete' : goneFor);
    if (!isGuess) return;
    void (async () => {
      const [holder, deleter] = [await holderOf(name), await holderOf(deletionLockOf(name))];
      if (holder !== deleter && state.phase === 'moved' && goneFor !== 'delete') show({ ...state, reason: 'take-over' });
    })().catch(() => {}); // only the wording is at stake
  }

  /** Remember a granted lock and notice when somebody takes it by force. */
  function keep(lock: HeldLock) {
    held.set(lock.name, lock);
    ours.add(lock.name);
    void lock.stolen.then(() => { if (held.get(lock.name) === lock) cutOff(lock.name); });
  }

  /**
   * Ask the browser whether the locks are still ours, and give up when they are not.
   *
   * WHY not rely on being told: a tab the browser froze can wake up in the middle
   * of a write, before it hears that its lock was taken meanwhile.
   */
  function confirm(): Promise<void> {
    confirming ??= (async () => {
      const names = [...held.keys()];
      const askedAt = Date.now();
      try {
        const { held: all = [] } = await env.locks!.query();
        const lost = names.find((name) =>
          held.has(name) && !all.some((lock) => lock.name === name && lock.clientId === clientId));
        if (!lost) confirmedAt = askedAt;
        else if (mayWrite()) cutOff(lost);
      } catch (err) {
        // Says nothing about the lock; being told still works.
        console.warn('The locks of this tab could not be checked:', err);
      } finally {
        confirming = null;
      }
    })();
    return confirming;
  }
  // While the deletion is waited for, the lock can be gone at any moment, and a late write
  // would put a file back into the emptied folder. So every write asks then.
  const isConfirmed = () => !ready && Date.now() - confirmedAt < CONFIRMED_FOR_MS;

  /** Locks asked for by a write, so that parallel writes ask once. */
  const claims = new Map<string, Promise<void>>();

  /**
   * Make sure this tab has the competition it is about to write to. Normally it has:
   * the exception is a competition the app created or chose itself after it started.
   * Does not wait, so it cannot block a write that holds other locks.
   */
  function claim(name: string): Promise<void> {
    if (held.has(name)) return Promise.resolve();
    const claimed = claims.get(name) ?? (async () => {
      const lock = await holdLock(env.locks!, name, { ifAvailable: true });
      if (!lock) throw new CompetitionOpenElsewhereError('The competition is open in another tab');
      if (mayWrite()) keep(lock);
      else lock.release();
    })().finally(() => claims.delete(name));
    claims.set(name, claimed);
    return claimed;
  }

  const refuseWrite = () => new CompetitionOpenElsewhereError('The competition continues in another tab');

  const guard: WriteGuard = async (path, run) => {
    if (!mayWrite()) throw refuseWrite();
    running += 1;
    try {
      const id = competitionOfPath(path);
      // Started now and awaited only before the file changes: the last save of a
      // closing page has no time for one more question in front of it.
      const allowed = (async () => {
        if (id) await claim(lockOf(id));
        if (!isConfirmed()) await confirm();
      })();
      allowed.catch(() => {}); // reported by `check`, if the write gets that far
      const check = async () => {
        await allowed;
        // Again when the write took long, or the browser froze the page in it.
        if (!isConfirmed()) await confirm();
        if (!mayWrite()) throw refuseWrite();
      };
      return await run(check);
    } finally {
      oneEnded();
    }
  };

  /** See `CompetitionTab.waitForFile`. */
  function waitForFile(written: Promise<boolean>) {
    running += 1;
    filesRunning += 1;
    void written.catch(() => false).then((isWhole) => {
      filesRunning -= 1;
      // Otherwise the dialog is still in sight and says it itself.
      if (!isWhole && state.phase === 'handing-over') fileFailed = true;
      oneEnded();
    });
  }

  /** The lock of a deletion of the competition that `lockName` belongs to. */
  const deletionLockOf = (lockName: string) => deletionLockName(lockName.slice(lockOf('').length));

  /** The page that holds the lock now, as the browser calls it. */
  const holderOf = async (name: string) =>
    (await env.locks!.query()).held?.find((lock) => lock.name === name)?.clientId;

  /**
   * Is `wanted` held by the page this very tab showed before, which the browser keeps
   * in its cache for the Back button? It cannot answer, and it saved when it was left.
   */
  async function isHeldByLeftPage(left: string | null): Promise<boolean> {
    if (!left) return false;
    const { held: all = [] } = await env.locks!.query();
    return all.some((lock) => lock.name === wanted && lock.clientId === left)
      && !all.some((lock) => lock.name === backLockName(left));
  }

  /** The competition is ours: remember it and show the app. */
  async function open(lock: HeldLock) {
    stopAsking?.abort();
    clearInterval(lookAgain);
    clientId = await holderOf(lock.name);
    confirmedAt = 0;
    keep(lock);
    show({ phase: 'open' });
  }

  /** Who still waits for this lock? The one who asked may be gone, or has cancelled. */
  async function whoWaitsFor(lockName: string): Promise<{ takeOver: boolean; deletion: boolean }> {
    const { held: all = [], pending = [] } = await env.locks!.query();
    return {
      takeOver: pending.some((lock) => lock.name === lockName),
      deletion: all.some((lock) => lock.name === deletionLockOf(lockName)),
    };
  }

  /**
   * Wait for `work`, but not for longer than somebody waits for the lock: the user has to
   * get this tab back soon after cancelling. Resolves to undefined then; `work` goes on.
   */
  async function whileWaitedFor<T>(lockName: string, work: Promise<T>): Promise<T | undefined> {
    let ended: { result: T } | undefined;
    const end = work.then((result) => { ended = { result }; });
    for (;;) {
      await Promise.race([end, pause(env.timing.repeat)]);
      if (ended) return ended.result;
      const asked = await whoWaitsFor(lockName);
      if (state.phase !== 'handing-over' || (!asked.takeOver && !asked.deletion)) return undefined;
    }
  }

  /**
   * Save, then give the competition up; or keep it when it could not be saved. For a
   * deletion it only gets ready: the start page takes the lock once the deletion is
   * certain (`closeCompetitionTabs`), and until then nothing may be lost here (2026-12-30).
   */
  async function handOver(lockName: string, reason: GiveUpReason) {
    const stillHere = () => state.phase === 'handing-over';
    fileFailed = false;
    show({ phase: 'handing-over', ...(reason === 'delete' ? { deleting: true } : {}) });
    // The screen is locked by now, which also ends the typing in a text field, and
    // the app has put its last change into the work to be saved.
    await nextTask();
    while (stillHere()) {
      const saved = await whileWaitedFor(lockName, save().catch((err: unknown) => {
        console.error('Saving before another tab takes over failed:', err);
        return false;
      }));
      const asked = await whoWaitsFor(lockName);
      if (saved === undefined || !stillHere() || (!asked.takeOver && !asked.deletion)) break;
      // A confirmed deletion is not stopped by work that cannot be stored.
      if (!saved && !asked.deletion) {
        requests.forEach((why, request) => {
          if (why !== 'take-over') return;
          lastRefused = request;
          answer(request, 'refused');
        });
        break;
      }
      if (running > 0) {
        // Something else is being written. Let it finish and look again.
        const idle = new Promise<true>((done) => { onIdle.push(() => done(true)); });
        if (!await whileWaitedFor(lockName, idle)) break;
        continue;
      }
      if (!asked.deletion) {
        giveUp(true);
        break;
      }
      ready = { saved };
      requests.forEach((why, request) => { if (why === 'delete') answer(request, 'ready'); });
      while (stillHere() && (await whoWaitsFor(lockName)).deletion) await pause(env.timing.repeat);
      ready = null;
      // Cancelled. Another tab may be waiting for the competition as well.
      if (stillHere()) show({ phase: 'handing-over' });
    }
    requests.clear();
    if (stillHere()) show({ phase: 'open' });
    if (state.phase === 'open') goneFor = 'take-over';
  }

  /** A question or news from another page. */
  function onMessage({ data }: MessageEvent<TabMessage>) {
    if (data.type === 'answer' || !ours.has(data.lock)) return;
    if (data.type === 'deleting') {
      goneFor = 'delete';
      // The lock can be gone before this news is here, for a frozen tab long before.
      if (state.phase === 'moved' && state.reason !== 'delete') show({ ...state, reason: 'delete' });
      return;
    }
    if (state.phase === 'moved' || !held.has(data.lock)) return;
    const { request, reason } = data;
    if (request === lastRefused) return answer(request, 'refused');
    answer(request, reason === 'delete' && ready && running === 0 ? 'ready' : 'saving');
    requests.set(request, reason);
    if (state.phase === 'open') void handOver(data.lock, reason);
    else if (reason === 'delete' && state.phase === 'handing-over' && !state.deleting) show({ phase: 'handing-over', deleting: true });
  }

  /** Open the competition by itself once the other tab is closed or has crashed. */
  async function lookWhetherFree() {
    // Not while hidden: a tab nobody looks at must not take it.
    const mayOpen = () => state.phase === 'elsewhere' && !state.asking && document.visibilityState !== 'hidden';
    if (!mayOpen() || looking) return;
    looking = true;
    try {
      // A tab that loads again frees the lock for a moment, and the user goes on
      // working there. So it counts as free only after it was free for a while.
      for (let i = 0; i < 10; i += 1) {
        const { held: all = [] } = await env.locks!.query();
        if (all.some((lock) => lock.name === wanted)) return;
        await pause(env.timing.settle / 10);
      }
      if (!mayOpen()) return;
      const lock = await holdLock(env.locks!, wanted, { ifAvailable: true });
      if (lock) await open(lock);
    } finally {
      looking = false;
    }
  }

  async function takeOver() {
    if (state.phase !== 'elsewhere' || state.asking) return;
    show({ phase: 'elsewhere', asking: 'waiting', refused: false });
    stopAsking = new AbortController();
    const result = await askForLock({ ...env, locks: env.locks! }, wanted, (asking) => {
      if (state.phase === 'elsewhere' && state.asking !== asking) show({ phase: 'elsewhere', asking, refused: false });
    }, stopAsking.signal);
    // Granted in the very moment the user chose force: that one goes on.
    if (typeof result === 'object' && forcing) result.release();
    else if (typeof result === 'object') await open(result);
    else if (result === 'refused') show({ phase: 'elsewhere', asking: null, refused: true });
  }

  async function takeOverByForce() {
    if (forcing || state.phase !== 'elsewhere' || (state.asking !== 'silent' && state.asking !== 'slow')) return;
    forcing = true;
    try {
      stopAsking?.abort();
      await open(await takeByForce(env.locks!, ...wantedOf));
    } finally {
      forcing = false;
    }
  }

  /** The browser's Back button brought this page back from its cache. */
  function onPageShow(event: PageTransitionEvent) {
    if (!event.persisted || state.phase !== 'open') return;
    [...held.keys()].forEach((name) => takeNote(leftKey(name)));
    back = holdLock(env.locks!, backLockName(clientId));
    back.catch(() => {}); // the lock of the competition itself is checked below
    // Its lock may be gone and the files may have changed. Everything was saved when
    // the page was left, so the stored state is the right one to show.
    void confirm().then(() => { if (state.phase === 'moved') reload(); });
  }

  /** The page is being left. Tell the next one of this tab if the browser keeps it. */
  function onPageHide(event: PageTransitionEvent) {
    if (!event.persisted || state.phase !== 'open') return;
    [...held.keys()].forEach((name) => leaveNote(leftKey(name), `${clientId}`));
    void back?.then((lock) => lock?.release(), () => {});
    back = null;
  }

  async function start(app: TabApp, id: string) {
    env = getEnvironment();
    // No Web Locks (an old browser, or not a secure page): work as before them.
    if (!env.locks) return show({ phase: 'open' });
    const { locks, timing } = env;
    lockOf = (competition) => tabLockName(app, competition);
    wanted = lockOf(id);
    wantedOf = [app, id];
    const reopening = takeNote(REOPEN_KEY) === wanted;
    const left = takeNote(leftKey(wanted));
    try {
      let lock = await holdLock(locks, wanted, { signal: signalAfter(reopening ? 0 : timing.grace) });
      if (!lock && await isHeldByLeftPage(left)) lock = await takeByForce(locks, app, id);
      installGuard(guard);
      channel = env.openChannel();
      if (channel) channel.onmessage = onMessage;
      window.addEventListener('pageshow', onPageShow);
      window.addEventListener('pagehide', onPageHide);
      if (lock) return await open(lock);
    } catch (err) {
      console.warn('This browser refuses locks; the competition is not protected from a second tab:', err);
      installGuard(null);
      return show({ phase: 'open' });
    }
    show({ phase: 'elsewhere', asking: null, refused: false });
    lookAgain = setInterval(() => void lookWhetherFree(), timing.repeat * 2);
    document.addEventListener('visibilitychange', () => void lookWhetherFree());
    if (reopening) await takeOver();
  }

  return {
    getState: () => state,
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => { listeners.delete(onChange); };
    },
    start,
    takeOver,
    takeOverByForce,
    waitForFile,
    reopenHere: () => {
      leaveNote(REOPEN_KEY, wanted);
      reload();
    },
    onHandOver: (next) => {
      save = next;
      return () => { if (save === next) save = async () => true; };
    },
  };
}

/** The tab of this page. */
export const competitionTab = createCompetitionTab();
