import { describe, it, expect } from 'vitest';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { collectOrphanedBlobUrls, photoIdsMissingUrl, switchSessionMode } from '../utils/switchSessionMode';
import { makeCanvasState } from './support/testHelpers';

const photo = (id: string, url: string, extra: Partial<ApiPhoto> = {}): ApiPhoto => ({
  id, sessionId: 's', url, label: '', filename: `${id}.jpg`, canvasState: makeCanvasState(), ...extra,
});
const sets = (set1: ApiPhoto[], title = '') => ({ set1: { title, photos: set1 }, set2: { title, photos: [] } });

/** As `getCompetition` returns it: separate links for the sheet and its bucket copy. */
const loaded: ApiPhotoSession = {
  id: 's', version: 1, createdAt: '', updatedAt: '', mode: 'track', competition_name: 'C',
  sets: sets([photo('a', 'blob:a-sheet')], 'T'),
  setsTrack: sets([photo('a', 'blob:a-bucket')], 'T'),
  setsTurning: sets([photo('b', 'blob:b'), photo('c', ''), photo('gap', '', { isPlaceholder: true })]),
  candidates: { photos: [photo('d', 'blob:d')] },
};
const options = { isPrecision: false, urls: new Map([['c', 'blob:c']]) };

describe('switchSessionMode', () => {
  it('asks only for pictures that exist but have no link', () => {
    expect(photoIdsMissingUrl(loaded, 'turningpoint')).toEqual(['c']);
  });

  it('fills in the missing links and keeps the ones already there', () => {
    const next = switchSessionMode(loaded, 'turningpoint', options);
    expect(next.sets.set1.photos.map(p => p.url)).toEqual(['blob:b', 'blob:c', '']);
  });

  it('returns the same session when the mode is already active', () => {
    expect(switchSessionMode(loaded, 'track', options)).toBe(loaded);
  });

  it('gives untitled track sheets the default titles of the discipline', () => {
    const turning = { ...loaded, mode: 'turningpoint' as const, sets: loaded.setsTurning!, setsTrack: sets([]) };
    expect(switchSessionMode(turning, 'track', options).sets.set1.title).toBe('SP - TPX');
  });

  // Replaces the tests of `collectModeSwitchRevokeUrls`. Revoking a link that is
  // still on screen made photos disappear on a switch (feedback 2026-04-26 #4).
  it('releases the replaced bucket copy and nothing that is still used', () => {
    const next = switchSessionMode(loaded, 'turningpoint', options);
    expect(collectOrphanedBlobUrls(loaded, next)).toEqual(['blob:a-bucket']);
    const back = switchSessionMode(next, 'track', options);
    expect(collectOrphanedBlobUrls(next, back)).toEqual([]);
    expect(back.sets.set1.photos[0].url).toBe('blob:a-sheet');
  });
});
