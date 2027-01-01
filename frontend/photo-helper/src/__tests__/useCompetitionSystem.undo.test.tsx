/**
 * Undo of what the user does with the sheets and Candidates, and what it must never do to
 * his photos. Regressions of 2026-12-31: the red X deleted a photo for good, nothing could
 * be taken back, and a mistake with "Apply to all" or "Shuffle" had to be repaired by hand.
 *
 * Real hook and service on `OpfsLikeStorage`, whose files behave like OPFS.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { competitionTab, type DirectoryHandle } from '@airq/shared-storage';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { HISTORY_LIMIT, MERGE_WITHIN_MS } from '../utils/sessionHistory';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { OpfsLikeStorage, installBlobUrls, makeGate, makeImageFile, makeImageFiles, openAllGates } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.setConfig({ testTimeout: 60_000 });

/** Drop everything the service remembers, as a page reload does. */
async function forgetServiceState() {
  const { competitionService } = await import('../services/competitionService');
  resetCompetitionServiceCaches(competitionService);
}

beforeEach(async () => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  await forgetServiceState();
});
afterEach(() => { openAllGates(); vi.useRealTimers(); vi.restoreAllMocks(); });

async function setup() {
  const { useCompetitionSystem } = await import('../hooks/useCompetitionSystem');
  const { result, unmount } = renderHook(() => useCompetitionSystem());
  await waitFor(() => {
    expect(result.current.loading).toBe(false);
    expect(result.current.session).not.toBeNull();
  }, { timeout: 15_000 });
  return { result, unmount };
}
type Hook = Awaited<ReturnType<typeof setup>>['result'];

const photosPath = (result: Hook) => `/competitions/${result.current.currentCompetition!.id}/photos`;
const onDisk = async (result: Hook): Promise<ApiPhotoSession> =>
  (await storage.readJSON<ApiPhotoSession>(
    { path: `/competitions/${result.current.currentCompetition!.id}` } as DirectoryHandle, 'session.json',
  ))!;
const hasFile = (result: Hook, id: string) => storage.hasPhoto(photosPath(result), id);
const onSheet = (result: Hook) => result.current.session!.sets.set1.photos;
const inTray = (result: Hook) => result.current.session!.candidates?.photos ?? [];
const ids = (photos: readonly ApiPhoto[]) => photos.map(p => p.id);

/** One step back or forward, saved. */
async function press(result: Hook, direction: 'undo' | 'redo', stepId?: number): Promise<boolean> {
  let taken = false;
  await act(async () => {
    taken = result.current[direction](stepId);
    await result.current.flushPersistence();
  });
  return taken;
}

/** The editor with photos on the first sheet and in Candidates. */
async function withPhotos(sheet: number, tray = 0) {
  const { result, unmount } = await setup();
  await act(async () => {
    if (sheet > 0) await result.current.addPhotosToSet(makeImageFiles('s', sheet), 'set1');
    if (tray > 0) await result.current.addPhotosToCandidates(makeImageFiles('t', tray));
  });
  return { result, unmount };
}

const mapPhoto = (id: string, url = `blob:map/${id}`): ApiPhoto =>
  ({ id, sessionId: '', filename: `${id}.jpg`, label: '', url, canvasState: makeCanvasState(), flag: 'pick-track' });

