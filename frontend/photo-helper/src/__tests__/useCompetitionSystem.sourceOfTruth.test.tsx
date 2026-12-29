/**
 * Regressions of 2026-12-23: edits and photos lost because the hook had no
 * single synchronous source of truth for the session.
 *
 *  - LPH-N01  switching mode while photos save removed them from the session
 *  - STO-N07  switching mode right after an edit brought the old value back
 *  - LPH-01   an edit made while a slower save finished erased the previous one
 *  - STO-04   a photo batch vanished when a third edit followed two saves
 *  - LPH-03   two quick drops overfilled a set
 *  - review   a map pick arriving while the switch loads pictures had none
 *
 * The real hook and the real service run against a storage double whose writes
 * can be held open. Every one of these was lost only while a write was running.
 */
import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { DirectoryHandle } from '@airq/shared-storage';
import type { AddPhotosResult, ApiPhotoSession } from '../types/api';
import { importResult, resetCompetitionServiceCaches } from './support/testHelpers';
import {
  OpfsLikeStorage,
  installBlobUrls,
  makeGate,
  makeImageFile,
  makeImageFiles,
  openAllGates,
  type PendingWrite,
} from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
vi.mock('../contexts/I18nContext', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

beforeEach(async () => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  const { competitionService } = await import('../services/competitionService');
  resetCompetitionServiceCaches(competitionService);
});
afterEach(() => { openAllGates(); vi.restoreAllMocks(); });

async function setup() {
  const { useCompetitionSystem } = await import('../hooks/useCompetitionSystem');
  const { result } = renderHook(() => useCompetitionSystem());
  await waitFor(() => {
    expect(result.current.loading).toBe(false);
    expect(result.current.session).not.toBeNull();
  }, { timeout: 5000 });
  return result;
}
type Hook = Awaited<ReturnType<typeof setup>>;

/** The session.json currently on disk for the open competition. */
const onDisk = async (result: Hook): Promise<ApiPhotoSession> =>
  (await storage.readJSON<ApiPhotoSession>(
    { path: `/competitions/${result.current.currentCompetition!.id}` } as DirectoryHandle,
    'session.json',
  ))!;

/** True for a session.json write whose first active sheet has this title. */
const writesTitle = (w: PendingWrite, title: string): boolean =>
  w.kind === 'json' && w.name === 'session.json'
  && (w.data as ApiPhotoSession).sets.set1.title === title;

/** Let every already-runnable promise and timer callback finish. */
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

