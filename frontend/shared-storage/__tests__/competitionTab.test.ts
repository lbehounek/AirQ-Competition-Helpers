/**
 * STO-09, 2026-12-29: the same competition open in two tabs of one app overwrote
 * itself. The tabs here share a browser stand-in (support/fakeBrowser.ts) and one
 * real `OPFSStorage`; landing/e2e-web/two-tabs.spec.ts does the same in Chromium.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCompetitionTab, type CompetitionTab } from '../src/competitionTab';
import { OPFSStorage } from '../src/opfsStorage';
import { appsWithOpenCompetition, closeCompetitionTabs, DeletionCancelledError, type DeletionWait, type TabApp } from '../src/tabLocks';
import type { DirectoryHandle } from '../src/types';
import { setWriteGuard, type WriteGuard } from '../src/writeGuard';
import { FakeBrowser, type FakePage } from './support/fakeBrowser';
import { MemoryDirectory, installOpfs } from './support/inMemoryOpfs';

const ID = 'comp-1';
const FILE = `competitions/${ID}/session.json`;

let browser: FakeBrowser;
let root: MemoryDirectory;
let uninstall: () => void;
let dir: DirectoryHandle;
const storage = new OPFSStorage();

/** One tab with an app in it. */
interface Tab {
  page: FakePage;
  tab: CompetitionTab;
  reload: ReturnType<typeof vi.fn>;
  /** Save as this tab. */
  write: (text: string) => Promise<void>;
  phase: () => string;
}

async function openTab(name: string, app: TabApp = 'editor', id = ID): Promise<Tab> {
  const page = browser.open(name);
  const reload = vi.fn();
  let guard: WriteGuard | null = null;
  const tab = createCompetitionTab(page.environment, reload, (next) => { guard = next; });
  await tab.start(app, id);
  return {
    page, tab, reload,
    write: (text) => { setWriteGuard(guard); return storage.writeJSON(dir, 'session.json', text); },
    phase: () => tab.getState().phase,
  };
}
const stored = async () => JSON.parse((await root.text(FILE))!) as string;
const phaseOf = (t: Tab, phase: string) => vi.waitFor(() => expect(t.phase()).toBe(phase), { timeout: 2000 });

/** Longer than `slow` of the stand-in, after which force used to come by itself. */
const LONG = 300;

beforeEach(async () => {
  browser = new FakeBrowser();
  root = new MemoryDirectory();
  uninstall = installOpfs(async () => root);
  window.sessionStorage.clear();
  const handles = await storage.init();
  const all = await storage.getDirectoryHandle(handles.root, 'competitions', { create: true });
  dir = await storage.getDirectoryHandle(all, ID, { create: true });
  await storage.writeJSON(dir, 'session.json', 'start');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  setWriteGuard(null);
  uninstall();
  vi.restoreAllMocks();
});

describe('a second tab with the same competition (STO-09, 2026-12-29)', () => {
  it('does not open, and cannot write', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    expect(first.phase()).toBe('open');
    expect(second.tab.getState()).toEqual({ phase: 'elsewhere', asking: null, refused: false });

    await first.write('from the first');
    await expect(second.write('from the second')).rejects.toThrow('continues in another tab');
    expect(await stored()).toBe('from the first');
  });

  it('is fine for another competition, and for the other app', async () => {
    await openTab('A');
    expect((await openTab('B', 'map')).phase()).toBe('open');
    expect((await openTab('C', 'editor', 'comp-2')).phase()).toBe('open');
  });

  it('opens by itself once the first tab is closed or crashes', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    first.page.close();
    await phaseOf(second, 'open');
    await second.write('second');
    expect(await stored()).toBe('second');
  });
});

