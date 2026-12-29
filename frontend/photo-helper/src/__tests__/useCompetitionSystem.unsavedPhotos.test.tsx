/**
 * Regressions of 2026-12-23 around photo files on disk:
 *
 *  - PAR-PH-N01 / STO-N01  every save rewrote all photo files, which on the web
 *    kills the image links on screen ("Failed to load image")
 *  - LPH-02 / STO-05       a photo that could not be written was reported saved
 *  - LPH-N11               a photo was lost for good after two failed saves
 *  - LPH-16                image files were deleted although the session on disk
 *    still listed the photo
 *
 * Real hook and service on `OpfsLikeStorage`, whose files behave like OPFS.
 */
import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { DirectoryHandle } from '@airq/shared-storage';
import type { ApiPhotoSession } from '../types/api';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import {
  OpfsLikeStorage, installBlobUrls, makeGate, makeImageFile, makeImageFiles, openAllGates,
} from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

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
afterEach(() => { openAllGates(); vi.restoreAllMocks(); });

async function setup() {
  const { useCompetitionSystem } = await import('../hooks/useCompetitionSystem');
  const { result, unmount } = renderHook(() => useCompetitionSystem());
  await waitFor(() => {
    expect(result.current.loading).toBe(false);
    expect(result.current.session).not.toBeNull();
  }, { timeout: 5000 });
  return { result, unmount };
}
type Hook = Awaited<ReturnType<typeof setup>>['result'];

/** Collect the names of the usage reports about competitions from now on. */
function competitionReports(): string[] {
  const names: string[] = [];
  const page = window as unknown as { _t?: { send: (name: string) => void } };
  page._t = { send: (name) => { if (name.startsWith('competition_')) names.push(name); } };
  onTestFinished(() => { delete page._t; });
  return names;
}

const compPath = (result: Hook) => `/competitions/${result.current.currentCompetition!.id}`;
const onDisk = async (result: Hook): Promise<ApiPhotoSession> =>
  (await storage.readJSON<ApiPhotoSession>({ path: compPath(result) } as DirectoryHandle, 'session.json'))!;
const hasBytes = (result: Hook, id: string) => storage.hasPhoto(`${compPath(result)}/photos`, id);

const quotaError = () => Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
/** Fail `session.json` writes (and only those), as a full or locked disk does. */
const failSessionWrites = () => {
  storage.beforeWrite = (w) => { if (w.kind === 'json' && w.name === 'session.json') throw quotaError(); };
};

describe('photo files are written once (PAR-PH-N01, 2026-12-23)', () => {
  it('photos stay viewable through every later save, also after a reload', async () => {
    const first = await setup();
    await act(async () => { await first.result.current.addPhotosToSet(makeImageFiles('a', 2), 'set1'); });
    first.unmount();
    await forgetServiceState();

    // Now the links point at the stored files themselves.
    const { result } = await setup();
    const ids = result.current.session!.sets.set1.photos.map(p => p.id);
    const expectAllViewable = async () => {
      for (const p of result.current.session!.sets.set1.photos) {
        await expect(fetch(p.url)).resolves.toBeTruthy();
      }
    };
    await act(async () => { await result.current.addPhotosToSet([makeImageFile('late.jpg')], 'set1'); });
    // The reported failure: adding one photo broke the pictures already there.
    await expectAllViewable();
    await act(async () => { await result.current.reorderPhotos('set1', 0, 1); });
    await act(async () => { await result.current.addPhotosToCandidates([makeImageFile('tray.jpg')]); });
    await act(async () => { await result.current.updateSessionMode('turningpoint'); });
    await act(async () => { await result.current.updateSessionMode('track'); });

    expect(result.current.session!.sets.set1.photos).toHaveLength(3);
    await expectAllViewable();
    // Every file exactly once: 2 before the reload, 2 after it.
    expect(new Set(storage.photoWrites).size).toBe(4);
    expect(storage.photoWrites).toHaveLength(4);
    expect(storage.photoWrites.slice(0, 2)).toEqual(expect.arrayContaining(ids));
  });

  it('never writes the file of a photo that came from the map', async () => {
    const { result } = await setup();
    const comps = await storage.getDirectoryHandle((await storage.init()).root, 'competitions');
    const comp = await storage.getDirectoryHandle(comps, result.current.currentCompetition!.id);
    const photosDir = await storage.getDirectoryHandle(comp, 'photos', { create: true });
    await storage.savePhotoFile(photosDir, 'pm-1', makeImageFile('pm.jpg'));
    const url = URL.createObjectURL(await storage.getPhotoBlob(photosDir, 'pm-1'));
    storage.photoWrites.length = 0;

    await act(async () => {
      await result.current.importPickToSets(
        { id: 'pm-1', sessionId: '', filename: 'pm.jpg', label: '', url, canvasState: makeCanvasState() },
        'track',
      );
    });
    expect(result.current.session!.sets.set1.photos.map(p => p.id)).toEqual(['pm-1']);
    expect(storage.photoWrites).toEqual([]);
    await expect(fetch(url)).resolves.toBeTruthy();
  });
});