describe('mode switch while a save is running (2026-12-23)', () => {
  it('LPH-N01: keeps photos that are still being saved', async () => {
    const result = await setup();
    const gate = makeGate();
    storage.beforeWrite = (w) => (w.kind === 'photo' ? gate.opened : undefined);

    const work: Promise<unknown>[] = [];
    await act(async () => { work.push(result.current.addPhotosToSet(makeImageFiles('p', 2), 'set1')); });
    // On the sheet, but not on disk yet.
    await waitFor(() => { expect(result.current.session!.sets.set1.photos).toHaveLength(2); });
    await act(async () => { work.push(result.current.updateSessionMode('turningpoint')); });
    gate.open();
    await act(async () => { await Promise.all(work); });

    expect(result.current.session!.mode).toBe('turningpoint');
    expect((await onDisk(result)).setsTrack!.set1.photos).toHaveLength(2);

    await act(async () => { await result.current.updateSessionMode('track'); });
    const back = result.current.session!.sets.set1.photos;
    expect(back.map(p => p.filename)).toEqual(['p0.jpg', 'p1.jpg']);
    // ...and they are viewable, not just listed.
    for (const p of back) await expect(fetch(p.url)).resolves.toBeTruthy();
  });

  it('LPH-12: files still being checked never land on the sheet of the other mode (2026-12-29)', async () => {
    const result = await setup();
    let added: unknown;
    await act(async () => {
      [added] = await Promise.all([
        result.current.addPhotosToSet(makeImageFiles('p', 2), 'set1'),
        result.current.updateSessionMode('turningpoint'),
      ]);
    });
    expect(result.current.session!.mode).toBe('turningpoint');
    expect(result.current.session!.sets.set1.photos).toEqual([]);
    expect(result.current.session!.candidates!.photos.map(p => p.filename)).toEqual(['p0.jpg', 'p1.jpg']);
    expect(added).toEqual(importResult({ inTray: 2 }));
  });

  it('STO-N07: keeps a title typed just before the switch', async () => {
    const result = await setup();
    await act(async () => {
      await Promise.all([
        result.current.updateSetTitle('set1', 'MY TITLE'),
        result.current.updateSessionMode('turningpoint'),
      ]);
    });
    expect((await onDisk(result)).setsTrack!.set1.title).toBe('MY TITLE');

    await act(async () => { await result.current.updateSessionMode('track'); });
    expect(result.current.session!.sets.set1.title).toBe('MY TITLE');
  });

  it('shows photos the map placed into the hidden mode after switching to it', async () => {
    // Such photos are stored without an image link, so the switch has to load
    // them; it no longer re-reads the whole competition from disk.
    const result = await setup();
    const compId = result.current.currentCompetition!.id;
    const root = await storage.init();
    const comps = await storage.getDirectoryHandle(root.root, 'competitions');
    const comp = await storage.getDirectoryHandle(comps, compId);
    const photos = await storage.getDirectoryHandle(comp, 'photos', { create: true });
    await storage.savePhotoFile(photos, 'pm-1', makeImageFile('pm.jpg'));
    const { makeCanvasState } = await import('./support/testHelpers');
    await act(async () => {
      await result.current.importPickToSets({
        id: 'pm-1', sessionId: '', filename: 'pm.jpg', label: '', canvasState: makeCanvasState(),
        url: URL.createObjectURL(await storage.getPhotoBlob(photos, 'pm-1')),
      }, 'turningpoint');
      await result.current.updateSessionMode('turningpoint');
    });
    const [photo] = result.current.session!.sets.set1.photos;
    expect(photo.id).toBe('pm-1');
    await expect(fetch(photo.url)).resolves.toBeTruthy();
  });

  it('review of LPH-N01: a pick that arrives while the switch loads pictures gets its picture too', async () => {
    const result = await setup();
    const comps = await storage.getDirectoryHandle((await storage.init()).root, 'competitions');
    const comp = await storage.getDirectoryHandle(comps, result.current.currentCompetition!.id);
    const photos = await storage.getDirectoryHandle(comp, 'photos', { create: true });
    const { makeCanvasState } = await import('./support/testHelpers');
    /** Store the file as the map does, then import the pick into the hidden mode. */
    const importPick = async (id: string) => {
      await storage.savePhotoFile(photos, id, makeImageFile(`${id}.jpg`));
      const url = URL.createObjectURL(await storage.getPhotoBlob(photos, id));
      await result.current.importPickToSets(
        { id, sessionId: '', filename: `${id}.jpg`, label: '', canvasState: makeCanvasState(), url },
        'turningpoint',
      );
    };
    await act(async () => { await importPick('pm-1'); });

    const gate = makeGate();
    storage.beforeRead = (r) => (r.kind === 'photo' && r.photoId === 'pm-1' ? gate.opened : undefined);
    let switching: Promise<void> = Promise.resolve();
    await act(async () => { switching = result.current.updateSessionMode('turningpoint'); });
    await act(async () => { await importPick('pm-2'); });
    // Still loading pm-1, so pm-2 really did arrive in the middle.
    expect(result.current.session!.mode).toBe('track');
    gate.open();
    await act(async () => { await switching; });

    expect(result.current.session!.mode).toBe('turningpoint');
    const shown = result.current.session!.sets.set1.photos;
    expect(shown.map(p => p.id)).toEqual(['pm-1', 'pm-2']);
    for (const p of shown) await expect(fetch(p.url)).resolves.toBeTruthy();
  });

  it('reports a switch only when it happened (review of 2026-12-24)', async () => {
    const modes: string[] = [];
    const page = window as unknown as { _t?: { send: (name: string, data?: { mode?: string }) => void } };
    page._t = { send: (name, data) => { if (name === 'mode_changed') modes.push(data!.mode!); } };
    onTestFinished(() => { delete page._t; });

    const result = await setup();
    const comps = await storage.getDirectoryHandle((await storage.init()).root, 'competitions');
    const comp = await storage.getDirectoryHandle(comps, result.current.currentCompetition!.id);
    const photos = await storage.getDirectoryHandle(comp, 'photos', { create: true });
    await storage.savePhotoFile(photos, 'pm-1', makeImageFile('pm-1.jpg'));
    const { makeCanvasState } = await import('./support/testHelpers');
    await act(async () => {
      const url = URL.createObjectURL(await storage.getPhotoBlob(photos, 'pm-1'));
      await result.current.importPickToSets(
        { id: 'pm-1', sessionId: '', filename: 'pm-1.jpg', label: '', canvasState: makeCanvasState(), url },
        'turningpoint',
      );
    });

    // Changed their mind while the picture was loading.
    const gate = makeGate();
    storage.beforeRead = (r) => (r.kind === 'photo' && r.photoId === 'pm-1' ? gate.opened : undefined);
    let switching: Promise<void> = Promise.resolve();
    await act(async () => { switching = result.current.updateSessionMode('turningpoint'); });
    await act(async () => { await result.current.updateSessionMode('track'); });
    gate.open();
    await act(async () => { await switching; });
    expect(result.current.session!.mode).toBe('track');
    expect(modes).toEqual([]);

    await act(async () => { await result.current.updateSessionMode('turningpoint'); });
    expect(modes).toEqual(['turning']);
  });
});