describe('taking the competition over', () => {
  it('lets the first tab save, then stops its writes for good', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    const saved: string[] = [];
    first.tab.onHandOver(async () => {
      await first.write('last change of the first');
      saved.push(second.phase());
      return true;
    });

    await second.tab.takeOver();
    expect(second.phase()).toBe('open');
    expect(first.tab.getState()).toEqual({ phase: 'moved', reason: 'take-over', saved: true });
    // Saved before the second one could open and read it.
    expect(saved).toEqual(['elsewhere']);
    expect(await stored()).toBe('last change of the first');

    await second.write('second');
    await expect(first.write('late save of the first')).rejects.toThrow('continues in another tab');
    expect(await stored()).toBe('second');
  });

  it('waits for a write that is already running', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    const file = await root.getDirectoryHandle('competitions').then((c) => c.getDirectoryHandle(ID)).then((c) => c.getFileHandle('session.json'));
    const createWritable = file.createWritable.bind(file);
    let finish = () => {};
    const gate = new Promise<void>((done) => { finish = done; });
    vi.spyOn(file, 'createWritable').mockImplementationOnce(async () => { await gate; return createWritable(); });

    const running = first.write('long one');
    const taking = second.tab.takeOver();
    await phaseOf(first, 'handing-over');
    await new Promise((done) => setTimeout(done, 30));
    expect(second.phase()).toBe('elsewhere');
    finish();
    await running;
    await taking;
    expect(await stored()).toBe('long one');
    expect(second.phase()).toBe('open');
  });

  it('is refused while the first tab has work it cannot save', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    const save = vi.fn(async () => false);
    first.tab.onHandOver(save);
    await second.tab.takeOver();
    expect(second.tab.getState()).toEqual({ phase: 'elsewhere', asking: null, refused: true });
    expect(first.phase()).toBe('open');
    await first.write('still mine');

    // Once it can be saved, the same button works.
    save.mockResolvedValue(true);
    await second.tab.takeOver();
    expect(second.phase()).toBe('open');
  });

  it('keeps the competition when the asking tab is gone before the save ends', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    // Noted here: the phase may be over before anybody looks at it from outside.
    const during: string[] = [];
    first.tab.onHandOver(async () => { during.push(first.phase()); second.page.close(); return true; });
    void second.tab.takeOver();
    await vi.waitFor(() => expect(during).toEqual(['handing-over']));
    await phaseOf(first, 'open');
    await first.write('goes on');
    expect(await stored()).toBe('goes on');
  });

  it('can be taken back with one click in the first tab', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    await second.tab.takeOver();
    first.tab.reopenHere();
    expect(first.reload).toHaveBeenCalledOnce();
    // The reloaded page of the first tab.
    first.page.close();
    const again = await openTab('A2');
    expect(again.phase()).toBe('open');
    expect(second.phase()).toBe('moved');
  });
});

describe('a tab that does not answer', () => {
  it('is overruled only on request, and cannot write when it wakes up', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    first.page.freeze();
    void second.tab.takeOver();
    await vi.waitFor(() => expect(second.tab.getState()).toMatchObject({ asking: 'silent' }));
    expect(second.phase()).toBe('elsewhere');

    await second.tab.takeOverByForce();
    expect(second.phase()).toBe('open');
    await second.write('second');
    // Longer than a confirmation of the lock is trusted.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000);
    // Still deaf: nobody has told it yet that its lock is gone.
    await expect(first.write('stale')).rejects.toThrow('continues in another tab');
    expect(await stored()).toBe('second');
    expect(first.tab.getState()).toEqual({ phase: 'moved', reason: 'take-over', saved: false });
  });

  it('learns about it when it wakes up', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    first.page.freeze();
    void second.tab.takeOver();
    await vi.waitFor(() => expect(second.tab.getState()).toMatchObject({ asking: 'silent' }));
    await second.tab.takeOverByForce();
    first.page.thaw();
    await phaseOf(first, 'moved');
  });
});

