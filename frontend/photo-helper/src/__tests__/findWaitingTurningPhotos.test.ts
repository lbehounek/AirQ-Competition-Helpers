import { describe, it, expect } from 'vitest';
import type { ApiPhoto, ApiPhotoSession, CandidateFlag } from '../types/api';
import { findWaitingTurningPhotos } from '../utils/findWaitingTurningPhotos';
import { makeCanvasState } from './support/testHelpers';

// LPH-25 (2026-12-29): the tenth turning point sent by the map waited in the tray
// without a word and the ninth was printed as FP.

const photo = (id: string, flag?: CandidateFlag): ApiPhoto => ({
  id, sessionId: 's', url: '', label: '', filename: `${id}.jpg`, canvasState: makeCanvasState(), ...(flag ? { flag } : {}),
});
const sheets = (count1: number, count2 = 0): ApiPhotoSession['sets'] => ({
  set1: { title: '', photos: Array.from({ length: count1 }, (_, i) => photo(`a${i}`)) },
  set2: { title: '', photos: Array.from({ length: count2 }, (_, i) => photo(`b${i}`)) },
});
const waiting = { photos: [photo('pm-1', 'pick-turning')] };

describe('findWaitingTurningPhotos', () => {
  it('counts only map photos marked as turning points', () => {
    const candidates = {
      photos: [
        photo('pm-1', 'pick-turning'), photo('pm-2', 'pick-track'), photo('pm-3', 'neutral'), photo('pm-4'),
        photo('own', 'pick-turning'), photo('own2', 'pick'),
      ],
    };
    expect(findWaitingTurningPhotos({ mode: 'turningpoint', sets: sheets(9), candidates }, true).ids).toEqual(['pm-1']);
  });

  it('nothing waits in a session without a tray', () => {
    expect(findWaitingTurningPhotos({ mode: 'track', sets: sheets(9) }, true)).toEqual({ ids: [], onTrackSheets: [], removed: [], unmarked: [], unreadable: [], pageFull: false, limit: 9 });
  });

  it.each(['track', 'turningpoint'] as const)('2026-12-29: finds those on a track sheet, %s mode', (mode) => {
    // a0 became a turning point on the map after it was placed; b0 lies on set 2.
    const track = sheets(2, 1);
    const session = mode === 'track'
      ? { mode, sets: track, setsTurning: sheets(0), mapNotMeasured: ['a0', 'b0', 'pm-far'] }
      : { mode, sets: sheets(0), setsTrack: track, mapNotMeasured: ['a0', 'b0', 'pm-far'] };
    expect(findWaitingTurningPhotos(session, false).onTrackSheets).toEqual(['a0', 'b0']);
    // Precision does not print set 2.
    expect(findWaitingTurningPhotos(session, true).onTrackSheets).toEqual(['a0']);
  });

  it('2026-12-29: finds those on the turning-point sheet that are turning points on the map no more', () => {
    const page = (...ids: string[]) => ({ title: '', photos: ids.map(id => ({ id })) as ApiPhotoSession['sets']['set1']['photos'] });
    const sets = { set1: page('pm-0', 'pm-1', 'own'), set2: page('pm-2') };
    const known = { mode: 'turningpoint' as const, sets };
    expect(findWaitingTurningPhotos({ ...known, mapNotMeasured: ['pm-0'] }, false).unmarked).toEqual(['pm-1', 'pm-2']);
    expect(findWaitingTurningPhotos({ ...known, mapNotMeasured: ['pm-0'] }, true).unmarked).toEqual(['pm-1']);
    // Nobody has read the map yet, so nobody knows.
    expect(findWaitingTurningPhotos({ mode: 'turningpoint', sets }, false).unmarked).toEqual([]);
  });

  it.each(['track', 'turningpoint'] as const)('2026-12-30: finds those the map sends whose picture could not be read, %s mode', (mode) => {
    const session = {
      mode, sets: sheets(2), setsTrack: sheets(0), setsTurning: sheets(1), candidates: waiting,
      removedMapPhotos: [{ ...photo('pm-removed'), keptOff: 'turningpoint' as const }],
      mapNotMeasured: ['a0', 'pm-1', 'pm-lost', 'pm-removed'],
      mapPicks: ['a0', 'pm-1', 'pm-lost', 'pm-removed', 'pm-track'].map(photoId => ({ photoId, sent: true, filename: `${photoId}.JPG` })),
    };
    expect(findWaitingTurningPhotos(session, false).unreadable).toEqual([{ id: 'pm-lost', filename: 'pm-lost.JPG' }]);
    expect(findWaitingTurningPhotos({ ...session, mapPicks: undefined }, false).unreadable).toEqual([]);
  });

  it('2026-12-29: finds those the user removed as TRACK photos, not those he removed as turning points', () => {
    const removedMapPhotos = [
      { ...photo('pm-1'), keptOff: 'track' as const }, { ...photo('pm-2'), keptOff: 'turningpoint' as const }, { ...photo('pm-3'), keptOff: 'track' as const },
    ];
    expect(findWaitingTurningPhotos({ mode: 'turningpoint', sets: sheets(3), removedMapPhotos, mapNotMeasured: ['pm-1', 'pm-2'] }, true).removed).toEqual(['pm-1']);
  });

  it.each<[string, boolean, ApiPhotoSession['sets'], boolean]>([
    ['precision, 8', true, sheets(8), false],
    ['precision, 9', true, sheets(9), true],
    ['precision, only the hidden set 2 is full', true, sheets(3, 10), false],
    ['rally, 9', false, sheets(9), false],
    ['rally, one page of two full', false, sheets(3, 10), true],
  ])('%s: is a page full?', (_name, isPrecision, sets, pageFull) => {
    const result = { ids: ['pm-1'], onTrackSheets: [], removed: [], unmarked: [], unreadable: [], pageFull, limit: isPrecision ? 9 : 10 };
    expect(findWaitingTurningPhotos({ mode: 'turningpoint', sets, candidates: waiting }, isPrecision)).toEqual(result);
    // The same while the user looks at track photos, whose sheets do not count.
    expect(findWaitingTurningPhotos({ mode: 'track', sets: sheets(10, 10), setsTurning: sets, candidates: waiting }, isPrecision)).toEqual(result);
  });
});
