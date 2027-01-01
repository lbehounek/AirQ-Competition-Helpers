/**
 * Random work with undo, and what must hold after every step: no photo is lost and none is
 * left without its picture (2026-12-31).
 *
 * WHY: the review found two such losses by random work, both in a combination nobody had
 * thought of: a photo the map let go between a step and its undo, and a file freed by an
 * older save that ended late. Here edits, undo, redo, a map that adds, un-picks and deletes
 * photos, saves that overlap, a full storage and a page that ends in the middle of all that.
 *
 * Seeded, so a failure repeats; the message says the seed and the last steps. More runs:
 *   UNDO_MODEL="1-200x80" pnpm vitest run src/__tests__/undoModel.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { MAP_PICKS_FILENAME, whereEditorHolds } from '@airq/shared-handoff';
import type { DirectoryHandle } from '@airq/shared-storage';
import { FakeBrowser, installLocks } from '../../../shared-storage/__tests__/support/fakeBrowser';
import { useCompetitionSystem } from '../hooks/useCompetitionSystem';
import { competitionService } from '../services/competitionService';
import type { ApiPhotoSession } from '../types/api';
import { onAnySheet } from '../utils/mapWaiting';
import { allPhotosOf } from '../utils/removedPhotoFiles';
import { makeMapSide, type OnMap } from './support/mapSide';
import { OpfsLikeStorage, installBlobUrls, makeGate, makeImageFile, openAllGates } from './support/opfsLikeStorage';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';

let storage: OpfsLikeStorage;
let uninstallLocks = () => {};
vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const [, FROM, TO, STEPS] = (/^(\d+)-(\d+)x(\d+)$/.exec(process.env.UNDO_MODEL ?? '') ?? [0, 0, -1, 45]).map(Number);
/**
 * Without a range: 4 finds the photo lost by undo every time its fix is taken out, 29 the file
 * deleted too early most times (it takes two saves that overlap; its own test is in
 * `useCompetitionSystem.undo`). 102 finds the photo whose file the map deletes when the editor
 * does not show that it could not save (2027-01-01). More seeds: `UNDO_MODEL=101-200x60`.
 */
const SEEDS = FROM > 0 ? Array.from({ length: TO - FROM + 1 }, (_, i) => FROM + i) : [4, 8, 27, 29, 102];

beforeEach(() => { for (const how of ['log', 'warn', 'error'] as const) vi.spyOn(console, how).mockImplementation(() => {}); });
afterEach(() => { openAllGates(); cleanup(); uninstallLocks(); vi.restoreAllMocks(); });

/** Random numbers from 0 to 1 that a seed repeats (mulberry32). */
const randomFrom = (seed: number) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pause = (ms = 0) => new Promise<void>(resolve => { setTimeout(resolve, ms); });
/** Photos with a picture; a "no photo" cell has none. */
const idsIn = (session: ApiPhotoSession) => new Set(allPhotosOf(session).filter(p => !p.isPlaceholder).map(p => p.id));
/** Photos the user sees: on the sheets of both kinds and unplaced. Not those he has removed. */
const seenIn = (session: ApiPhotoSession) => new Set([...onAnySheet(session), ...(session.candidates?.photos ?? []).map(p => p.id)]);
/** Steps whose undo or redo takes a photo away because the user did so. */
const TAKES_AWAY = { undo: ['returnRemoved', 'add'], redo: ['delete', 'deleteUnused'] };