// Review of 2026-12-29: such a tab kept the lock of the save it hung in, so the tab
// that took over showed "Saving…" for ever and nothing it did was stored.
describe('a tab that hangs in the middle of a save (2026-12-29)', () => {
  const hangHolding = (page: FakePage, name: string) =>
    void page.locks.request(name, () => new Promise(() => {})).catch(() => {});
  const free = (name: string) => !browser.held.some((h) => h.name === name);

  it.each([`airq-session-${ID}`, 'airq-competitions-index'])('does not keep %s from the tab that takes over', async (name) => {
    const first = await openTab('A');
    const second = await openTab('B');
    hangHolding(first.page, name);
    first.page.freeze();
    void second.tab.takeOver();
    await vi.waitFor(() => expect(second.tab.getState()).toMatchObject({ asking: 'silent' }));
    // Two clicks: the second one must not take the competition from the first.
    await Promise.all([second.tab.takeOverByForce(), second.tab.takeOverByForce()]);
    await new Promise((done) => setTimeout(done, 20));
    expect(second.phase()).toBe('open');
    expect(free(name)).toBe(true);
  });

  it('nor from the deletion on the start page', async () => {
    const editor = await openTab('A');
    hangHolding(editor.page, `airq-session-${ID}`);
    editor.page.freeze();
    await closeCompetitionTabs(ID, browser.open('S').environment());
    expect(free(`airq-session-${ID}`)).toBe(true);
  });

  it('but the locks of other pages stay theirs', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    // A rename on the start page, which is about to end.
    hangHolding(browser.open('S'), `airq-session-${ID}`);
    first.page.freeze();
    void second.tab.takeOver();
    await vi.waitFor(() => expect(second.tab.getState()).toMatchObject({ asking: 'silent' }));
    await second.tab.takeOverByForce();
    expect(second.phase()).toBe('open');
    expect(free(`airq-session-${ID}`)).toBe(false);
  });

  it('a deletion that is still running keeps its lock', async () => {
    const start = browser.open('S');
    await closeCompetitionTabs(ID, start.environment());
    hangHolding(start, `airq-session-${ID}`);
    const tab = await openTab('A');
    void tab.tab.takeOver();
    await vi.waitFor(() => expect(tab.tab.getState()).toMatchObject({ asking: 'silent' }));
    await tab.tab.takeOverByForce();
    expect(free(`airq-session-${ID}`)).toBe(false);
  });
});

describe('a reload while another tab waits in sight (2026-12-29)', () => {
  it('gives the competition back to the tab that reloads', async () => {
    const first = await openTab('A');
    const waiting = await openTab('B');
    for (let i = 0; i < 3; i += 1) {
      (i === 0 ? first.page : browser.pages.at(-1)!).close();
      // Longer than the waiting tab looks for a free lock, shorter than it waits then.
      await new Promise((done) => setTimeout(done, 40));
      expect((await openTab(`A${i}`)).phase()).toBe('open');
    }
    expect(waiting.phase()).toBe('elsewhere');
  });
});

describe('the page the browser keeps for the Back button', () => {
  const leave = () => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
  const comeBack = () => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));

  it('loads again when another tab has had the competition meanwhile', async () => {
    const first = await openTab('A');
    first.page.freeze();
    const second = await openTab('B');
    void second.tab.takeOver();
    await vi.waitFor(() => expect(second.tab.getState()).toMatchObject({ asking: 'silent' }));
    await second.tab.takeOverByForce();
    comeBack();
    await vi.waitFor(() => expect(first.reload).toHaveBeenCalled());
    expect(second.reload).not.toHaveBeenCalled();
  });

  it('does not lock out the next page of the same tab', async () => {
    const first = await openTab('A');
    leave();
    first.page.freeze();
    expect((await openTab('A again')).phase()).toBe('open');
  });

  it('nor after the other tool was open in between (2026-12-29)', async () => {
    const editor = await openTab('A');
    leave();
    editor.page.freeze();
    const map = await openTab('M', 'map');
    leave();
    map.page.freeze();
    expect((await openTab('A again')).phase()).toBe('open');
    expect((await openTab('M again', 'map')).phase()).toBe('open');
  });

  it('a duplicated tab takes nothing from a page that came back (2026-12-29)', async () => {
    const editor = await openTab('A');
    leave();
    const copied = { ...window.sessionStorage };
    comeBack();
    Object.entries(copied).forEach(([key, value]) => window.sessionStorage.setItem(key, value));
    expect((await openTab('copy')).phase()).toBe('elsewhere');
    expect(editor.phase()).toBe('open');

    // Left once more, it is again only a page in the cache.
    leave();
    editor.page.freeze();
    expect((await openTab('A again')).phase()).toBe('open');
  });

  it('but the next page takes nothing from a tab that opened it since', async () => {
    const first = await openTab('A');
    leave();
    const key = `airq-tab-left-airq-tab-editor-${ID}`;
    const mark = window.sessionStorage.getItem(key)!;
    expect(mark).toBe('A');
    first.page.close();
    window.sessionStorage.clear();
    const other = await openTab('B');
    window.sessionStorage.setItem(key, mark);
    expect((await openTab('A again')).phase()).toBe('elsewhere');
    expect(other.phase()).toBe('open');
  });
});

