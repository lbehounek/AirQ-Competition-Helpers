/**
 * A file another tab is just replacing is there, although reading it fails with
 * `NotFoundError` (measured in Chromium 153, 2026-12-31: 8 of 1994 reads at one write per
 * 100 ms). It counted as missing, and "missing" is what allows to create or to delete.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wasCompetitionDeleted } from '../src/competitionFolder';
import { OPFSStorage } from '../src/opfsStorage';
import type { DirectoryHandle } from '../src/types';
import { MemoryDirectory, installOpfs } from './support/inMemoryOpfs';

describe('reading while another tab swaps the file', () => {
  let opfs: MemoryDirectory;
  let storage: OPFSStorage;
  let root: DirectoryHandle;
  let undo = () => {};
  beforeEach(async () => {
    opfs = new MemoryDirectory();
    undo = installOpfs(async () => opfs);
    storage = new OPFSStorage();
    ({ root } = await storage.init());
  });
  afterEach(() => { undo(); vi.useRealTimers(); });

  it.each([1, 3, 5])('tries again after %i failed reads', async (swaps) => {
    (await opfs.putText('a.json', '{"n":1}')).swapsLeft = swaps;
    expect(await storage.readJSONResult(root, 'a.json')).toEqual({ status: 'ok', data: { n: 1 } });
  });

  it('calls it unreadable when it does not end, never missing', async () => {
    (await opfs.putText('a.json', '{"n":1}')).swapsLeft = Infinity;
    expect(await storage.readJSONResult(root, 'a.json')).toMatchObject({ status: 'unreadable', reason: 'io', errorName: 'NotReadableError' });
  });

  it('calls it missing at once when there is no such file', async () => {
    vi.useFakeTimers(); // so that any waiting would never end
    expect(await storage.readJSONResult(root, 'a.json')).toEqual({ status: 'missing' });
    await expect(storage.getPhotoBlob(root, 'a')).rejects.toMatchObject({ name: 'NotFoundError' });
  });

  it('calls it missing when it is deleted between two attempts', async () => {
    (await opfs.putText('a.json', '{"n":1}')).swapsLeft = Infinity;
    const read = storage.readJSONResult(root, 'a.json');
    setTimeout(() => opfs.children.delete('a.json'), 15);
    expect(await read).toEqual({ status: 'missing' });
  });

  it('gives a photo that is there, or says that it cannot be read', async () => {
    const file = await opfs.putText('photo', 'jpeg');
    file.getFile = async () => { throw new DOMException('swapped', 'NotFoundError'); };
    await expect(storage.getPhotoBlob(root, 'photo')).rejects.toMatchObject({ name: 'NotReadableError' });
  });

  it('does not close a map with work in it as deleted', async () => {
    await opfs.putText('competitions-index.json', JSON.stringify({ competitions: [] }));
    (await opfs.putText('competitions/c1/corridors/session.json', JSON.stringify({ markers: [{ id: 'pm-1' }] }))).swapsLeft = Infinity;
    expect(await wasCompetitionDeleted(storage, root, 'c1')).toBe(false);
  });
});