// The first half (the URLs survive the failed delete itself) is pinned in
// useCompetitionSystem.persistence.test.tsx. These need files that behave like
// OPFS: the plain double keeps a URL alive even when its file is rewritten.
describe('editing on after a delete that failed (review R2-1 of PR #152, 2026-12-23)', () => {
  /** An open competition with `count` photos whose URLs point at the stored files. */
  async function openStoredPhotos(count: number) {
    const first = await setup();
    await act(async () => { await first.result.current.addPhotosToSet(makeImageFiles('a', count), 'set1'); });
    first.unmount();
    await forgetServiceState();
    const { result } = await setup();
    storage.photoWrites.length = 0;
    return { result, photos: result.current.session!.sets.set1.photos };
  }
  const deleteOpen = async (result: Hook) => {
    await act(async () => { await result.current.deleteCompetition(result.current.currentCompetition!.id); });
    expect(result.current.error).toBe('errors.competitionDeleteFailed');
  };
  /** Take an entry off the disk without touching blobs already read from it. */
  const removeEntry = (dirPath: string, name: string) => {
    const dir = storage.pathToEntry.get(dirPath);
    if (dir?.kind !== 'dir' || !dir.children.delete(name)) throw new Error(`No ${name} in ${dirPath}`);
  };
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('does not write the surviving files again, so their pictures stay', async () => {
    const { result, photos } = await openStoredPhotos(2);
    // What OPFS does with locked files: resolves, removes nothing.
    vi.spyOn(storage, 'clearDirectory').mockResolvedValue(undefined);
    await deleteOpen(result);
    await act(async () => { await result.current.updateSetTitle('set1', 'Edited'); });

    expect(storage.photoWrites).toEqual([]);
    for (const p of photos) await expect(fetch(p.url)).resolves.toBeTruthy();
    expect(result.current.saveProblem).toBeNull();
    expect((await onDisk(result)).sets.set1).toMatchObject({ title: 'Edited', photos: photos.map(p => ({ id: p.id })) });
  });

  it('after a partial delete the next save restores session.json without the removed photo, and names it', async () => {
    const { result, photos: [kept, removed] } = await openStoredPhotos(2);
    const path = compPath(result);
    const clearSpy = vi.spyOn(storage, 'clearDirectory').mockImplementation(async () => {
      removeEntry(path, 'session.json');
      await storage.deletePhotoFile({ path: `${path}/photos` } as DirectoryHandle, removed.id);
    });
    await deleteOpen(result);
    await act(async () => { await result.current.updateSetTitle('set1', 'Edited'); });

    expect(storage.photoWrites).toEqual([]);
    await expect(fetch(kept.url)).resolves.toBeTruthy();
    // A reference on disk always has a picture behind it (class-head invariant 5).
    expect((await onDisk(result)).sets.set1).toMatchObject({ title: 'Edited', photos: [{ id: kept.id }] });
    expect(result.current.saveProblem?.photos.map(p => p.id)).toEqual([removed.id]);

    // The competition can still be deleted once the lock is gone.
    clearSpy.mockRestore();
    const id = result.current.currentCompetition!.id;
    await act(async () => { await result.current.deleteCompetition(id); });
    expect(result.current.error).toBeNull();
    expect(result.current.competitions.map(c => c.id)).not.toContain(id);
  });

  it('writes a removed photo again when the delete stopped with an error, as on Windows', async () => {
    // There a locked file makes the delete throw part-way, stored names carry an
    // extension, and the picture on screen is a copy in memory that can be saved.
    const { result, photos: [kept, removed] } = await openStoredPhotos(2);
    const photosPath = `${compPath(result)}/photos`;
    vi.spyOn(storage, 'clearDirectory').mockImplementation(async () => {
      removeEntry(photosPath, removed.id);
      throw new Error('EBUSY: resource busy or locked');
    });
    const list = storage.listDirectory.bind(storage);
    vi.spyOn(storage, 'listDirectory').mockImplementation(async (dir) =>
      (await list(dir)).map(e => (dir.path === photosPath ? { ...e, name: `${e.name}.jpg` } : e)));
    await deleteOpen(result);
    await act(async () => { await result.current.updateSetTitle('set1', 'Edited'); });

    expect(storage.photoWrites).toEqual([removed.id]);
    expect((await onDisk(result)).sets.set1.photos.map(p => p.id)).toEqual([kept.id, removed.id]);
    expect(hasBytes(result, removed.id)).toBe(true);
    expect(result.current.saveProblem).toBeNull();
  });

  it('saves an edit made while the delete was still running', async () => {
    const { result } = await openStoredPhotos(1);
    const gate = makeGate();
    vi.spyOn(storage, 'clearDirectory').mockImplementation(() => gate.opened);
    let deleting: Promise<void> = Promise.resolve();
    let editing: Promise<void> = Promise.resolve();
    await act(async () => { deleting = result.current.deleteCompetition(result.current.currentCompetition!.id); });
    await waitFor(() => expect(storage.clearDirectory).toHaveBeenCalled());
    await act(async () => { editing = result.current.updateSetTitle('set1', 'Meanwhile'); });
    gate.open();
    await act(async () => { await Promise.all([deleting, editing]); });

    // No alert on screen, so the edit must really be on disk.
    expect(result.current.saveProblem).toBeNull();
    expect((await onDisk(result)).sets.set1.title).toBe('Meanwhile');
  });
});