describe('a competition the app creates or chooses after it started', () => {
  it('is locked by the first write into it', async () => {
    const first = await openTab('A', 'editor', 'new');
    await first.write('first competition');
    expect(await appsWithOpenCompetition(ID, first.page.environment())).toEqual(['editor']);
    expect((await openTab('B')).phase()).toBe('elsewhere');
  });

  it('is not written while another tab has it', async () => {
    await openTab('A');
    const other = await openTab('B', 'editor', 'new');
    await expect(other.write('mine')).rejects.toThrow('open in another tab');
    expect(await stored()).toBe('start');
  });
});

describe('deleting on the start page while it is open elsewhere', () => {
  it('closes both apps first and keeps new tabs out until it is done', async () => {
    const editor = await openTab('A');
    const map = await openTab('M', 'map');
    const save = vi.fn(async () => true);
    editor.tab.onHandOver(save);
    const start = browser.open('S').environment();
    expect(await appsWithOpenCompetition(ID, start)).toEqual(['map', 'editor']);

    const release = await closeCompetitionTabs(ID, start);
    expect(editor.tab.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: true });
    expect(map.tab.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: true });
    // Since 2026-12-30: the user may still cancel while the other tool is finishing.
    expect(save).toHaveBeenCalled();
    await expect(editor.write('too late')).rejects.toThrow();
    const late = await openTab('B');
    expect(late.phase()).toBe('elsewhere');
    release();
    await phaseOf(late, 'open');
  });

  it('does not wait for a frozen tab, which then says why it was closed', async () => {
    const editor = await openTab('A');
    editor.page.freeze();
    const release = await closeCompetitionTabs(ID, browser.open('S').environment());
    release();
    editor.page.thaw();
    await vi.waitFor(() => expect(editor.tab.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: false }));
  });

  it('a stopped write leaves no empty file in the emptied folder', async () => {
    const editor = await openTab('A');
    await closeCompetitionTabs(ID, browser.open('S').environment());
    await root.getDirectoryHandle('competitions').then((c) => c.getDirectoryHandle(ID)).then((c) => c.children.clear());
    await expect(editor.write('ghost')).rejects.toThrow();
    expect(await root.text(FILE)).toBeNull();
  });
});

/**
 * 2026-12-30: while one tab was writing the competition into a file, another one took it
 * over. The writing stopped without a word and the first tab said that all was saved,
 * although the file still had yesterday's content.
 */
