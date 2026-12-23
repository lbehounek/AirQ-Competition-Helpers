/**
 * Regressions of 2026-12-23: start-up could end with no competition and no
 * explanation, or quietly open a new empty competition in place of one that
 * failed to load (LPH-N02, STO-N04, ARC-N05, ARC-N06, STO-06).
 */
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { DirectoryHandle } from '@airq/shared-storage';
import { resetCompetitionServiceCaches } from './support/testHelpers';
import { OpfsLikeStorage, installBlobUrls, makeImageFile } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;
let storageFails = false;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => {
    if (storageFails) throw new Error('storage unavailable');
    return storage;
  }),
  getStorage: vi.fn(() => storage),
}));
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const service = async () => (await import('../services/competitionService')).competitionService;

beforeEach(async () => {
  storage = new OpfsLikeStorage();
  storageFails = false;
  installBlobUrls(storage);
  resetCompetitionServiceCaches(await service());
  // jsdom has no OPFS; present by default so that a fault is a fault.
  Object.defineProperty(navigator, 'storage', {
    configurable: true, value: { getDirectory: async () => ({}), estimate: async () => ({}) },
  });
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} });
});
afterEach(() => {
  window.history.replaceState(null, '', '/');
  Reflect.deleteProperty(navigator, 'storage');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Mount the hook and wait until start-up has ended, whichever way. */
async function start(url = '/', wrapper?: typeof StrictMode) {
  window.history.replaceState(null, '', url);
  const { useCompetitionSystem } = await import('../hooks/useCompetitionSystem');
  const view = renderHook(() => useCompetitionSystem(), { wrapper });
  await waitFor(() => expect(view.result.current.loading).toBe(false), { timeout: 5000 });
  return view;
}

/** Two stored competitions; the second is active. Returns their ids. */
async function seedTwo(): Promise<[string, string]> {
  const { result, unmount } = await start();
  await act(async () => { await result.current.addPhotosToSet([makeImageFile('a.jpg')], 'set1'); });
  const first = result.current.currentCompetition!.id;
  await act(async () => { await result.current.createNewCompetition('Second'); });
  const second = result.current.currentCompetition!.id;
  unmount();
  resetCompetitionServiceCaches(await service());
  return [first, second];
}
const breakSession = (id: string) =>
  storage.writeJSON({ path: `/competitions/${id}` } as DirectoryHandle, 'session.json', null);
const competitionCount = async () => (await (await service()).getCompetitionsIndex()).competitions.length;

describe('start-up always ends in a defined state (2026-12-23)', () => {
  it('reports an unknown competition id and creates nothing', async () => {
    await seedTwo();
    const { result } = await start('/?competitionId=comp-gone');
    expect(result.current.session).toBeNull();
    expect(result.current.startupFailure).toBe('not-found');
    expect(await competitionCount()).toBe(2);
  });

  it('reports an unreadable competition from the address', async () => {
    const [first, second] = await seedTwo();
    await breakSession(first);
    const { result } = await start(`/?competitionId=${first}`);
    expect(result.current.startupFailure).toBe('unreadable');
    expect(result.current.session).toBeNull();
    // The next start without an id must still open the good one (review F3 of
    // PR #152, 2026-12-23).
    expect((await (await service()).getCompetitionsIndex()).activeCompetitionId).toBe(second);
  });

  it('STO-06: does not open a new empty competition in place of an unreadable one', async () => {
    const [, second] = await seedTwo();
    await breakSession(second);
    const { result } = await start();
    expect(await competitionCount()).toBe(2);
    expect(result.current.session).toBeNull();
    expect(result.current.startupFailure).toBe('unreadable');
  });

  it('recovers through retry once storage works again', async () => {
    storageFails = true;
    const { result } = await start();
    expect(result.current.startupFailure).toBe('storage');

    storageFails = false;
    await act(async () => { await result.current.retryStartup(); });
    expect(result.current.startupFailure).toBeNull();
    expect(result.current.session).not.toBeNull();
  });

  it('says so when the browser has no usable storage at all', async () => {
    Reflect.deleteProperty(navigator, 'storage');
    Object.defineProperty(navigator, 'storage', { configurable: true, value: {} });
    storageFails = true;
    const { result } = await start();
    expect(result.current.startupFailure).toBe('unsupported');
  });

  it('says so when the browser can open storage but not write files (review, 2026-12-23)', async () => {
    // Older Safari: getDirectory exists, FileSystemFileHandle.createWritable does not.
    vi.stubGlobal('FileSystemFileHandle', class {});
    storage.beforeWrite = () => { throw new TypeError('fh.createWritable is not a function'); };
    const { result } = await start();
    expect(result.current.startupFailure).toBe('unsupported');
  });

  it('creates exactly one first competition under StrictMode', async () => {
    const { result } = await start('/', StrictMode);
    await waitFor(() => expect(result.current.session).not.toBeNull());
    expect(await competitionCount()).toBe(1);
  });

  it('a failed switch keeps the open competition, now and after a restart', async () => {
    const [first, second] = await seedTwo();
    const { result } = await start(`/?competitionId=${first}`);
    await breakSession(second);
    await act(async () => { await result.current.switchToCompetition(second); });

    expect(result.current.currentCompetition!.id).toBe(first);
    expect(result.current.error).toBe('errors.competitionLoadFailed');
    await expect(fetch(result.current.session!.sets.set1.photos[0].url)).resolves.toBeTruthy();
    expect((await (await service()).getCompetitionsIndex()).activeCompetitionId).toBe(first);
  });

  it('STO-14: deleting the last competition opens a fresh one, listed once', async () => {
    const { result } = await start();
    const deleted = result.current.currentCompetition!.id;
    await act(async () => { await result.current.deleteCompetition(deleted); });
    expect(result.current.session).not.toBeNull();
    expect(result.current.currentCompetition!.id).not.toBe(deleted);
    expect(result.current.competitions.map(c => c.id)).toEqual([result.current.currentCompetition!.id]);
  });

  it('a rebuilt index does not list a deleted competition', async () => {
    const [first, second] = await seedTwo();
    const svc = await service();
    await svc.deleteCompetition(second);
    await storage.writeJSON((await storage.init()).root, 'competitions-index.json', null);
    const index = await svc.getCompetitionsIndex();
    expect(index.competitions.map(c => c.id)).toEqual([first]);
  });
});
