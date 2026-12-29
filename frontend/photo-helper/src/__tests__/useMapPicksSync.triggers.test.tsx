// WHEN the editor reads map-picks.json. Regression of the review of 2026-12-29: with
// the map and the editor in two windows side by side nothing triggered a sync, and
// the PDF was printed with the letters of the last one.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, cleanup } from '@testing-library/react';
import type { DirectoryHandle } from '@airq/shared-storage';
import { useMapPicksSync, type MapPicksSyncSessionApi } from '../hooks/useMapPicksSync';

const storage = vi.hoisted(() => ({ readJSON: vi.fn<() => Promise<unknown>>(), getPhotoBlob: vi.fn() }));
vi.mock('@airq/shared-storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@airq/shared-storage')>()),
  getStorage: () => storage,
}));

const competitionDir: DirectoryHandle = { path: '/competitions/c' };
const photosDir: DirectoryHandle = { path: '/competitions/c/photos' };
const file = { version: 1, updatedAt: 'now', picks: [] };

/** An editor without photos; only the mode matters here. */
const session = (mode: 'track' | 'turningpoint' = 'track'): MapPicksSyncSessionApi => ({
  candidates: [], placedIds: new Set(), removedIds: new Set(), mode,
  addCandidate: vi.fn(), importPick: vi.fn(), applyPicks: vi.fn(async () => 0), removeCandidate: vi.fn(),
  setCandidateFlag: vi.fn(), applyMapLabels: vi.fn(async () => false), setCandidateFilename: vi.fn(),
});

type Props = { open: boolean; failed?: boolean; mode?: 'track' | 'turningpoint' };
/** Mount the hook; `open: false` = the folders of the competition are not known. */
const mount = (initialProps: Props) => renderHook(
  ({ open, failed, mode }: Props) =>
    useMapPicksSync(open ? competitionDir : null, open ? photosDir : null, session(mode), failed),
  { initialProps },
);
/** Let everything due within `ms` happen. */
const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  storage.readJSON.mockReset().mockResolvedValue(file);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useMapPicksSync: when it reads the map', () => {
  it('2026-12-29: once per return, whichever events announce it', async () => {
    mount({ open: true });
    await pass();
    expect(storage.readJSON).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('focus'));
    await pass(1000);
    expect(storage.readJSON).toHaveBeenCalledTimes(2);

    document.dispatchEvent(new Event('visibilitychange'));
    await pass(5);
    window.dispatchEvent(new Event('focus'));
    await pass(1000);
    expect(storage.readJSON).toHaveBeenCalledTimes(3);
  });

  it('2026-12-29: a click on Export that also focuses the window reads once', async () => {
    const { result } = mount({ open: true });
    await pass();
    window.dispatchEvent(new Event('focus'));
    const synced = result.current();
    await pass(1000);
    expect(await synced).toBe(true);
    expect(storage.readJSON).toHaveBeenCalledTimes(2);
  });

  it('2026-12-29: does not accept a read that began before the call', async () => {
    let finishFirst = (_value: unknown) => {};
    storage.readJSON.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }));
    const { result } = mount({ open: true });
    await pass();
    const done = vi.fn();
    void result.current().then(done);
    void result.current().then(done);
    await pass(100);
    expect(done).not.toHaveBeenCalled();
    finishFirst(file);
    await pass();
    // One more read, shared by both callers.
    expect(storage.readJSON).toHaveBeenCalledTimes(2);
    expect(done.mock.calls).toEqual([[true], [true]]);
  });

  it('says that the file was not read, and never rejects', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = mount({ open: true });
    await pass();
    storage.readJSON.mockRejectedValueOnce(new Error('disk error'));
    expect(await result.current()).toBe(false);
    storage.readJSON.mockResolvedValueOnce(null);
    expect(await result.current()).toBe(false);
    // A failure does not block the next one.
    expect(await result.current()).toBe(true);
  });

  it('waits for the folders of a competition that is just opening', async () => {
    const { result, rerender } = mount({ open: false });
    const done = vi.fn();
    void result.current().then(done);
    await pass(200);
    expect(done).not.toHaveBeenCalled();
    rerender({ open: true });
    await pass(100);
    expect(done).toHaveBeenCalledWith(true);
  });

  it('gives up when the folders cannot be opened, or do not come in time', async () => {
    const failed = mount({ open: false, failed: true });
    expect(await failed.result.current()).toBe(false);

    const never = mount({ open: false });
    const done = vi.fn();
    void never.result.current().then(done);
    await pass(6000);
    expect(done).toHaveBeenCalledWith(false);
  });

  it('asks again when the user switches the mode during the wait', async () => {
    const { result, rerender } = mount({ open: true });
    await pass();
    let finish = (_value: unknown) => {};
    storage.readJSON.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    window.dispatchEvent(new Event('focus'));
    await pass(100);
    const done = vi.fn();
    void result.current().then(done);
    rerender({ open: true, mode: 'turningpoint' });
    finish(file);
    await pass(100);
    // The queued run was cancelled by the switch without reading anything.
    expect(done).toHaveBeenCalledWith(true);
  });

  it('stops with the page', async () => {
    const { unmount } = mount({ open: true });
    await pass();
    window.dispatchEvent(new Event('focus'));
    unmount();
    window.dispatchEvent(new Event('focus'));
    await pass(1000);
    expect(storage.readJSON).toHaveBeenCalledTimes(1);
  });
});