describe('a competition that is just being written into a file (2026-12-30)', () => {
  /** A file whose writing ends when the test says so. */
  const file = () => {
    let end!: (isWhole: boolean) => void;
    return { written: new Promise<boolean>((done) => { end = done; }), end: (isWhole: boolean) => end(isWhole) };
  };
  const pause = () => new Promise((done) => setTimeout(done, 40));

  it('is handed over only when the file is whole', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    const backup = file();
    first.tab.waitForFile(backup.written);
    const taking = second.tab.takeOver();
    await phaseOf(first, 'handing-over');
    await pause();
    expect(second.phase()).toBe('elsewhere');
    backup.end(true);
    await taking;
    expect(second.phase()).toBe('open');
    expect(first.tab.getState()).toEqual({ phase: 'moved', reason: 'take-over', saved: true });
  });

  it.each<[string, () => boolean]>([
    ['could not be written', () => false],
    ['ended with an error', () => { throw new Error('disk'); }],
  ])('says so when it %s meanwhile', async (_what, result) => {
    const first = await openTab('A');
    const second = await openTab('B');
    const backup = file();
    first.tab.waitForFile(backup.written.then(result));
    const taking = second.tab.takeOver();
    await phaseOf(first, 'handing-over');
    backup.end(true);
    await taking;
    expect(first.tab.getState()).toEqual({ phase: 'moved', reason: 'take-over', saved: true, fileLost: true });
  });

  it('says so when the other tab did not want to wait', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    first.tab.waitForFile(file().written);
    void second.tab.takeOver();
    await vi.waitFor(() => expect(second.tab.getState()).toMatchObject({ asking: 'slow' }), { timeout: 5000 });
    await second.tab.takeOverByForce();
    await vi.waitFor(() => expect(first.tab.getState()).toEqual({ phase: 'moved', reason: 'take-over', saved: false, fileLost: true }));
  });

  it('is deleted on the start page only after the file is whole', async () => {
    const editor = await openTab('A');
    const backup = file();
    editor.tab.waitForFile(backup.written);
    const closing = closeCompetitionTabs(ID, browser.open('S').environment());
    await phaseOf(editor, 'handing-over');
    backup.end(true);
    (await closing)();
    expect(editor.tab.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: true });
  });

  it('a file that failed before, which its dialog has said, is not brought up again', async () => {
    const first = await openTab('A');
    const second = await openTab('B');
    first.tab.waitForFile(Promise.resolve(false));
    await pause();
    await second.tab.takeOver();
    expect(first.tab.getState()).toEqual({ phase: 'moved', reason: 'take-over', saved: true });
  });
});

/**
 * 2026-12-30: after 20 s a confirmed deletion cut off a tab that was writing the
 * competition into a file on a slow disk. The file was not finished and the competition
 * was gone, so neither the backup nor the original was left.
 */