describe('edits overlapping slower saves (2026-12-23)', () => {
  it('LPH-01: an edit after the slow save ends keeps the edit made during it', async () => {
    const result = await setup();
    const photoGate = makeGate();
    const titleGate = makeGate();
    storage.beforeWrite = (w) => {
      if (w.kind === 'photo') return photoGate.opened;
      if (writesTitle(w, 'MY TITLE')) return titleGate.opened;
    };

    const work: Promise<unknown>[] = [];
    await act(async () => { work.push(result.current.addPhotosToSet([makeImageFile('a.jpg')], 'set1')); });
    await act(async () => { work.push(result.current.updateSetTitle('set1', 'MY TITLE')); });
    // The add finishes while the title is still being written.
    photoGate.open();
    await settle();
    const photoId = result.current.session!.sets.set1.photos[0].id;
    await act(async () => { work.push(result.current.updatePhotoState('set1', photoId, { brightness: 25 })); });
    titleGate.open();
    await act(async () => { await Promise.all(work); });

    for (const session of [result.current.session!, await onDisk(result)]) {
      expect(session.sets.set1.title).toBe('MY TITLE');
      expect(session.sets.set1.photos[0].canvasState.brightness).toBe(25);
    }
  });

  it('STO-04: a second photo batch survives a title edit made while it saves', async () => {
    const result = await setup();
    const first = makeGate();
    const second = makeGate();
    storage.beforeWrite = (w) => {
      if (w.kind === 'photo') return w.name.startsWith('one') ? first.opened : second.opened;
    };

    const work: Promise<unknown>[] = [];
    await act(async () => { work.push(result.current.addPhotosToSet(makeImageFiles('one', 1), 'set1')); });
    await act(async () => { work.push(result.current.addPhotosToSet(makeImageFiles('two', 2), 'set2')); });
    first.open();
    await settle();
    await act(async () => { work.push(result.current.updateSetTitle('set1', 'Typed')); });
    second.open();
    await act(async () => { await Promise.all(work); });

    for (const session of [result.current.session!, await onDisk(result)]) {
      expect(session.sets.set1.photos).toHaveLength(1);
      expect(session.sets.set2.photos).toHaveLength(2);
      expect(session.sets.set1.title).toBe('Typed');
    }
  });

  it('shows an edit at once, before the write behind it has finished', async () => {
    const result = await setup();
    const gate = makeGate();
    storage.beforeWrite = () => gate.opened;
    let work: Promise<unknown> = Promise.resolve();
    await act(async () => { work = result.current.updateSetTitle('set1', 'Instant'); });
    expect(result.current.session!.sets.set1.title).toBe('Instant');
    gate.open();
    await act(async () => { await work; });
  });
});

