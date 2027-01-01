import { describe, expect, it } from 'vitest';
import type { DirectoryHandle } from '@airq/shared-storage';
import { notInEditor, readUndecidedOnMap, undecidedOnMap } from '../utils/photosOnMap';

// Eight photos on the map, and the editor was empty without a word (2026-12-31).
const map = {
  markers: [
    { photoId: 'pm-1' }, { photoId: 'pm-2', flag: 'neutral' },
    { photoId: 'pm-sent', flag: 'pick-track' }, { photoId: 'pm-turn', flag: 'pick-turning' }, { photoId: 'pm-no', flag: 'reject' },
    { name: 'a point clicked on the map' },
  ],
  noGpsPhotos: [{ photoId: 'pm-3' }, { photoId: 'pm-1' }],
};
const dir = {} as DirectoryHandle;

describe('photos on the map which are not here yet', () => {
  it('are those nobody has decided about, with a place or without one, each once', () => {
    expect(undecidedOnMap(map)).toEqual(['pm-1', 'pm-2', 'pm-3']);
  });

  it('are none in something that is not a session of the map', () => {
    for (const other of [null, undefined, 'x', {}, { markers: 'x' }]) expect(undecidedOnMap(other)).toEqual([]);
  });

  it('leave out what the editor has anywhere', () => {
    const session = { sets: { set1: { photos: [{ id: 'pm-1' }] }, set2: { photos: [] } }, candidates: { photos: [{ id: 'pm-3' }] } };
    expect(notInEditor(['pm-1', 'pm-2', 'pm-3'], session)).toEqual(['pm-2']);
  });

  it('a competition without a map, or with an unreadable one, has none', async () => {
    const readJSONResult = async <T,>() => ({ status: 'ok', data: map }) as { status: 'ok'; data: T };
    expect(await readUndecidedOnMap({ getDirectoryHandle: async () => dir, readJSONResult } as never, dir)).toEqual(['pm-1', 'pm-2', 'pm-3']);
    expect(await readUndecidedOnMap({ getDirectoryHandle: async () => { throw new Error('missing'); }, readJSONResult } as never, dir)).toEqual([]);
    expect(await readUndecidedOnMap({ getDirectoryHandle: async () => dir, readJSONResult: async () => ({ status: 'invalid' }) } as never, dir)).toEqual([]);
  });
});