describe('removing a photo (2026-12-31)', () => {
  it('the X on a sheet deletes nothing: the photo goes to Candidates with its edits', async () => {
    const { result } = await withPhotos(2);
    const [first, second] = ids(onSheet(result));
    await act(async () => { await result.current.updatePhotoState(first, { brightness: 40 }); });
    await act(async () => { await result.current.takeOffSheets([first]); });
    expect(ids(onSheet(result))).toEqual([second]);
    expect(inTray(result)).toMatchObject([{ id: first, canvasState: { brightness: 40 } }]);
    expect(hasFile(result, first)).toBe(true);
    expect((await onDisk(result)).candidates?.photos.map(p => p.id)).toEqual([first]);
  });

  it('the bin can be undone, with the picture, the edits and the place', async () => {
    const { result } = await withPhotos(0, 3);
    const [, middle] = ids(inTray(result));
    const before = ids(inTray(result));
    await act(async () => { await result.current.updatePhotoState(middle, { contrast: 1.5 }); });
    await act(async () => { await result.current.removeCandidate(middle); });
    expect(ids(inTray(result))).not.toContain(middle);
    expect(result.current.history.undo).toMatchObject({ kind: 'delete', count: 1 });
    expect(hasFile(result, middle)).toBe(true);

    expect(await press(result, 'undo')).toBe(true);
    expect(ids(inTray(result))).toEqual(before);
    const back = inTray(result).find(p => p.id === middle)!;
    expect(back.canvasState.contrast).toBe(1.5);
    await expect(fetch(back.url)).resolves.toBeTruthy();
    expect((await onDisk(result)).candidates!.photos.map(p => p.id)).toEqual(before);

    expect(await press(result, 'redo')).toBe(true);
    expect(ids(inTray(result))).not.toContain(middle);
    expect(hasFile(result, middle)).toBe(true);
  });

  it('a "no photo" cell disappears and does not end up in Candidates', async () => {
    const { result } = await setup();
    await act(async () => { await result.current.updateSessionMode('turningpoint'); });
    await act(async () => { await result.current.addPlaceholderToSet('set1', 0); });
    await act(async () => { await result.current.takeOffSheets([onSheet(result)[0].id]); });
    expect(onSheet(result)).toEqual([]);
    expect(inTray(result)).toEqual([]);
    expect(result.current.session!.unusedPhotoFiles).toBeUndefined();
    await press(result, 'undo');
    expect(onSheet(result)).toMatchObject([{ isPlaceholder: true }]);
  });

  it('a "no photo" cell is not counted as a photo in the list of competitions (2026-12-31)', async () => {
    const { result } = await withPhotos(2);
    await act(async () => { await result.current.updateSessionMode('turningpoint'); });
    await act(async () => { await result.current.addPhotosToSet([makeImageFile('sp.jpg')], 'set1'); });
    await act(async () => { await result.current.addPlaceholderToSet('set1', 1); });
    expect(onSheet(result)).toHaveLength(2);
    expect(result.current.currentCompetition!.photoCount).toBe(1);
    const index = await storage.readJSON<{ competitions: { photoCount: number }[] }>({ path: '/' } as DirectoryHandle, 'competitions-index.json');
    expect(index!.competitions.map(c => c.photoCount)).toEqual([1]);
  });
});

