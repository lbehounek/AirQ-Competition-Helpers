/**
 * STO-10, 2026-12-29: the editor read the list of competitions, changed it and wrote
 * the whole file back, while the start page, another tab or the main process of the
 * Windows app did the same. Of two changes made at once one was lost.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeBrowser, installLocks } from '../../../shared-storage/__tests__/support/fakeBrowser';
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs';
import { rememberOpenedHere, withOpenedHere } from '../../../competitions/src/openedHere';
import { competitionToOpen, NEW_COMPETITION } from '../utils/competitionToOpen';
import { makeEmptySession, makeCanvasState } from './support/testHelpers';

const A = 'comp-1790000000000-aaaaaa';
const B = 'comp-1780000000000-bbbbbb';
const C = 'comp-1770000000000-cccccc';
const INDEX = 'competitions-index.json';
const entry = (id: string, name: string) => ({
  id, name, discipline: 'precision' as const, createdAt: '2026-11-01T00:00:00.000Z', lastModified: '2026-12-01T00:00:00.000Z', photoCount: 0, isActive: id === A,
});
const index = (competitions = [entry(A, 'Plzeň'), entry(B, 'Brno')], activeCompetitionId: string | null = A) =>
  ({ competitions, activeCompetitionId, version: 1 });

let opfs: MemoryDirectory;
let browser: FakeBrowser;
let undo: Array<() => void>;

/** A second page of the browser would load its own copy of every module. */
const newPage = async () => {
  vi.resetModules();
  return (await import('../services/competitionService')).competitionService;
};
const stored = async () => JSON.parse((await opfs.text(INDEX))!) as ReturnType<typeof index>;
const onePhoto = () => {
  const session = makeEmptySession('Plzeň');
  session.sets.set1.photos = [{ id: 'pm-1', sessionId: '', url: '', filename: 'a.jpg', label: '', canvasState: makeCanvasState() }];
  return session;
};

beforeEach(async () => {
  sessionStorage.clear();
  opfs = new MemoryDirectory();
  browser = new FakeBrowser();
  undo = [installOpfs(async () => opfs), installLocks(browser.open('page'))];
  await opfs.putText(`competitions/${A}/session.json`, JSON.stringify(makeEmptySession('Plzeň')));
  await opfs.putText(`competitions/${B}/session.json`, JSON.stringify(makeEmptySession('Brno')));
});
afterEach(() => {
  undo.forEach((run) => run());
  Reflect.deleteProperty(window, 'electronAPI');
  vi.restoreAllMocks();
});

describe('on the web', () => {
  it('waits while another page changes the list, and keeps that change', async () => {
    await opfs.putText(INDEX, JSON.stringify(index()));
    const service = await newPage();
    let release!: () => void;
    const others = new Promise<void>((done) => { release = done; });
    void browser.open('start page').locks.request('airq-competitions-index', async () => {
      const read = await stored();
      await others;
      await opfs.putText(INDEX, JSON.stringify({ ...read, competitions: read.competitions.map((c) => ({ ...c, name: `${c.name} 2027` })) }));
    });
    const saving = service.updateCompetition({ ...entry(A, 'Plzeň'), session: onePhoto() });
    await new Promise((r) => setTimeout(r, 20));
    release();
    await saving;
    expect((await stored()).competitions).toMatchObject([{ name: 'Plzeň 2027', photoCount: 1 }, { name: 'Brno 2027' }]);
  });

  it('two pages at once lose neither change', async () => {
    await opfs.putText(INDEX, JSON.stringify(index()));
    const [one, two] = [await newPage(), await newPage()];
    await Promise.all([
      one.updateCompetition({ ...entry(A, 'Plzeň'), session: onePhoto() }),
      two.setActiveCompetition(B),
      two.createCompetition('Nová', makeEmptySession('Nová')),
    ]);
    const { competitions } = await stored();
    expect(competitions.map((c) => c.name)).toEqual(['Plzeň', 'Brno', 'Nová']);
    expect(competitions[0]).toMatchObject({ photoCount: 1, discipline: 'precision' });
    expect(competitions.filter((c) => c.isActive)).toHaveLength(1);
  });

  it('takes the lock of a competition before that of the list, never after it', async () => {
    await opfs.putText(INDEX, JSON.stringify(index()));
    const service = await newPage();
    await service.updateCompetition({ ...entry(A, 'Plzeň'), session: onePhoto() });
    await service.createCompetition('Nová', onePhoto());
    await service.setActiveCompetition(B);
    expect(browser.log.slice(0, 2)).toEqual([`page:airq-session-${A}`, 'page:airq-competitions-index']);
    expect(browser.outOfOrder).toEqual([]);
  });

  it('never overwrites a list it could not read, and still saves the work', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const file = await opfs.putText(INDEX, JSON.stringify(index()));
    const service = await newPage();
    file.readError = new DOMException('locked', 'NotReadableError');
    await expect(service.updateCompetition({ ...entry(A, 'Plzeň'), session: onePhoto() })).resolves.toEqual({ unsavedPhotos: [] });
    await expect(service.createCompetition('Nová', makeEmptySession('Nová'))).rejects.toThrow();
    file.readError = null;
    expect(await stored()).toEqual(index());
    expect(JSON.parse((await opfs.text(`competitions/${A}/session.json`))!).sets.set1.photos).toHaveLength(1);
    // Nothing was forgotten: the count follows with the next chance.
    await service.flushPendingWrites();
    expect((await stored()).competitions[0].photoCount).toBe(1);
  });
});