describe('a deletion while another tab is still saving (2026-12-30)', () => {
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

  /** Delete as the start page does; `reports` is what it can show, `outcome` how it ended. */
  function startDeleting(timing = {}) {
    const [force, cancel] = [new AbortController(), new AbortController()];
    const reports: Array<Parameters<DeletionWait['report']>[0]> = [];
    const wait: DeletionWait = {
      force: force.signal, cancel: cancel.signal,
      report: (progress) => { if (reports.at(-1) !== progress) reports.push(progress); },
    };
    const page = browser.open('S');
    let outcome = 'waiting';
    const environment = page.environment();
    const ended = closeCompetitionTabs(ID, { ...environment, timing: { ...environment.timing, ...timing } }, wait).then(
      (release) => { outcome = 'closed'; return release; },
      (err: unknown) => { outcome = err instanceof DeletionCancelledError ? 'cancelled' : `failed: ${String(err)}`; },
    );
    return { force, cancel, reports, ended, page, outcome: () => outcome };
  }
  /** A tab that is writing into a file until `end` is called. */
  async function openWriting(name = 'A') {
    const tab = await openTab(name);
    let end!: (isWhole: boolean) => void;
    tab.tab.waitForFile(new Promise<boolean>((done) => { end = done; }));
    return { ...tab, end };
  }

  it('waits for as long as it takes, says so, and goes on by itself', async () => {
    const editor = await openWriting();
    const deletion = startDeleting();
    await pause(LONG);
    expect(deletion.outcome()).toBe('waiting');
    expect(deletion.reports).toEqual(['saving', 'slow']);
    expect(editor.phase()).toBe('handing-over');
    editor.end(true);
    await deletion.ended;
    expect(deletion.outcome()).toBe('closed');
    expect(deletion.reports.at(-1)).toBeNull();
    expect(editor.tab.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: true });
  });

  it('cancelled, it leaves every tab with its work, and the writing one goes on', async () => {
    const editor = await openWriting();
    const map = await openTab('M', 'map');
    // The map cannot save: until the deletion is certain, its work is only in the tab.
    map.tab.onHandOver(async () => false);
    const deletion = startDeleting();
    await pause(LONG);
    // Ready long ago, and still there: it used to be closed for good by now.
    expect(map.tab.getState()).toEqual({ phase: 'handing-over', deleting: true });
    deletion.cancel.abort();
    await deletion.ended;
    expect(deletion.outcome()).toBe('cancelled');
    await phaseOf(map, 'open');
    await map.write('work of the map');
    expect(await stored()).toBe('work of the map');
    // Before the file is finished: the user has to be able to stop the writing there.
    await phaseOf(editor, 'open');
    expect(browser.held.map((h) => `${h.page.clientId}:${h.name}`)).toEqual([`A:airq-tab-editor-${ID}`, `M:airq-tab-map-${ID}`]);
    await editor.write('still mine');
    expect(await stored()).toBe('still mine');
    editor.end(false);
    await pause(0);
    expect(editor.phase()).toBe('open');
  });

  it('cuts the writing off when the user wants it, and that tab says so', async () => {
    const editor = await openWriting();
    const deletion = startDeleting();
    await vi.waitFor(() => expect(deletion.reports).toContain('slow'));
    deletion.force.abort();
    await deletion.ended;
    expect(deletion.outcome()).toBe('closed');
    await vi.waitFor(() => expect(editor.tab.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: false, fileLost: true }));
  });

  it('does not take a tab for dead that has answered and then hangs', async () => {
    const editor = await openWriting();
    const deletion = startDeleting();
    await vi.waitFor(() => expect(deletion.reports).toEqual(['saving']));
    editor.page.freeze();
    await pause(LONG);
    expect(deletion.outcome()).toBe('waiting');
    expect(deletion.reports).toEqual(['saving', 'slow']);
    editor.page.close();
    await deletion.ended;
    expect(deletion.outcome()).toBe('closed');
  });

  it('is given up when there is nobody to ask', async () => {
    const editor = await openWriting();
    await expect(closeCompetitionTabs(ID, browser.open('S').environment())).rejects.toBeInstanceOf(DeletionCancelledError);
    await phaseOf(editor, 'open');
  });

  it('does not bother the user about a tab that needs only a moment', async () => {
    await openTab('A');
    // A moment that is long enough also for a machine under load.
    const deletion = startDeleting({ repeat: 1000 });
    await deletion.ended;
    expect(deletion.reports).toEqual([null]);
  });

  it('once cancelled, does not make the tab drop its work for the next one who asks', async () => {
    const editor = await openWriting();
    editor.tab.onHandOver(async () => false);
    const deletion = startDeleting();
    await phaseOf(editor, 'handing-over');
    const second = await openTab('B');
    deletion.cancel.abort();
    await deletion.ended;
    const taking = second.tab.takeOver();
    await vi.waitFor(() => expect(second.tab.getState()).toMatchObject({ asking: 'saving' }));
    editor.end(true);
    await taking;
    expect(second.tab.getState()).toEqual({ phase: 'elsewhere', asking: null, refused: true });
    await phaseOf(editor, 'open');
  });

  it('is not stopped by work that cannot be saved', async () => {
    const editor = await openTab('A');
    editor.tab.onHandOver(async () => false);
    const deletion = startDeleting();
    await deletion.ended;
    expect(deletion.outcome()).toBe('closed');
    expect(editor.tab.getState()).toMatchObject({ phase: 'moved', reason: 'delete' });
  });
});

/**
 * 2026-12-30, second review: while the deletion waited for the editor, it held the lock of
 * the map and did not notice when it lost it. The competition was then deleted under a map
 * that was open and had never been asked to save.
 */