describe('every change of the sheets and Candidates can be undone and made again (2026-12-31)', () => {
  const content = (s: ApiPhotoSession) => ({
    mode: s.mode, layout: s.layoutMode,
    sheets: [s.sets.set1, s.sets.set2].map(({ title, photos }) => ({ title, photos: photos.map(p => ({ id: p.id, canvasState: p.canvasState })) })),
    tray: (s.candidates?.photos ?? []).map(p => ({ id: p.id, flag: p.flag, canvasState: p.canvasState })),
  });

  it.each<[string, (h: Hook['current']) => Promise<unknown>]>([
    ['add', h => h.addPhotosToSet([makeImageFile('new.jpg')], 'set1')],
    ['move', h => h.dropOnSheet('set1', { do: 'insert', photoIds: [h.session!.sets.set1.photos[0].id], at: 3 })],
    ['swap', h => h.swapTwo(h.session!.sets.set1.photos[0].id, h.session!.sets.set1.photos[3].id)],
    ['place', h => h.dropOnSheet('set1', { do: 'swap', photoId: h.session!.candidates!.photos[0].id, withId: h.session!.sets.set1.photos[1].id })],
    ['place', h => h.moveToSheet([h.session!.candidates!.photos[0].id], 'set2')],
    ['toSheet', h => h.moveToSheet([h.session!.sets.set1.photos[1].id, ...h.session!.candidates!.photos.map(p => p.id)], 'set2')],
    ['placeAll', h => h.placeAllCandidates()],
    ['toTurning', h => h.moveToOtherKind([h.session!.sets.set1.photos[0].id, h.session!.candidates!.photos[0].id])],
    ['toTray', h => h.takeOffSheets(h.session!.sets.set1.photos.slice(1, 3).map(p => p.id))],
    ['deleteUnused', h => h.deleteCandidates(h.session!.candidates!.photos.map(p => p.id))],
    ['shuffle', h => h.shufflePhotos('both')],
    ['layout', h => h.updateLayoutMode('portrait')],
    ['mode', h => h.updateSessionMode('turningpoint')],
    ['title', h => h.updateSetTitles({ set1: 'SP - TP4' })],
    ['applyToAll', h => h.applySettingToAll('brightness', 60)],
    ['applyToAll', h => h.applyLabelPositionToAll('top-right')],
    ['edit', h => h.updatePhotoState(h.session!.sets.set1.photos[0].id, { scale: 2 })],
  ])('%s', async (kind, change) => {
    const { result } = await withPhotos(4, 2);
    // A shuffle may come out as the same order.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const before = content(result.current.session!);
    await act(async () => { await change(result.current); });
    const after = content(result.current.session!);
    expect(after).not.toEqual(before);
    expect(result.current.history.undo?.kind).toBe(kind);

    await press(result, 'undo');
    expect(content(result.current.session!)).toEqual(before);
    expect(content(await onDisk(result))).toEqual(before);
    await press(result, 'redo');
    expect(content(result.current.session!)).toEqual(after);
    expect(content(await onDisk(result))).toEqual(after);
    // Every picture is still there to be shown and printed.
    for (const photo of [...onSheet(result), ...result.current.session!.sets.set2.photos, ...inTray(result)]) {
      await expect(fetch(photo.url)).resolves.toBeTruthy();
    }
  });

  it('several steps go back one by one, and a new edit ends what could be made again', async () => {
    const { result } = await withPhotos(3);
    const start = ids(onSheet(result));
    await act(async () => { await result.current.dropOnSheet('set1', { do: 'insert', photoIds: [start[0]], at: 3 }); });
    await act(async () => { await result.current.takeOffSheets([start[1]]); });
    await press(result, 'undo');
    expect(ids(onSheet(result))).toEqual([start[1], start[2], start[0]]);
    await press(result, 'undo');
    expect(ids(onSheet(result))).toEqual(start);
    await act(async () => { await result.current.updateSetTitles({ set1: 'Jiný' }); });
    expect(result.current.history.redo).toBeNull();
    expect(await press(result, 'redo')).toBe(false);
  });

  it('a slider moved step by step is one step; another photo or a pause starts a new one', async () => {
    const { result } = await withPhotos(2);
    const [first, second] = ids(onSheet(result));
    vi.useFakeTimers({ toFake: ['Date'] });
    const edit = (id: string, brightness: number) => act(async () => {
      // The canvas sends whole settings, not just the changed one.
      await result.current.updatePhotoState(id, { ...makeCanvasState(), brightness });
    });
    for (const value of [10, 20, 30]) { await edit(first, value); vi.advanceTimersByTime(MERGE_WITHIN_MS - 100); }
    await edit(second, 5);
    vi.advanceTimersByTime(MERGE_WITHIN_MS + 1);
    await edit(second, 6);
    const brightness = () => onSheet(result).map(p => p.canvasState.brightness);
    expect(brightness()).toEqual([30, 6]);
    await press(result, 'undo');
    expect(brightness()).toEqual([30, 5]);
    await press(result, 'undo');
    expect(brightness()).toEqual([30, 0]);
    await press(result, 'undo');
    expect(brightness()).toEqual([0, 0]);
  });

  it('2026-12-31: "Reset this photo" right after a slider is a step of its own', async () => {
    const { result } = await withPhotos(1);
    const [{ id }] = onSheet(result);
    vi.useFakeTimers({ toFake: ['Date'] });
    // The dialog sends only what changed: one value from a slider, all of them from the reset.
    await act(async () => { await result.current.updatePhotoState(id, { brightness: 30 }); });
    vi.advanceTimersByTime(MERGE_WITHIN_MS - 100);
    await act(async () => { await result.current.updatePhotoState(id, makeCanvasState()); });
    expect(onSheet(result)[0].canvasState.brightness).toBe(0);
    // As one step the undo led to before the slider, which looks the same as after the reset.
    await press(result, 'undo');
    expect(onSheet(result)[0].canvasState.brightness).toBe(30);
  });

  it('an edit that changes nothing is no step and keeps what can be made again', async () => {
    const { result } = await withPhotos(1);
    const [{ id }] = onSheet(result);
    await act(async () => { await result.current.updatePhotoState(id, { brightness: 10 }); });
    await press(result, 'undo');
    await act(async () => { await result.current.updatePhotoState(id, makeCanvasState()); });
    expect(result.current.history.redo?.kind).toBe('edit');
  });

  it('a button in a message takes back only its own step', async () => {
    const { result } = await withPhotos(2, 1);
    await act(async () => { await result.current.removeCandidate(inTray(result)[0].id); });
    const { id } = result.current.history.undo!;
    await act(async () => { await result.current.shufflePhotos('both'); });
    expect(await press(result, 'undo', id)).toBe(false);
    expect(result.current.history.undo?.kind).toBe('shuffle');
  });
});