describe('LPH-03: capacity holds for overlapping additions (2026-12-23)', () => {
  it('two quick drops of 6 never put 12 photos in a 9-slot set', async () => {
    const result = await setup();
    let results: AddPhotosResult[] = [];
    await act(async () => {
      results = await Promise.all([
        result.current.addPhotosToSet(makeImageFiles('a', 6), 'set1'),
        result.current.addPhotosToSet(makeImageFiles('b', 6), 'set1'),
      ]);
    });
    // In the order of the drops; what did not fit is in the tray, not lost, and says so.
    expect(result.current.session!.sets.set1.photos.map(p => p.filename))
      .toEqual([...makeImageFiles('a', 6), ...makeImageFiles('b', 3)].map(f => f.name));
    expect(result.current.session!.candidates!.photos.map(p => p.filename)).toEqual(['b3.jpg', 'b4.jpg', 'b5.jpg']);
    expect(results).toEqual([importResult({ onSheet: 6 }), importResult({ onSheet: 3, inTray: 3 })]);
  });

  it('two quick turning-point drops never exceed 10 per page', async () => {
    const result = await setup();
    await act(async () => { await result.current.updateSessionMode('turningpoint'); });
    await act(async () => {
      await Promise.all([
        result.current.addPhotosToTurningPoint(makeImageFiles('a', 12)),
        result.current.addPhotosToTurningPoint(makeImageFiles('b', 12)),
      ]);
    });
    const { sets, candidates } = result.current.session!;
    expect(sets.set1.photos.map(p => p.filename)).toEqual(makeImageFiles('a', 10).map(f => f.name));
    expect(sets.set2.photos.map(p => p.filename)).toEqual(['a10.jpg', 'a11.jpg', ...makeImageFiles('b', 8).map(f => f.name)]);
    expect(candidates!.photos.map(p => p.filename)).toEqual(['b8.jpg', 'b9.jpg', 'b10.jpg', 'b11.jpg']);
  });

  it('two quick "no photo" clicks fill only the one free slot', async () => {
    const result = await setup();
    await act(async () => { await result.current.updateSessionMode('turningpoint'); });
    await act(async () => { await result.current.addPhotosToSet(makeImageFiles('a', 9), 'set1'); });
    await act(async () => {
      await Promise.all([
        result.current.addPlaceholderToSet('set1', 3),
        result.current.addPlaceholderToSet('set1', 3),
      ]);
    });
    expect(result.current.session!.sets.set1.photos).toHaveLength(10);
  });

  it('a drop racing a tray photo still respects the capacity', async () => {
    const result = await setup();
    await act(async () => {
      await result.current.addPhotosToSet(makeImageFiles('a', 8), 'set1');
      await result.current.addPhotosToCandidates([makeImageFile('tray.jpg')]);
    });
    const candidateId = result.current.session!.candidates!.photos[0].id;
    await act(async () => {
      await Promise.all([
        result.current.promoteCandidateToSlot(candidateId, 'set1', 8),
        result.current.addPhotosToSet([makeImageFile('late.jpg')], 'set1'),
      ]);
    });
    expect(result.current.session!.sets.set1.photos).toHaveLength(9);
    expect(result.current.session!.candidates!.photos.map(p => p.filename)).toEqual(['late.jpg']);
  });

  it('dropping the same file twice quickly adds one candidate', async () => {
    const result = await setup();
    let results: AddPhotosResult[] = [];
    await act(async () => {
      results = await Promise.all([
        result.current.addPhotosToCandidates([makeImageFile('same.jpg')]),
        result.current.addPhotosToCandidates([makeImageFile('same.jpg')]),
      ]);
    });
    expect(result.current.session!.candidates!.photos).toHaveLength(1);
    // Imports run one after the other, so the first drop is the one that adds.
    expect(results).toEqual([importResult({ inTray: 1 }), importResult({ duplicates: ['same.jpg'] })]);
  });
});
