// The letters of the map on the photos of the editor. Regression of UX-02 (review
// of 2026-12-29): a letter changed on the map never reached a photo that already
// was on a sheet, so the sheet and the answer sheet of the judges disagreed.

import { describe, it, expect } from 'vitest';
import type { MapPicksFile } from '@airq/shared-handoff';
import { applyMapLabels, readMapLabels } from '../utils/applyMapLabels';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { makeCanvasState } from './support/testHelpers';

const photo = (id: string, label = '', over: Partial<ApiPhoto> = {}): ApiPhoto => ({
  id, sessionId: 's', url: `blob:${id}`, filename: `${id}.jpg`, label, canvasState: makeCanvasState(), ...over,
});
const sheets = (set1: ApiPhoto[], set2: ApiPhoto[] = []) => ({
  set1: { title: 'one', photos: set1 }, set2: { title: 'two', photos: set2 },
});
const session = (over: Partial<ApiPhotoSession>): ApiPhotoSession => ({
  id: 's', version: 1, createdAt: '', updatedAt: '', mode: 'track', competition_name: 'c', sets: sheets([]), ...over,
});
/** A map-picks.json giving these letters to picks, and to photos outside them. */
const file = (picks: Record<string, string | undefined>, otherLabels?: Record<string, string>): MapPicksFile => ({
  version: 1, updatedAt: 'now',
  picks: Object.entries(picks).map(([photoId, label]) => ({
    photoId, filename: `${photoId}.jpg`, flag: 'pick-track', ...(label ? { label } : {}),
  })),
  ...(otherLabels ? { otherLabels } : {}),
});
const apply = (s: ApiPhotoSession, f: MapPicksFile) => applyMapLabels(s, readMapLabels(f));
const labels = (photos: readonly ApiPhoto[]) => photos.map(p => `${p.id}=${p.label}`);