describe('"Place on sheets" while the kind of sheets is switched (2026-12-31)', () => {
  it('places the photos on the sheets that were on screen at the click', async () => {
    const { result } = await withPhotos(0, 3);
    const waiting = ids(inTray(result));
    // Reading when a large photo was taken takes a while.
    const gate = makeGate();
    const read = globalThis.fetch;
    globalThis.fetch = async (...args) => { await gate.opened; return read(...args); };
    let placing: Promise<unknown> = Promise.resolve();
    act(() => { placing = result.current.placeAllCandidates(); });
    await act(async () => { await result.current.updateSessionMode('turningpoint'); });
    gate.open();
    await act(async () => { await placing; });

    expect(onSheet(result)).toEqual([]);
    expect(ids(result.current.session!.setsTrack!.set1.photos).sort()).toEqual([...waiting].sort());
    // The message can show them: they are on the sheets that are not on screen.
    expect(result.current.history.undo).toMatchObject({ kind: 'placeAll', count: 3, mode: 'track' });
    await press(result, 'undo');
    expect(ids(inTray(result))).toEqual(waiting);
  });
});

describe('moving photos by the buttons (2026-12-31)', () => {
  it('says what fitted, what did not and what is there already', async () => {
    const { result } = await withPhotos(8, 3);
    const tray = ids(inTray(result));
    let outcomes: unknown[] = [];
    await act(async () => {
      outcomes = [
        // Two quick clicks: the second one must see that the last place is taken.
        await result.current.moveToSheet(tray.slice(0, 2), 'set1'),
        await result.current.moveToSheet([tray[1]], 'set1'),
        await result.current.moveToOtherKind([tray[1]]),
      ];
    });
    expect(outcomes).toEqual([
      { moved: 1, left: 1, already: 0 }, { moved: 0, left: 1, already: 0 }, { moved: 1, left: 0, already: 0, leftIds: [] },
    ]);
    expect(onSheet(result)).toHaveLength(9);
    expect(result.current.history.undo).toMatchObject({ kind: 'toTurning', count: 1 });
    // The refused click is no step: one back is the move to the turning points, two the sheet.
    await press(result, 'undo');
    expect(result.current.history.undo).toMatchObject({ kind: 'toSheet', count: 1, left: 1, sheet: 'set1' });
    await press(result, 'undo');
    expect(ids(inTray(result))).toEqual(tray);
  });
});

describe('a tab whose competition was taken over by another one (2026-12-31)', () => {
  it.each(['moved', 'handing-over'] as const)('undo and redo do nothing there: no change, no write, no deleted file (%s)', async (phase) => {
    const { result } = await withPhotos(2, 1);
    const [removed] = ids(inTray(result));
    await act(async () => { await result.current.removeCandidate(removed); });
    await act(async () => { await result.current.updateSetTitles({ set1: 'x' }); });
    await press(result, 'undo');
    const before = { session: result.current.session, stored: await onDisk(result), history: result.current.history };

    vi.spyOn(competitionTab, 'getState').mockReturnValue(
      (phase === 'moved' ? { phase, reason: 'take-over', saved: true } : { phase }) as ReturnType<typeof competitionTab.getState>);
    expect(before.history).toMatchObject({ undo: { kind: 'delete' }, redo: { kind: 'title' } });
    expect(await press(result, 'undo')).toBe(false);
    expect(await press(result, 'redo')).toBe(false);
    // The other tab may have changed the competition meanwhile; an older state written over
    // it, or a deleted file of a photo it uses, would be lost work.
    expect(result.current.session).toBe(before.session);
    expect(await onDisk(result)).toEqual(before.stored);
    expect(result.current.history).toEqual(before.history);
    expect(storage.photoDeletes).toEqual([]);
  });
});