/** One session of work. Returns the first thing that went wrong, or null. */
async function work(seed: number): Promise<string | null> {
  const random = randomFrom(seed);
  const pick = <T,>(from: readonly T[]): T => from[Math.floor(random() * from.length)];
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);

  // Real locks, for the sign about edits that are not stored. Those of a page go with it.
  const browser = new FakeBrowser();
  const openPage = async () => {
    uninstallLocks();
    uninstallLocks = installLocks(browser.open('editor'));
    const page = renderHook(() => useCompetitionSystem());
    await waitFor(() => { openSome(99); expect(page.result.current.loading).toBe(false); expect(page.result.current.session).not.toBeNull(); }, { timeout: 20_000 });
    return page;
  };
  /** Writes held open, and what ends each when the page is gone. */
  const held: Array<{ open: () => void; end: () => void }> = [];
  const openSome = (count: number) => held.splice(0, count).forEach(write => write.open());
  let isFull = false;
  /** Photos the full storage refused. The app says so; they are not lost by an undo. */
  const refused = new Set<string>();
  let page = await openPage();
  const editor = () => page.result.current;
  const live = () => editor().getLiveCompetition()!.session;

  const competitionId = editor().currentCompetition!.id;
  const dir: DirectoryHandle = { path: `/competitions/${competitionId}` };
  const hasFile = (id: string) => storage.hasPhoto(`${dir.path}/photos`, id);
  const stored = async () => (await storage.readJSON<ApiPhotoSession>(dir, 'session.json'))!;
  const map = makeMapSide(storage, competitionId, editor);
  /** Photos the map has let go while they were on a sheet or put aside: it promises they stay here. */
  const promised = new Set<string>();

  storage.beforeWrite = (write) => {
    // The map writes in its own window.
    if (write.kind === 'photo' ? write.photoId.startsWith('pm-') : write.name === MAP_PICKS_FILENAME || write.path.endsWith('/corridors')) return;
    if (isFull && (write.kind === 'photo' || write.name === 'session.json')) {
      if (write.kind === 'photo') refused.add(write.photoId);
      throw new Error('full');
    }
    if (random() < 0.5) {
      const gate = makeGate();
      return new Promise<void>((resolve, reject) => {
        held.push({ open: gate.open, end: () => reject(new Error('the page is gone')) });
        void gate.opened.then(resolve);
      });
    }
  };

  /** A file deleted while the stored session has its photo: a page ending just then loses the picture. */
  let early: string | null = null;
  const deleteFile = storage.deletePhotoFile.bind(storage);
  storage.deletePhotoFile = async (from, id) => {
    if (idsIn(await stored()).has(id)) early ??= `the file of ${id} was deleted while the stored session has the photo`;
    return deleteFile(from, id);
  };

  /** The last look at the map. Held by a held save, it goes on after its own step. */
  let looking: Promise<unknown> = Promise.resolve();
  const look = () => { looking = Promise.all([looking, map.look()]).catch(() => {}); return looking; };
  /**
   * Let the looks at the map and every save end, as when the user waits for "saved" and then
   * goes to the window of the map. Nobody deletes a photo there in the very moment in which
   * the editor is taking it over.
   */
  const settle = () => act(async () => {
    let done = false;
    // At once, so that it overlaps with a look in progress, and again for what that one brought.
    void Promise.all([editor().flushPersistence(), looking])
      .then(() => editor().flushPersistence()).then(() => { done = true; });
    while (!done) { openSome(99); await pause(); }
    await pause();
  });
  /** A photo that is twice on the sheets of one kind, or unplaced and on the sheets on screen. */
  const twice = (): string | undefined => {
    const { sets, setsTrack, setsTurning, candidates } = live();
    const groups = [[sets.set1, sets.set2, candidates], ...[setsTrack, setsTurning].map(kind => [kind?.set1, kind?.set2])];
    for (const group of groups) {
      const ids = group.flatMap(place => place?.photos ?? []).map(p => p.id);
      const again = ids.find((id, i) => ids.indexOf(id) !== i);
      if (again) return again;
    }
  };
  /** What is wrong with the photos on screen and on disk once all is saved, or null. */
  const check = async (): Promise<string | null> => {
    await settle();
    const problem = editor().saveProblem;
    const unsaved = new Set(problem?.photos.map(p => p.id));
    if (!problem?.sessionFailed) {
      const lost = [...idsIn(live())].find(id => !hasFile(id) && !unsaved.has(id));
      if (lost) return `${lost} is here without its file`;
    }
    for (const p of allPhotosOf(live())) {
      if (p.url && !p.isPlaceholder && !await fetch(p.url).catch(() => null)) return `the picture of ${p.id} is dead`;
    }
    const lost = problem ? undefined : [...idsIn(await stored())].find(id => !hasFile(id));
    return lost ? `${lost} is stored without its file` : null;
  };
  /** The page ends, now or once all is saved, and is opened again. */
  const reload = async (): Promise<string | null> => {
    const wrong = random() < 0.5 ? await check() : null;
    if (wrong) return wrong;
    page.unmount();
    browser.pages.at(-1)!.close();
    held.splice(0).forEach(write => write.end());
    const beforeWrite = storage.beforeWrite;
    storage.beforeWrite = () => { throw new Error('the page is gone'); };
    await pause(30); // Whatever the old page still had in hand fails.
    storage.beforeWrite = beforeWrite;
    isFull = false;
    const left = [...idsIn(await stored())].find(id => !hasFile(id) && !refused.has(id));
    if (left) return `the page ended and left ${left} without its file`;
    resetCompetitionServiceCaches(competitionService);
    looking = Promise.resolve(); // Those of the old page are nobody's.
    page = await openPage();
    return null;
  };

  let files = 0;
  let onMap = 0;
  const newFiles = (count: number) => Array.from({ length: count }, () => makeImageFile(`${files++}.jpg`));
  const wish = (): OnMap => ({ flag: pick(['pick-track', 'pick-turning'] as const), ...(random() < 0.5 ? { set: pick(['set1', 'set2'] as const) } : {}) });
  /**
   * The map lets a photo go. Saved first, as far as the storage has room: what the map does
   * then goes by what is stored, or by the sign that something is not.
   */
  const letGo = async (how: (id: string) => Promise<void>) => {
    if (map.photos.size === 0) return;
    await settle();
    const id = pick([...map.photos.keys()]);
    if (['sheet', 'aside'].includes(whereEditorHolds(live(), id) ?? '')) promised.add(id);
    await how(id);
  };
  const removeOnMap = () => letGo(id => map.remove(id));
  const unpick = () => letGo(id => map.put(id, {}));
  const pickAgain = async () => {
    const away = [...map.photos].filter(([, p]) => !p.flag).map(([id]) => id);
    if (away.length === 0) return;
    const id = pick(away);
    promised.delete(id); // A new decision there.
    await map.put(id, wish());
  };

  /** Everything a person can do, by name and by what it is about; the common ones are there several times. */
  const actions = (): Array<Array<[string, () => unknown]>> => {
    const now = editor();
    const setKey = pick(['set1', 'set2'] as const);
    const sheet = live().sets[setKey].photos.map(p => p.id);
    const tray = (live().candidates?.photos ?? []).map(p => p.id);
    const onSheet = (what: (id: string) => unknown) => () => (sheet.length > 0 ? what(pick(sheet)) : undefined);
    /** Some of the photos on the sheets and in the tray, as selected with Ctrl. */
    const some = [...idsIn({ ...live(), setsTrack: undefined, setsTurning: undefined })].filter(() => random() < 0.3);
    const inTray = (what: (id: string) => unknown) => () => (tray.length > 0 ? what(pick(tray)) : undefined);
    const undo = () => now.undo();
    return [[
      ['add to a sheet', () => now.addPhotosToSet(newFiles(3), setKey)],
      ['add', () => now.addPhotosToCandidates(newFiles(2))],
      ['take off', onSheet(id => now.takeOffSheets([id]))], ['take off some', () => now.takeOffSheets(some)],
      ['delete', inTray(id => now.removeCandidate(id))],
      ['delete all', inTray(() => now.deleteCandidates(tray))],
      ['place', inTray(id => now.dropOnSheet(setKey, { do: 'insert', photoIds: [id], at: Math.floor(random() * (sheet.length + 1)) }))],
      ['replace', inTray(id => onSheet(withId => now.dropOnSheet(setKey, { do: 'swap', photoId: id, withId }))())],
      ['swap', () => (some.length > 1 ? now.swapTwo(some[0], some[1]) : undefined)],
      ['move some', () => now.moveToSheet(some, setKey)],
      ['send some to the other kind', () => now.moveToOtherKind(some)],
      ['place all', () => now.placeAllCandidates()], ['place all', () => now.placeAllCandidates()],
      ['switch the kind', () => now.updateSessionMode(live().mode === 'track' ? 'turningpoint' : 'track')],
      ['shuffle', () => now.shufflePhotos('both')],
      ['no photo', () => now.addPlaceholderToSet(setKey, 1)],
      ['edit', onSheet(id => now.updatePhotoState(id, { brightness: Math.floor(random() * 90) }))],
      ['return the removed', () => now.returnRemovedMapPhotos()],
    ], [
      ['undo', undo], ['undo', undo], ['undo', undo], ['undo twice', () => { undo(); undo(); }], ['redo', () => now.redo()],
    ], [
      ['storage full', () => { isFull = true; }], ['room again', () => { isFull = false; }], ['room again', () => { isFull = false; }],
      ['try to save again', () => now.retrySave()],
      ['a save ends', () => openSome(1)], ['a save ends', () => openSome(1)], ['saves end', () => openSome(99)],
    ], [
      ['map adds', () => map.put(`pm-${onMap++}`, wish())], ['map adds', () => map.put(`pm-${onMap++}`, wish())],
      ['map un-picks', unpick], ['map deletes', removeOnMap], ['map picks again', pickAgain],
      ['look at the map', look], ['look at the map', look], ['look at the map', look],
    ]];
  };

  // Photos of the map that found no room, the ones an undo of placing brings back to Candidates.
  for (let i = 0; i < 5; i++) {
    const id = `pm-${onMap++}`;
    await map.put(id, { flag: 'pick-track' });
    act(() => { void editor().addExistingCandidate({
      id, sessionId: '', filename: `${id}.jpg`, label: '', url: URL.createObjectURL(makeImageFile(`${id}.jpg`)), canvasState: makeCanvasState(), flag: 'pick-track',
    }); });
  }
  await settle();

  const done: string[] = [];
  const failed = (what: string) => `seed ${seed}, step ${done.length}: ${what}; after: ${done.slice(-8).join(', ')}`;
  for (let i = 0; i < STEPS; i++) {
    const roll = random();
    if (roll < 0.12) {
      done.push(roll < 0.09 ? 'saved' : 'page opened again');
      const wrong = await (roll < 0.09 ? check() : reload());
      if (wrong) return failed(wrong);
      continue;
    }
    const [name, action] = pick(pick(actions()));
    done.push(name);
    const [here, history] = [seenIn(live()), editor().history];
    await act(async () => {
      const result = action();
      // A held save must not hold up the next step; what the action does itself takes less.
      if (result instanceof Promise) await Promise.race([result.catch(() => {}), pause(name.startsWith('map') || name.startsWith('look') ? 5_000 : 4)]);
    });
    if (early) return failed(early);
    if (twice()) return failed(`${twice()} is there twice`);
    const byUser = name.startsWith('delete') || (['undo', 'undo twice'].includes(name) ? TAKES_AWAY.undo.includes(history.undo?.kind ?? '')
      : name === 'redo' && TAKES_AWAY.redo.includes(history.redo?.kind ?? ''));
    for (const id of promised) {
      if (seenIn(live()).has(id)) continue;
      if (here.has(id) && !byUser && name !== 'undo twice') return failed(`${id} has disappeared`);
      promised.delete(id);
    }
  }

  isFull = false;
  const wrong = await check();
  return wrong && failed(wrong);
}

describe('random work with undo (2026-12-31)', () => {
  it('loses no photo and leaves none without its picture', async () => {
    const wrong: string[] = [];
    for (const seed of SEEDS) {
      const found = await work(seed);
      if (found) wrong.push(found);
      storage.beforeWrite = null;
      openAllGates();
      cleanup();
      await pause(10);
    }
    expect(wrong).toEqual([]);
  }, 60_000 + SEEDS.length * STEPS * 400);
});