describe('applyMapLabels', () => {
  it('UX-02 2026-12-29: a swap reaches both placed photos in one step, without moving or editing them', () => {
    const edited = photo('pm-1', 'A', { canvasState: makeCanvasState({ brightness: 30, scale: 2 }) });
    const before = session({ sets: sheets([edited, photo('own')], [photo('pm-2', 'B')]) });
    const after = apply(before, file({ 'pm-1': 'B', 'pm-2': 'A' }));
    expect(labels(after.sets.set1.photos)).toEqual(['pm-1=B', 'own=']);
    expect(labels(after.sets.set2.photos)).toEqual(['pm-2=A']);
    expect(after.sets.set1.photos[0]).toEqual({ ...edited, label: 'B' });
    // Not even a new object for a photo the map does not know.
    expect(after.sets.set1.photos[1]).toBe(before.sets.set1.photos[1]);
    expect(after.sets.set1.title).toBe('one');
    expect(before.sets.set1.photos[0].label).toBe('A');
  });

  it('UX-02 2026-12-29: reaches the sheets of the other mode, the stored copy and the tray', () => {
    const after = apply(session({
      sets: sheets([photo('pm-1', 'A')]),
      setsTrack: sheets([photo('pm-1', 'A')]),
      setsTurning: sheets([], [photo('pm-2', 'B')]),
      candidates: { photos: [photo('pm-3', 'C', { flag: 'pick-track' })] },
    }), file({ 'pm-1': 'D', 'pm-2': 'E', 'pm-3': 'F' }));
    expect(labels(after.setsTrack!.set1.photos)).toEqual(['pm-1=D']);
    expect(labels(after.setsTurning!.set2.photos)).toEqual(['pm-2=E']);
    expect(after.candidates!.photos).toEqual([photo('pm-3', 'F', { flag: 'pick-track' })]);
  });

  it('UX-02 2026-12-29: the map wins over a newer time stored by an older version', () => {
    // The old editor stamped the moment it COPIED a letter, which was later than the
    // next change on the map; a comparison of times would keep the wrong letter.
    const old = { ...photo('pm-1', 'A'), labelUpdatedAt: '2999-01-01T00:00:00Z' };
    expect(labels(apply(session({ sets: sheets([old]) }), file({ 'pm-1': 'B' })).sets.set1.photos)).toEqual(['pm-1=B']);
  });

  it('a cleared letter is cleared', () => {
    expect(labels(apply(session({ sets: sheets([photo('pm-1', 'A')]) }), file({ 'pm-1': undefined })).sets.set1.photos))
      .toEqual(['pm-1=']);
  });

  it('UX-N03 2026-12-29: a photo rejected on the map loses its letter although it stays on the sheet', () => {
    // It is missing in the file. The new holder of the letter is there.
    const before = session({ sets: sheets([photo('pm-rejected', 'A'), photo('pm-new'), photo('pm-neutral', 'C')]) });
    const after = apply(before, file({ 'pm-new': 'A' }, { 'pm-neutral': 'C' }));
    expect(labels(after.sets.set1.photos)).toEqual(['pm-rejected=', 'pm-new=A', 'pm-neutral=C']);
    // A file from before that field says nothing about missing photos: keep.
    expect(labels(apply(before, file({ 'pm-new': 'B' })).sets.set1.photos)).toEqual(['pm-rejected=A', 'pm-new=B', 'pm-neutral=C']);
  });

  it('a damaged row does not clear the letter of its photo', () => {
    const damaged = file({ 'pm-2': 'B' }, {});
    (damaged.picks as unknown[]).push({ photoId: 'pm-1', label: 'A' }, null, 'x');
    const after = apply(session({ sets: sheets([photo('pm-1', 'A'), photo('pm-2')]) }), damaged);
    expect(labels(after.sets.set1.photos)).toEqual(['pm-1=A', 'pm-2=B']);
  });

  it('remembers the letters in use on the map, also of photos the editor does not have', () => {
    expect(apply(session({}), file({ 'pm-1': 'D', 'pm-2': undefined }, { 'pm-9': 'B' })).mapLabels).toEqual(['B', 'D']);
  });

  it('letters of plain markers 2026-12-29: remembers them apart from those of photos', () => {
    const withMarkers = { ...file({ 'pm-1': 'D' }, {}), markerLabels: ['C', 'A'] };
    const after = apply(session({}), withMarkers);
    expect(after).toMatchObject({ mapLabels: ['D'], mapMarkerLabels: ['A', 'C'] });
    expect(apply(after, withMarkers)).toBe(after);
    // Removed on the map; and a file of an older version, which does not know them.
    expect(apply(after, { ...withMarkers, markerLabels: [] }).mapMarkerLabels).toEqual([]);
    expect(apply(after, file({ 'pm-1': 'E' }, {})).mapMarkerLabels).toEqual(['A', 'C']);
  });

  it('re-categorised photo 2026-12-29: remembers which photos the map does not measure', () => {
    const turned = file({ 'pm-1': 'A', 'pm-2': 'B' }, { 'pm-neutral': 'C' });
    turned.picks[0].flag = 'pick-turning';
    const before = session({ sets: sheets([photo('pm-1', 'A')]) });
    const after = apply(before, turned);
    expect(after.mapNotMeasured).toEqual(['pm-1']);
    expect(apply(after, turned)).toBe(after);
    turned.picks[0].flag = 'pick-track';
    expect(apply(after, turned).mapNotMeasured).toEqual([]);
  });

  // User feedback 2026-05-17: `DSC_0123.JPG` renamed to `TP1` on the map after the first
  // send kept its old name here. Fixed then for Candidates only, on the sheets 2026-12-30.
  it('takes over a new name wherever the photo is, and leaves photos the map does not send', () => {
    const f = file({ 'pm-1': undefined, 'pm-2': undefined, 'pm-3': undefined }, {});
    f.picks.forEach((pick, i) => { pick.filename = `TP${i + 1}`; });
    const after = apply(session({
      sets: sheets([photo('pm-1'), photo('own')], [photo('pm-9')]),
      setsTurning: sheets([photo('pm-1')]),
      candidates: { photos: [photo('pm-2')] },
      removedMapPhotos: [photo('pm-3')],
    }), f);
    const names = (photos: readonly ApiPhoto[] | undefined) => photos?.map(p => p.filename);
    expect(names(after.sets.set1.photos)).toEqual(['TP1', 'own.jpg']);
    expect(names(after.sets.set2.photos)).toEqual(['pm-9.jpg']);
    expect(names(after.setsTurning?.set1.photos)).toEqual(['TP1']);
    expect(names(after.candidates?.photos)).toEqual(['TP2']);
    expect(names(after.removedMapPhotos)).toEqual(['TP3']);
    expect(apply(after, f)).toBe(after);
  });

  it('returns the same session when nothing differs, so nothing is saved', () => {
    const f = file({ 'pm-1': 'A' }, { 'pm-9': 'B' });
    const once = apply(session({ sets: sheets([photo('pm-1', 'A'), photo('own')]), candidates: { photos: [] } }), f);
    expect(apply(once, f)).toBe(once);
    const noLetters = session({ sets: sheets([photo('pm-1')]) });
    expect(apply(noLetters, file({ 'pm-1': undefined }, {}))).toBe(noLetters);
  });
});