describe('files of removed photos (2026-12-31)', () => {
  /** A reload: another page over the same storage. */
  async function reload(unmount: () => void) {
    unmount();
    await forgetServiceState();
    return setup();
  }

  it('closing the page after a removal loses no other photo, and the next start deletes the file', async () => {
    const { result, unmount } = await withPhotos(1, 1);
    const [kept] = ids(onSheet(result));
    const [removed] = ids(inTray(result));
    await act(async () => { await result.current.removeCandidate(removed); });
    expect((await onDisk(result)).unusedPhotoFiles).toEqual([removed]);
    expect(storage.photoDeletes).toEqual([]);

    const again = await reload(unmount);
    await waitFor(() => expect(storage.photoDeletes).toEqual([removed]));
    expect(again.result.current.history).toEqual({ undo: null, redo: null });
    expect(hasFile(again.result, kept)).toBe(true);
    // The list is corrected with the next edit; opening alone does not count as one.
    await act(async () => { await again.result.current.updateSetTitles({ set1: 'x' }); });
    expect((await onDisk(again.result)).unusedPhotoFiles).toBeUndefined();
  });

  it('a page that ended before the removal was stored still has the photo', async () => {
    const { result, unmount } = await withPhotos(0, 1);
    const [id] = ids(inTray(result));
    storage.beforeWrite = (w) => { if (w.kind === 'json' && w.name === 'session.json') throw new Error('gone'); };
    await act(async () => { await result.current.removeCandidate(id); });
    storage.beforeWrite = null;
    const again = await reload(unmount);
    expect(ids(inTray(again.result))).toEqual([id]);
    await expect(fetch(inTray(again.result)[0].url)).resolves.toBeTruthy();
    expect(storage.photoDeletes).toEqual([]);
  });

  it('an undone removal is not in the list, so the next start keeps the file', async () => {
    const { result, unmount } = await withPhotos(0, 1);
    const [id] = ids(inTray(result));
    await act(async () => { await result.current.removeCandidate(id); });
    await press(result, 'undo');
    expect((await onDisk(result)).unusedPhotoFiles).toBeUndefined();
    const again = await reload(unmount);
    expect(ids(inTray(again.result))).toEqual([id]);
    expect(storage.photoDeletes).toEqual([]);
  });

  it('a photo listed by mistake is never deleted while the session has it', async () => {
    const { result, unmount } = await withPhotos(1);
    const [id] = ids(onSheet(result));
    const dir = { path: `/competitions/${result.current.currentCompetition!.id}` } as DirectoryHandle;
    await storage.writeJSON(dir, 'session.json', { ...await onDisk(result), unusedPhotoFiles: [id] });
    const again = await reload(unmount);
    await act(async () => { await again.result.current.updateSetTitles({ set1: 'x' }); });
    expect(storage.photoDeletes).toEqual([]);
    expect(hasFile(again.result, id)).toBe(true);
  });

  it('a file goes when its removal is too old to be undone', async () => {
    const { result } = await withPhotos(2, 1);
    const [id] = ids(inTray(result));
    await act(async () => { await result.current.removeCandidate(id); });
    for (let i = 1; i < HISTORY_LIMIT; i++) {
      await act(async () => { await result.current.updateSetTitles({ set1: `${i}` }); });
    }
    expect(hasFile(result, id)).toBe(true);
    await act(async () => { await result.current.updateSetTitles({ set1: 'poslední' }); });
    expect(hasFile(result, id)).toBe(false);
    expect(ids(onSheet(result)).every(p => hasFile(result, p))).toBe(true);
  });

  it('photos added and taken back stay stored while they can be made again', async () => {
    const { result } = await withPhotos(2);
    const added = ids(onSheet(result));
    await press(result, 'undo');
    expect(onSheet(result)).toEqual([]);
    expect(added.every(id => hasFile(result, id))).toBe(true);
    await press(result, 'redo');
    expect(ids(onSheet(result))).toEqual(added);
    await press(result, 'undo');
    await act(async () => { await result.current.updateSetTitles({ set1: 'x' }); });
    expect(added.some(id => hasFile(result, id))).toBe(false);
  });

  it('2026-12-31: an older save that ends late does not free a file the stored session still lists', async () => {
    const { result } = await withPhotos(1);
    // Every write of the session waits for the test, so three states are on their way.
    const gates: Array<ReturnType<typeof makeGate>> = [];
    storage.beforeWrite = (w) => {
      if (w.kind !== 'json' || w.name !== 'session.json') return;
      const gate = makeGate();
      gates.push(gate);
      return gate.opened;
    };
    const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    act(() => { void result.current.addPhotosToSet([makeImageFile('late.jpg')], 'set1'); });
    await waitFor(() => expect(gates).toHaveLength(1));
    const added = onSheet(result)[1].id;
    act(() => { result.current.undo(); });
    // A new edit: the added photo cannot be made again, so its file is not needed any more.
    act(() => { void result.current.updateSetTitles({ set1: 'nový název' }); });
    gates[0].open();
    await settle();
    // The page could end now. What it left behind must be whole.
    expect(ids((await onDisk(result)).sets.set1.photos)).toContain(added);
    expect(hasFile(result, added)).toBe(true);

    storage.beforeWrite = null;
    openAllGates();
    await act(async () => { await result.current.flushPersistence(); });
    expect(ids((await onDisk(result)).sets.set1.photos)).not.toContain(added);
    expect(hasFile(result, added)).toBe(false);
  });

  it('with full storage "Try again" gives up undo and saves the new photo', async () => {
    const { result } = await withPhotos(0, 1);
    const [old] = ids(inTray(result));
    // Room for one photo.
    storage.beforeWrite = (w) => { if (w.kind === 'photo' && hasFile(result, old)) throw new Error('full'); };
    await act(async () => { await result.current.removeCandidate(old); });
    await act(async () => { await result.current.addPhotosToSet([makeImageFile('new.jpg')], 'set1'); });
    expect(result.current.saveProblem?.photos).toMatchObject([{ filename: 'new.jpg' }]);
    await act(async () => { await result.current.retrySave(); });
    expect(result.current.saveProblem).toBeNull();
    expect((await onDisk(result)).sets.set1.photos).toHaveLength(1);
  });
});