describe('failed photo writes are visible and repairable (LPH-02, 2026-12-23)', () => {
  it('names the photo, keeps it out of session.json, and a retry saves it', async () => {
    const { result } = await setup();
    storage.beforeWrite = (w) => { if (w.kind === 'photo' && w.name === 'big.jpg') throw quotaError(); };
    await act(async () => {
      await result.current.addPhotosToSet([makeImageFile('ok.jpg'), makeImageFile('big.jpg')], 'set1');
    });

    expect(result.current.session!.sets.set1.photos.map(p => p.filename)).toEqual(['ok.jpg', 'big.jpg']);
    expect((await onDisk(result)).sets.set1.photos.map(p => p.filename)).toEqual(['ok.jpg']);
    expect(result.current.saveProblem).toMatchObject({ sessionFailed: false, photos: [{ filename: 'big.jpg' }] });

    storage.beforeWrite = null;
    await act(async () => { await result.current.retrySave(); });
    expect(result.current.saveProblem).toBeNull();
    const saved = (await onDisk(result)).sets.set1.photos;
    expect(saved.map(p => p.filename)).toEqual(['ok.jpg', 'big.jpg']);
    expect(saved.every(p => hasBytes(result, p.id))).toBe(true);
  });

  it('removing the photo that could not be saved clears the warning', async () => {
    const { result } = await setup();
    storage.beforeWrite = (w) => { if (w.kind === 'photo') throw quotaError(); };
    await act(async () => { await result.current.addPhotosToSet([makeImageFile('big.jpg')], 'set1'); });
    const id = result.current.session!.sets.set1.photos[0].id;
    await act(async () => { await result.current.removePhoto('set1', id); });
    expect(result.current.saveProblem).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('LPH-N11: after two failed saves the next successful one stores the photo', async () => {
    const { result } = await setup();
    storage.beforeWrite = () => { throw quotaError(); };
    await act(async () => { await result.current.addPhotosToSet([makeImageFile('a.jpg')], 'set1'); });
    await act(async () => { await result.current.updateSetTitle('set1', 'One'); });

    storage.beforeWrite = null;
    await act(async () => { await result.current.updateSetTitle('set1', 'Two'); });
    const { set1 } = (await onDisk(result)).sets;
    expect(set1.title).toBe('Two');
    expect(set1.photos.map(p => p.filename)).toEqual(['a.jpg']);
    expect(hasBytes(result, set1.photos[0].id)).toBe(true);
    expect(result.current.saveProblem).toBeNull();
  });

  it('a map re-flow whose save fails still counts as moved and is reported here (review F2 of PR #152)', async () => {
    // useMapPicksSync relies on this never rejecting: it has no failure path of
    // its own, and a throw would skip the remaining picks of the pass.
    const { result } = await setup();
    await act(async () => { await result.current.addPhotosToSet([makeImageFile('a.jpg')], 'set1'); });
    const id = result.current.session!.sets.set1.photos[0].id;
    // The first sync only takes over where the photo is; the wish has to change.
    await act(async () => { await result.current.applyMapPicks([{ photoId: id, set: 'set1' }], new Set([id])); });
    failSessionWrites();
    let moved = 0;
    await act(async () => { moved = await result.current.applyMapPicks([{ photoId: id, set: 'set2' }], new Set([id])); });
    expect(moved).toBe(1);
    expect(result.current.session!.sets.set2.photos.map(p => p.id)).toEqual([id]);
    expect(result.current.saveProblem).toMatchObject({ sessionFailed: true });
  });

  it('refuses to open another competition while photos exist only in memory', async () => {
    const { result } = await setup();
    const id = result.current.currentCompetition!.id;
    storage.beforeWrite = (w) => { if (w.kind === 'photo') throw quotaError(); };
    await act(async () => { await result.current.addPhotosToSet([makeImageFile('big.jpg')], 'set1'); });
    const reports = competitionReports();
    await act(async () => { await result.current.createNewCompetition('Next'); });
    await act(async () => { await result.current.switchToCompetition(id); });
    expect(reports).toEqual([]);

    expect(result.current.currentCompetition!.id).toBe(id);
    expect(result.current.error).toBe('errors.saveBeforeSwitching');
    await expect(fetch(result.current.session!.sets.set1.photos[0].url)).resolves.toBeTruthy();
  });

  it('a flush that repairs a failed save also clears the warning', async () => {
    const { result } = await setup();
    let failures = 1;
    storage.beforeWrite = (w) => {
      if (w.kind === 'json' && w.name === 'session.json' && failures-- > 0) throw quotaError();
    };
    // The tab is hidden right after typing, so both are queued together.
    await act(async () => {
      await Promise.all([result.current.updateSetTitle('set1', 'Typed'), result.current.flushPersistence()]);
    });
    expect((await onDisk(result)).sets.set1.title).toBe('Typed');
    expect(result.current.saveProblem).toBeNull();
  });

  it('a flush reports photos whose write fails while it waits', async () => {
    const { result } = await setup();
    const gate = makeGate();
    storage.beforeWrite = async (w) => {
      if (w.kind === 'photo') { await gate.opened; throw quotaError(); }
    };
    let flushed: Promise<unknown> = Promise.resolve();
    await act(async () => {
      // The tray hashes the files first; they are in no session yet when the
      // flush starts, and must be waited for all the same.
      void result.current.addPhotosToCandidates(makeImageFiles('a', 2));
      flushed = result.current.flushPersistence();
    });
    gate.open();
    await act(async () => {
      await expect(flushed).resolves.toMatchObject({ photos: [{ filename: 'a0.jpg' }, { filename: 'a1.jpg' }] });
    });
  });

  it('reports that photos are being saved until they are', async () => {
    const { result } = await setup();
    const gate = makeGate();
    storage.beforeWrite = (w) => (w.kind === 'photo' ? gate.opened : undefined);
    let work: Promise<unknown> = Promise.resolve();
    await act(async () => { work = result.current.addPhotosToSet([makeImageFile('a.jpg')], 'set1'); });
    expect(result.current.savingPhotos).toBe(true);
    gate.open();
    await act(async () => { await work; });
    expect(result.current.savingPhotos).toBe(false);
  });

  it('reports the wait already while the files are being read (review F4 of PR #152, 2026-12-23)', async () => {
    const { result } = await setup();
    const gate = makeGate();
    const file = makeImageFile('slow.jpg');
    const readBytes = file.arrayBuffer.bind(file);
    file.arrayBuffer = async () => { await gate.opened; return readBytes(); };
    let work: Promise<unknown> = Promise.resolve();
    await act(async () => { work = result.current.addPhotosToCandidates([file]); });
    // Not in the session yet: only the hashing is running.
    expect(result.current.session!.candidates?.photos ?? []).toHaveLength(0);
    expect(result.current.savingPhotos).toBe(true);
    gate.open();
    await act(async () => { await work; });
    expect(result.current.session!.candidates!.photos).toHaveLength(1);
    expect(result.current.savingPhotos).toBe(false);
  });

  it('stops reporting the wait when a file cannot be read', async () => {
    const { result } = await setup();
    const file = makeImageFile('gone.jpg');
    file.arrayBuffer = async () => { throw new Error('file moved away'); };
    // Whether the import rejects is not the point here, only that the wait ends.
    await act(async () => { await result.current.addPhotosToCandidates([file]).catch(() => {}); });
    expect(result.current.savingPhotos).toBe(false);
  });
});

describe('edits made while another competition is opening (review of LPH-02, 2026-12-23)', () => {
  const openCount = async () => {
    const { competitionService } = await import('../services/competitionService');
    return competitionService.getCompetitionsIndex();
  };

  it('does not switch away from photos that failed to save meanwhile', async () => {
    const { result } = await setup();
    const a = result.current.currentCompetition!.id;
    await act(async () => { await result.current.createNewCompetition('B'); });
    const b = result.current.currentCompetition!.id;

    const reports = competitionReports();
    const gate = makeGate();
    storage.beforeRead = (r) =>
      (r.kind === 'json' && r.name === 'session.json' && r.path.endsWith(a) ? gate.opened : undefined);
    storage.beforeWrite = (w) => { if (w.kind === 'photo') throw quotaError(); };
    let switching: Promise<void> = Promise.resolve();
    await act(async () => { switching = result.current.switchToCompetition(a); });
    await act(async () => { await result.current.addPhotosToCandidates(makeImageFiles('late', 2)); });
    gate.open();
    await act(async () => { await switching; });

    expect(result.current.currentCompetition!.id).toBe(b);
    expect(result.current.saveProblem?.photos).toHaveLength(2);
    expect(result.current.error).toBe('errors.saveBeforeSwitching');
    for (const p of result.current.session!.candidates!.photos) await expect(fetch(p.url)).resolves.toBeTruthy();
    // The next start must open B as well, not the one the switch gave up on.
    expect((await openCount()).activeCompetitionId).toBe(b);
    expect(reports).toEqual([]);

    // Once saved, the same switch goes through.
    storage.beforeWrite = null;
    await act(async () => { await result.current.switchToCompetition(a); });
    expect(result.current.currentCompetition!.id).toBe(a);
    expect(result.current.error).toBeNull();
    expect(reports).toEqual(['competition_selected']);
  });

  it('does not replace them with a new competition, and leaves no empty one behind', async () => {
    const { result } = await setup();
    const a = result.current.currentCompetition!.id;
    const reports = competitionReports();
    const gate = makeGate();
    storage.beforeWrite = (w) => {
      if (w.kind === 'photo') throw quotaError();
      // The session.json of the competition being created.
      if (w.name === 'session.json' && !w.path.endsWith(a)) return gate.opened;
    };
    let creating: Promise<void> = Promise.resolve();
    await act(async () => { creating = result.current.createNewCompetition('B'); });
    // Not awaited: on the unfixed code nothing reports the outcome either.
    await act(async () => { void result.current.addPhotosToCandidates(makeImageFiles('late', 2)); });
    gate.open();
    await act(async () => { await creating; });

    expect(result.current.currentCompetition!.id).toBe(a);
    expect(result.current.saveProblem?.photos).toHaveLength(2);
    expect(result.current.error).toBe('errors.saveBeforeSwitching');
    const index = await openCount();
    expect(index.competitions.map(c => c.id)).toEqual([a]);
    expect(index.activeCompetitionId).toBe(a);
    expect(result.current.competitions.map(c => c.id)).toEqual([a]);
    expect(reports).toEqual([]);
  });

  it('opens the other competition when the late photos were saved', async () => {
    const { result } = await setup();
    const a = result.current.currentCompetition!.id;
    await act(async () => { await result.current.createNewCompetition('B'); });
    const b = result.current.currentCompetition!.id;
    const readGate = makeGate();
    const writeGate = makeGate();
    storage.beforeRead = (r) =>
      (r.kind === 'json' && r.name === 'session.json' && r.path.endsWith(a) ? readGate.opened : undefined);
    storage.beforeWrite = (w) => (w.kind === 'photo' ? writeGate.opened : undefined);
    let switching: Promise<void> = Promise.resolve();
    await act(async () => { switching = result.current.switchToCompetition(a); });
    await act(async () => { void result.current.addPhotosToCandidates(makeImageFiles('late', 2)); });
    readGate.open();
    // Let the switch reach the point where it has to wait for the photos.
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(result.current.currentCompetition!.id).toBe(b);
    writeGate.open();
    await act(async () => { await switching; });
    expect(result.current.currentCompetition!.id).toBe(a);
    const saved = await storage.readJSON<ApiPhotoSession>(
      { path: `/competitions/${b}` } as DirectoryHandle, 'session.json');
    expect(saved!.candidates!.photos).toHaveLength(2);
  });
});

describe('LPH-16: image files outlive the session that lists them (2026-12-23)', () => {
  it.each([
    ['a sheet photo', 'set1' as const],
    ['a tray photo', 'candidates' as const],
  ])('keeps the file of %s until its removal is saved', async (_name, where) => {
    const { result } = await setup();
    await act(async () => {
      if (where === 'set1') await result.current.addPhotosToSet([makeImageFile('a.jpg')], 'set1');
      else await result.current.addPhotosToCandidates([makeImageFile('a.jpg')]);
    });
    const session = result.current.session!;
    const id = (where === 'set1' ? session.sets.set1 : session.candidates!).photos[0].id;

    failSessionWrites();
    await act(async () => {
      if (where === 'set1') await result.current.removePhoto('set1', id);
      else await result.current.removeCandidate(id);
    });
    // The session on disk still lists the photo, so its picture must exist.
    expect(JSON.stringify(await onDisk(result))).toContain(id);
    expect(hasBytes(result, id)).toBe(true);
    expect(result.current.saveProblem?.sessionFailed).toBe(true);

    storage.beforeWrite = null;
    await act(async () => { await result.current.retrySave(); });
    expect(hasBytes(result, id)).toBe(false);
  });
});
