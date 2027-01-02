/** Photos going from Candidates to the sheets by themselves (2026-12-31). */
import { describe, expect, it } from 'vitest';
import type { ApiPhoto, ApiPhotoSession, MapPickMemory } from '../types/api';
import { byCaptureTime, movePhotosToOtherKind, placeAllFromTray } from '../utils/placeFromTray';
import { makeCanvasState, makeEmptySession } from './support/testHelpers';

const photo = (id: string, more: Partial<ApiPhoto> = {}): ApiPhoto =>
  ({ id, sessionId: 's', url: `blob:${id}`, filename: `${id}.jpg`, label: '', canvasState: makeCanvasState(), flag: 'neutral', ...more });
const many = (prefix: string, count: number, more: Partial<ApiPhoto> = {}) =>
  Array.from({ length: count }, (_, i) => photo(`${prefix}${i}`, more));

const session = (sheet: ApiPhoto[], tray: ApiPhoto[], more: Partial<ApiPhotoSession> = {}): ApiPhotoSession => {
  const base = makeEmptySession('x');
  return { ...base, sets: { ...base.sets, set1: { title: 'SP - TPX', photos: sheet } }, candidates: { photos: tray }, ...more };
};
const ids = (photos: readonly ApiPhoto[] | undefined) => (photos ?? []).map(p => p.id);
const pick = (photoId: string, wanted?: 'set1' | 'set2'): MapPickMemory => ({ photoId, sent: true, ...(wanted ? { wanted } : {}) });

describe('order of the photos', () => {
  it('by the time they were taken, then by name with numbers as numbers', () => {
    const times = new Map([['late', '2026:05:01 11:00:00.'], ['early', '2026:05:01 09:00:00.'], ['burst2', '2026:05:01 10:00:00.70'], ['burst1', '2026:05:01 10:00:00.10']]);
    const photos = ['IMG_10', 'late', 'IMG_9', 'burst2', 'early', 'burst1'].map(id => photo(id));
    expect(ids([...photos].sort(byCaptureTime(times)))).toEqual(['early', 'burst1', 'burst2', 'late', 'IMG_9', 'IMG_10']);
  });
});

describe('all at once', () => {
  it('in ultralights puts turning points without a time in the order of their names: VBT, OB, KBT', () => {
    const tray = ['kbt', 'ob10', 'ob4', 'vbt'].map(id => photo(id));
    const placed = (laaRules: boolean, mode: 'track' | 'turningpoint') =>
      ids(placeAllFromTray(session([], tray, { mode }), new Map(), false, mode, laaRules).session.sets.set1.photos);
    expect(placed(true, 'turningpoint')).toEqual(['vbt', 'ob4', 'ob10', 'kbt']);
    expect(placed(false, 'turningpoint')).toEqual(['kbt', 'ob4', 'ob10', 'vbt']);
    expect(placed(true, 'track')).toEqual(['kbt', 'ob4', 'ob10', 'vbt']);
  });

  it('fills the free cells of both sheets behind the photos that are there', () => {
    const result = placeAllFromTray(session(many('s', 7), many('t', 13)), new Map([['t12', '2026:01:01 00:00:00.']]), false);
    expect(result).toMatchObject({ placed: 11, left: 2, withoutTime: 10 });
    expect(ids(result.session.sets.set1.photos).slice(7)).toEqual(['t12', 't0']);
    expect(ids(result.session.sets.set2.photos)).toEqual(['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9']);
    expect(ids(result.session.candidates?.photos)).toEqual(['t10', 't11']);
    // The stored sheets of the mode as well, or a change of the mode would undo it.
    expect(result.session.setsTrack).toBe(result.session.sets);
    expect(result.session.sets.set1.photos[7]).not.toHaveProperty('flag');
  });

  it('precision has one sheet', () => {
    const result = placeAllFromTray(session([], many('t', 12)), new Map(), true);
    expect(result).toMatchObject({ placed: 9, left: 3 });
    expect(result.session.sets.set2.photos).toEqual([]);
  });

  it('leaves out rejected photos and those the map means for the other kind', () => {
    const tray = [photo('a'), photo('no', { flag: 'reject' }), photo('pm-t', { flag: 'pick-turning' }), photo('pm-r', { flag: 'pick-track' })];
    const result = placeAllFromTray(session([], tray), new Map(), false);
    expect(ids(result.session.sets.set1.photos)).toEqual(['a', 'pm-r']);
    expect(ids(result.session.candidates?.photos)).toEqual(['no', 'pm-t']);
    expect(result.left).toBe(0);
  });

  it('photos taken off a sheet before give way to the others, and still lie by time', () => {
    const times = new Map([['back', '2026:01:01 08:00:00.'], ['new1', '2026:01:01 09:00:00.'], ['new2', '2026:01:01 07:00:00.']]);
    const tray = [photo('back', { flag: 'pick' }), photo('new1'), photo('new2')];
    const full = placeAllFromTray(session(many('s', 7), tray), times, true);
    expect(ids(full.session.sets.set1.photos).slice(7)).toEqual(['new2', 'new1']);
    const room = placeAllFromTray(session([], tray), times, true);
    expect(ids(room.session.sets.set1.photos)).toEqual(['new2', 'back', 'new1']);
  });

  it('keeps to the split on the map, and answers its wish', () => {
    const tray = [photo('pm-a', { flag: 'pick-track' }), photo('pm-b', { flag: 'pick-track' })];
    const { session: next } = placeAllFromTray(session([], tray, { mapPicks: [pick('pm-a', 'set2'), pick('pm-b', 'set1')] }), new Map(), false);
    expect([ids(next.sets.set1.photos), ids(next.sets.set2.photos)]).toEqual([['pm-b'], ['pm-a']]);
    expect(next.mapPicks).toMatchObject([{ applied: 'set2' }, { applied: 'set1' }]);
  });

  it('is no edit when nothing fits', () => {
    const full = session(many('s', 9), many('t', 1));
    expect(placeAllFromTray(full, new Map(), true)).toMatchObject({ session: full, placed: 0, left: 1 });
  });
});

describe('one photo to the sheets of the other kind', () => {
  it('lands there while the screen stays', () => {
    const start = session(many('s', 1), [photo('a', { flag: 'pick' })]);
    const { session: next, ...counts } = movePhotosToOtherKind(start, ['a'], false);
    expect(counts).toEqual({ moved: 1, left: 0, leftIds: [], already: 0 });
    expect(next.mode).toBe('track');
    expect(next.sets).toBe(start.sets);
    expect(ids(next.setsTurning?.set1.photos)).toEqual(['a']);
    expect(next.setsTurning?.set1.photos[0]).toMatchObject({ url: 'blob:a' });
    expect(next.candidates?.photos).toEqual([]);
  });

  it('goes to the second page when the first is full, and nowhere when both are', () => {
    const pages = (second: number) => ({ set1: { title: '', photos: many('x', 10) }, set2: { title: '', photos: many('y', second) } });
    const start = session([], [photo('a')], { setsTurning: pages(3) });
    expect(ids(movePhotosToOtherKind(start, ['a'], false).session.setsTurning?.set2.photos)).toContain('a');
    const full = session([], [photo('a')], { setsTurning: pages(10) });
    expect(movePhotosToOtherKind(full, ['a'], false)).toEqual({ session: full, moved: 0, left: 1, leftIds: ['a'], already: 0 });
  });

  it('works back from the turning points too', () => {
    const start = session([], [photo('a')], { mode: 'turningpoint', setsTrack: undefined });
    expect(ids(movePhotosToOtherKind(start, ['a'], false).session.setsTrack?.set1.photos)).toEqual(['a']);
  });
});