// 2026-12-31: another tab that hung with the list kept the editor closed as well.
describe('on the web, while another tab holds the list and hangs', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    void browser.open('hung').locks.request('airq-competitions-index', () => new Promise(() => {}));
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('opens a competition, without noting it as the active one', async () => {
    await opfs.putText(INDEX, JSON.stringify(index()));
    const service = await newPage();
    const opened = vi.fn();
    void (async () => {
      expect((await service.getCompetitionsIndex()).competitions).toHaveLength(2);
      await service.setActiveCompetition(B);
      opened();
    })();
    await vi.advanceTimersByTimeAsync(3000);
    expect(opened).toHaveBeenCalled();
    expect(await stored()).toEqual(index());
    // The start page in this tab reads it, or it would show another competition as open.
    expect(withOpenedHere(index()).activeCompetitionId).toBe(B);
  });

  // Taken from the list itself, or a second one would count as opened instead of the first.
  it('notes the one opened last, instead of what the list names', async () => {
    await opfs.putText(INDEX, JSON.stringify(index([entry(A, 'Plzeň'), entry(B, 'Brno'), entry(C, 'Cheb')])));
    const service = await newPage();
    void service.setActiveCompetition(B).then(() => service.setActiveCompetition(C));
    await vi.advanceTimersByTimeAsync(6000);
    expect(withOpenedHere(await stored()).activeCompetitionId).toBe(C);
  });

  it('creates no files of a competition it could not list', async () => {
    await opfs.putText(INDEX, JSON.stringify(index()));
    const service = await newPage();
    const failed = vi.fn();
    void service.createCompetition('Nová', makeEmptySession('Nová')).catch(failed);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ name: 'TimeoutError' }));
    expect([...(await opfs.getDirectoryHandle('competitions')).children.keys()]).toEqual([A, B]);
  });
});

// 2026-12-31: the start page showed B, and the editor opened without an id took A from the list.
describe('with a competition opened in this tab while the list was held', () => {
  beforeEach(async () => {
    await opfs.putText(INDEX, JSON.stringify(index()));
    rememberOpenedHere(index(), B);
  });

  it('opens that one, and locks the tab for the same one', async () => {
    const locked = await competitionToOpen('');
    const list = await (await newPage()).getCompetitionsIndex();
    expect([locked, list.activeCompetitionId]).toEqual([B, B]);
    expect(await competitionToOpen(`?competitionId=${A}`)).toBe(A);
  });

  it('writes it into the list with the next change, whatever that is', async () => {
    await (await newPage()).updateCompetition({ ...entry(A, 'Plzeň'), session: onePhoto() });
    expect(await stored()).toMatchObject({ activeCompetitionId: B, competitions: [{ photoCount: 1 }, { id: B }] });
    expect(sessionStorage).toHaveLength(0);
  });
});

describe('in the Windows app', () => {
  /** The bridge of the main process; the files are the same fake ones. */
  function installBridge() {
    const competitions = {
      list: vi.fn(async () => index()),
      create: vi.fn(async (name: string) => entry('comp-1795000000000-cccccc', name)),
      setActive: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
      reportSaved: vi.fn(async () => true),
    };
    Object.assign(window, { electronAPI: { isElectron: true, competitions } });
    return competitions;
  }
  /** The service, with the browser's storage in the place of the disk. */
  async function serviceOnDisk() {
    const service = await newPage();
    await service.initialize();
    return service;
  }

  it('leaves the file to the main process and only reports the number of photos', async () => {
    const service = await serviceOnDisk();
    const bridge = installBridge();
    await service.updateCompetition({ ...entry(A, 'an old name'), session: onePhoto() });
    await service.setActiveCompetition(B);
    expect(bridge.reportSaved.mock.calls).toEqual([[A, 1]]);
    expect(bridge.setActive.mock.calls).toEqual([[B]]);
    expect(await opfs.text(INDEX)).toBeNull();
  });

  it('takes back a competition whose files could not be stored', async () => {
    const service = await serviceOnDisk();
    const bridge = installBridge();
    const write = opfs.children.get('competitions') as MemoryDirectory;
    write.getDirectoryHandle = async () => { throw new DOMException('full', 'QuotaExceededError'); };
    await expect(service.createCompetition('Nová', makeEmptySession('Nová'))).rejects.toThrow('full');
    expect(bridge.delete.mock.calls).toEqual([['comp-1795000000000-cccccc']]);
  });
});

describe('the competition whose tab is locked before the editor starts', () => {
  it.each([
    ['the one in the address', `?competitionId=${B}`, index(), B],
    ['the active one', '', index(), A],
    ['the first one when none is active', '', index(undefined, null), A],
    ['none on empty storage', '', index([], null), NEW_COMPETITION],
  ])('is %s', async (_name, search, list, expected) => {
    await opfs.putText(INDEX, JSON.stringify(list));
    expect(await competitionToOpen(search)).toBe(expected);
  });

  it('is none when the list cannot be read; the editor then reports it', async () => {
    const file = await opfs.putText(INDEX, '{}');
    file.readError = new DOMException('locked', 'NotReadableError');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await competitionToOpen('')).toBe(NEW_COMPETITION);
  });
});