describe('a deletion while tabs come and go (2026-12-30)', () => {
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const holders = () => browser.held.map((h) => `${h.page.clientId}:${h.name.replace(`-${ID}`, '')}`).sort();

  /** Delete in a start page called `name`; `outcome` says how it ended. */
  function deleteIn(name: string) {
    const [force, cancel] = [new AbortController(), new AbortController()];
    const reports: unknown[] = [];
    let outcome = 'waiting';
    const page = browser.open(name);
    const ended = closeCompetitionTabs(ID, page.environment(), {
      force: force.signal, cancel: cancel.signal, report: (progress) => { reports.push(progress); },
    }).then(
      (release) => { outcome = 'closed'; return release; },
      (err: unknown) => { outcome = err instanceof DeletionCancelledError ? 'cancelled' : String(err); return () => {}; },
    );
    return { force, cancel, reports, ended, page, outcome: () => outcome };
  }
  /** An editor in the middle of writing a file. */
  async function busyEditor() {
    const editor = await openTab('E');
    let end!: () => void;
    editor.tab.waitForFile(new Promise<boolean>((done) => { end = () => done(true); }));
    return { ...editor, end };
  }

  it('asks a tool that was opened during the wait, and waits for it too', async () => {
    const editor = await busyEditor();
    const deletion = deleteIn('S');
    await phaseOf(editor, 'handing-over');
    const map = await openTab('M', 'map');
    expect(map.phase()).toBe('open');
    let endMap!: () => void;
    map.tab.onHandOver(() => new Promise((done) => { endMap = () => done(true); }));
    await phaseOf(map, 'handing-over');
    editor.end();
    await pause(100);
    expect(deletion.outcome()).toBe('waiting');
    endMap();
    await deletion.ended;
    expect(deletion.outcome()).toBe('closed');
    for (const tab of [editor, map]) expect(tab.tab.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: true });
    await expect(map.write('ghost')).rejects.toThrow();
  });

  it('asks the tab that took a tool over by force meanwhile, and the old one is told the truth', async () => {
    const editor = await busyEditor();
    const map = await openTab('M', 'map');
    const deletion = deleteIn('S');
    await phaseOf(map, 'handing-over');
    const second = await openTab('M2', 'map');
    const saved = vi.fn(async () => true);
    second.tab.onHandOver(saved);
    void second.tab.takeOver();
    await vi.waitFor(() => expect(second.tab.getState()).toMatchObject({ asking: 'slow' }), { timeout: 2000 });
    await second.tab.takeOverByForce();
    // Not deleted, and perhaps never will be.
    await vi.waitFor(() => expect(map.tab.getState()).toEqual({ phase: 'moved', reason: 'take-over', saved: true }));
    await phaseOf(second, 'handing-over');
    editor.end();
    await deletion.ended;
    expect(deletion.outcome()).toBe('closed');
    expect(saved).toHaveBeenCalled();
    expect(second.tab.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: true });
  });

  it('begins again when a tab took the lock in the very last moment', async () => {
    const editor = await openTab('E');
    const page = browser.open('S');
    const environment = page.environment();
    const saved = vi.fn(async () => true);
    // Between taking the locks and the last look at them.
    const request = environment.locks!.request.bind(environment.locks) as (...args: unknown[]) => Promise<unknown>;
    let stolen = 0;
    vi.spyOn(environment.locks!, 'request').mockImplementation(((...args: unknown[]) => {
      const result = request(...args);
      if ((args[1] as LockOptions).steal && (stolen += 1) === 2) {
        const late = browser.open('E2');
        const tab = createCompetitionTab(late.environment, vi.fn(), vi.fn());
        tab.onHandOver(saved);
        void late.locks.request(`airq-tab-editor-${ID}`, { steal: true }, async () => {}).then(() => tab.start('editor', ID));
      }
      return result;
    }) as LockManager['request']);
    const release = await closeCompetitionTabs(ID, environment);
    expect(saved).toHaveBeenCalled();
    expect(editor.phase()).toBe('moved');
    expect(holders()).toEqual(['S:airq-delete', 'S:airq-tab-editor', 'S:airq-tab-map']);
    release();
  });

  it('of two start pages the second waits for the first, and a cancel there changes nothing', async () => {
    const editor = await busyEditor();
    const first = deleteIn('S1');
    await phaseOf(editor, 'handing-over');
    const second = deleteIn('S2');
    await pause(100);
    expect(second.reports).toContain('saving');
    second.cancel.abort();
    await second.ended;
    expect(second.outcome()).toBe('cancelled');
    const map = await openTab('M', 'map');
    const saved = vi.fn(async () => true);
    map.tab.onHandOver(saved);
    editor.end();
    await first.ended;
    expect(first.outcome()).toBe('closed');
    // Asked before, however late it came.
    expect(saved).toHaveBeenCalled();
    expect(map.phase()).toBe('moved');
  });

  it('of two start pages both get through, one after the other', async () => {
    const editor = await busyEditor();
    const first = deleteIn('S1');
    await phaseOf(editor, 'handing-over');
    const second = deleteIn('S2');
    editor.end();
    const release = await first.ended;
    await pause(LONG);
    expect(second.outcome()).toBe('waiting');
    release();
    (await second.ended)();
    expect(second.outcome()).toBe('closed');
    await vi.waitFor(() => expect(holders()).toEqual([]));
  });

  it('a start page that was overruled by another one deletes nothing', async () => {
    const editor = await busyEditor();
    const first = deleteIn('S1');
    await phaseOf(editor, 'handing-over');
    const second = deleteIn('S2');
    await vi.waitFor(() => expect(second.reports).toContain('slow'));
    second.force.abort();
    await second.ended;
    await first.ended;
    expect([first.outcome(), second.outcome()]).toEqual(['cancelled', 'closed']);
  });

  it('a start page that crashes while it waits gives every tab back', async () => {
    const editor = await busyEditor();
    const map = await openTab('M', 'map');
    const deletion = deleteIn('S');
    await phaseOf(map, 'handing-over');
    deletion.page.close();
    await phaseOf(map, 'open');
    await phaseOf(editor, 'open');
  });

  it('a cancel does not wait for a save that takes long', async () => {
    const editor = await openTab('E');
    let end!: () => void;
    editor.tab.onHandOver(() => new Promise((done) => { end = () => done(true); }));
    const deletion = deleteIn('S');
    await phaseOf(editor, 'handing-over');
    await pause(30);
    deletion.cancel.abort();
    await deletion.ended;
    await phaseOf(editor, 'open');
    end();
    await pause(30);
    expect(editor.phase()).toBe('open');
    await editor.write('goes on');
    expect(await stored()).toBe('goes on');
  });

  it('a tab that waits to take over goes on waiting, and gets the competition after a cancel', async () => {
    const editor = await openTab('E');
    const map = await busyMap();
    const deletion = deleteIn('S');
    await phaseOf(editor, 'handing-over');
    const second = await openTab('E2');
    const taking = second.tab.takeOver();
    await pause(100);
    expect(second.phase()).toBe('elsewhere');
    deletion.cancel.abort();
    await taking;
    expect(second.phase()).toBe('open');
    expect(editor.tab.getState()).toEqual({ phase: 'moved', reason: 'take-over', saved: true });
    await phaseOf(map, 'open');
  });
  /** A map in the middle of writing a file, for ever. */
  async function busyMap() {
    const map = await openTab('M', 'map');
    map.tab.waitForFile(new Promise<boolean>(() => {}));
    return map;
  }
});

describe('a browser without Web Locks', () => {
  it('works as before', async () => {
    const tab = createCompetitionTab(() => ({ ...browser.open('X').environment(), locks: null }), vi.fn(), vi.fn());
    await tab.start('map', ID);
    expect(tab.getState()).toEqual({ phase: 'open' });
    expect(await appsWithOpenCompetition(ID, { ...browser.open('Y').environment(), locks: null })).toEqual([]);
  });

  it('or one that refuses them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const locks = { request: async () => { throw new DOMException('no', 'SecurityError'); } } as unknown as LockManager;
    const guard = vi.fn();
    const tab = createCompetitionTab(() => ({ ...browser.open('X').environment(), locks }), vi.fn(), guard);
    await tab.start('map', ID);
    expect(tab.getState()).toEqual({ phase: 'open' });
    expect(guard).toHaveBeenLastCalledWith(null);
  });
});