describe('changes that came from the map (2026-12-31)', () => {
  it('a photo from the map ends the history, so an undo cannot take it away', async () => {
    const { result } = await withPhotos(2, 1);
    const [removed] = ids(inTray(result));
    await act(async () => { await result.current.removeCandidate(removed); });
    await act(async () => { await result.current.importPickToSets(mapPhoto('pm-1'), 'track'); });
    expect(result.current.history).toEqual({ undo: null, redo: null });
    expect(await press(result, 'undo')).toBe(false);
    expect(ids(onSheet(result))).toContain('pm-1');
    // Nothing can bring the removed photo back now.
    expect(hasFile(result, removed)).toBe(false);
  });

  it('new letters from the map stay after an undo', async () => {
    const { result } = await withPhotos(2);
    await act(async () => { await result.current.shufflePhotos('both'); });
    await act(async () => {
      await result.current.applyMapLabels({ labelOf: () => null, nameOf: () => null, inUse: ['A', 'C'], onMarkers: [], notMeasured: [] });
    });
    // Only a note, no photo was touched: the shuffle can still be undone.
    expect(await press(result, 'undo')).toBe(true);
    expect(result.current.session!.mapLabels).toEqual(['A', 'C']);
  });

  it('undoing a removal of a map photo brings it back where it was, also for the next sync', async () => {
    const { result } = await setup();
    await act(async () => { await result.current.importPickToSets(mapPhoto('pm-1'), 'track'); });
    const wish = [{ photoId: 'pm-1', set: 'set1' as const }];
    await act(async () => { await result.current.applyMapPicks(wish, new Set(['pm-1'])); });
    await act(async () => { await result.current.takeOffSheets(['pm-1']); });
    expect(inTray(result)).toMatchObject([{ id: 'pm-1', keptOff: 'track' }]);
    await act(async () => { await result.current.removeCandidate('pm-1'); });
    expect(result.current.session!.removedMapPhotos).toMatchObject([{ id: 'pm-1' }]);
    await press(result, 'undo');
    await press(result, 'undo');
    expect(ids(onSheet(result))).toEqual(['pm-1']);
    expect(onSheet(result)[0]).not.toHaveProperty('keptOff');
    expect(result.current.session!.removedMapPhotos ?? []).toEqual([]);
    // The same wish again is nothing new, and the history goes on.
    await act(async () => { await result.current.applyMapPicks(wish, new Set(['pm-1'])); });
    expect(result.current.history.redo?.kind).toBe('toTray');
  });
});
