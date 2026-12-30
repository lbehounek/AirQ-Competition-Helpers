/** Who still needs the file of a photo (STO-12, LPH-06, 2026-12-29), shared by both apps. */
import { describe, expect, it } from 'vitest';
import { isEditorSession, isMapSession, mapHolds, whereEditorHolds } from '@airq/shared-handoff';

const sheets = (...ids: string[]) => ({ set1: { photos: [] }, set2: { photos: ids.map(id => ({ id })) } });

describe('whereEditorHolds', () => {
  it.each([
    ['sheet', { sets: sheets('pm-1') }],
    ['sheet', { setsTrack: sheets('pm-1') }],
    ['sheet', { setsTurning: sheets('pm-1'), candidates: { photos: [{ id: 'pm-1' }] } }],
    ['candidates', { candidates: { photos: [{ id: 'pm-1' }] } }],
    // 2026-12-29: they were on a sheet, so the editor keeps them when the map lets them go.
    ['aside', { candidates: { photos: [{ id: 'pm-1', keptOff: 'track' }] } }],
    ['aside', { candidates: { photos: [{ id: 'pm-1', returnedFromSet2: true }] } }],
    ['candidates', { candidates: { photos: [{ id: 'pm-1' }, { id: 'pm-2', keptOff: 'track' }] } }],
    ['removed', { removedMapPhotos: [{ id: 'pm-1' }] }],
    [null, { sets: sheets('pm-2') }],
  ])('%s', (where, session) => { expect(whereEditorHolds(session, 'pm-1')).toBe(where); });
});

describe('sessions of the other app are not trusted', () => {
  it.each([undefined, null, 'text', [], {}, { sets: null, candidates: { photos: 'x' }, removedMapPhotos: {} }, { sets: { set1: { photos: [null, 1] } } }])(
    '%j holds nothing, is no session, and does not throw', session => {
      expect(whereEditorHolds(session, 'pm-1')).toBeNull();
      expect(mapHolds(session, 'pm-1')).toBe(false);
      expect(isMapSession(session)).toBe(false);
      expect(isEditorSession(session)).toBe(false);
    });
});

describe('mapHolds', () => {
  it('a photo on the map or without a place; not a marker that only has the same id', () => {
    expect(mapHolds({ markers: [{ id: 'x', photoId: 'pm-1' }] }, 'pm-1')).toBe(true);
    expect(mapHolds({ markers: [], noGpsPhotos: [{ photoId: 'pm-1' }] }, 'pm-1')).toBe(true);
    expect(mapHolds({ markers: [{ id: 'pm-1' }] }, 'pm-1')).toBe(false);
  });
});
