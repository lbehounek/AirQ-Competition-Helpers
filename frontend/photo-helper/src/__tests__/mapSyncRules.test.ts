/** The rules of the sync from the map (second review of 2026-12-29), see `utils/mapSyncRules`. */
import { describe, expect, it } from 'vitest';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import {
  applyMapPicks, blockedMapMoves, rememberRemovedPhoto, returnRemovedPhotos, settlePlacement,
  type MapPickWish,
} from '../utils/mapSyncRules';
import { makeCanvasState } from './support/testHelpers';

const photo = (id: string, extra: Partial<ApiPhoto> = {}): ApiPhoto =>
  ({ id, sessionId: 's', url: `blob:${id}`, filename: `${id}.jpg`, label: '', canvasState: makeCanvasState(), ...extra });
const photos = (count: number, prefix: string) => Array.from({ length: count }, (_, i) => photo(`${prefix}${i}`));
const sheets = (set1: ApiPhoto[] = [], set2: ApiPhoto[] = []) => ({ set1: { title: '', photos: set1 }, set2: { title: '', photos: set2 } });

/** A session with these photos on the sheets of `mode`. */
const session = (extra: Partial<ApiPhotoSession> = {}): ApiPhotoSession => ({
  id: 's', version: 1, createdAt: '', updatedAt: '', mode: 'track', competition_name: '', sets: sheets(), ...extra,
});
const ids = (s: ApiPhotoSession) => [s.sets.set1.photos.map(p => p.id), s.sets.set2.photos.map(p => p.id)];
const wish = (photoId: string, set?: 'set1' | 'set2'): MapPickWish => ({ photoId, ...(set ? { set } : {}) });
/** One sync that sends exactly these wishes. */
const sync = (s: ApiPhotoSession, wishes: MapPickWish[], isPrecision = false) =>
  applyMapPicks(s, wishes, new Set(wishes.map(w => w.photoId)), isPrecision);

describe('applyMapPicks: placed photos', () => {
  const placed = () => session({ sets: sheets([photo('pm-a'), photo('pm-x', { label: 'C', canvasState: makeCanvasState({ brightness: 7 }) })], [photo('pm-b')]) });

  it('the first sync takes the present state as applied, whatever the map wants', () => {
    const { session: next, moved } = sync(placed(), [wish('pm-a', 'set1'), wish('pm-x', 'set2'), wish('pm-b', 'set1')]);
    expect(moved).toBe(0);
    expect(ids(next)).toEqual([['pm-a', 'pm-x'], ['pm-b']]);
  });

  it('a changed wish moves the photo with its edits, also in the stored sheets of the mode', () => {
    const first = sync(placed(), [wish('pm-x', 'set1')]).session;
    const { session: next, moved } = sync(first, [wish('pm-x', 'set2')]);
    expect(moved).toBe(1);
    expect(ids(next)).toEqual([['pm-a'], ['pm-b', 'pm-x']]);
    expect(next.sets.set2.photos[1]).toMatchObject({ label: 'C', canvasState: { brightness: 7 } });
    expect(next.setsTrack).toBe(next.sets);
    // The next sync says the same: nothing to do, and nothing to store.
    expect(sync(next, [wish('pm-x', 'set2')]).session).toBe(next);
  });

  it('a wish that went away and came back the same is no change', () => {
    let s = sync(placed(), [wish('pm-x', 'set2')]).session;
    s = sync(s, [wish('pm-x')]).session;
    s = sync(s, []).session;
    expect(ids(sync(s, [wish('pm-x', 'set2')]).session)[0]).toContain('pm-x');
    expect(ids(sync(s, [wish('pm-x', 'set1')]).session)[0]).toContain('pm-x');
  });

  it.each([['photos', [] as ApiPhoto[]], ['"no photo" cells', [photo('placeholder-1', { isPlaceholder: true, url: '' })]]])(
    'stays on its sheet when the wanted one is full of %s, and is reported', (_what, cells) => {
      const full = [...photos(9 - cells.length, 'own'), ...cells];
      const first = sync(session({ sets: sheets([photo('pm-x')], full) }), [wish('pm-x', 'set1')]).session;
      const { session: next, moved } = sync(first, [wish('pm-x', 'set2')]);
      expect(moved).toBe(0);
      expect(ids(next)[0]).toEqual(['pm-x']);
      expect(next.candidates).toBeUndefined();
      expect(blockedMapMoves(next, false).map(p => p.id)).toEqual(['pm-x']);
      expect(blockedMapMoves(settlePlacement(next, ['pm-x']), false)).toEqual([]);

      // Room appears: not reported any more, and the next sync moves it.
      const room = { ...next, sets: sheets(next.sets.set1.photos, full.slice(1)) };
      expect(blockedMapMoves(room, false)).toEqual([]);
      expect(ids(sync(room, [wish('pm-x', 'set2')]).session)[1]).toContain('pm-x');
    });

  it('one photo leaving a full sheet makes room for another, whatever the order of the picks', () => {
    const start = session({ sets: sheets([photo('pm-x'), ...photos(3, 'own')], [photo('pm-y'), ...photos(8, 'oth')]) });
    const first = sync(start, [wish('pm-x', 'set1'), wish('pm-y', 'set2')]).session;
    const { session: next, moved } = sync(first, [wish('pm-x', 'set2'), wish('pm-y', 'set1')]);
    expect(moved).toBe(2);
    expect(ids(next)[0]).toContain('pm-y');
    expect(ids(next)[1]).toContain('pm-x');
  });

  it('sheets that are not on screen wait until they are', () => {
    const setsTurning = sheets([photo('pm-t', { url: '' })]);
    const first = sync(session({ setsTurning, mapNotMeasured: ['pm-t'] }), [wish('pm-t', 'set1')]).session;
    const hidden = sync(first, [wish('pm-t', 'set2')]);
    expect(hidden.moved).toBe(0);
    expect(hidden.session.setsTurning).toBe(setsTurning);
    const shown: ApiPhotoSession = { ...hidden.session, mode: 'turningpoint', sets: setsTurning };
    expect(ids(sync(shown, [wish('pm-t', 'set2')]).session)).toEqual([[], ['pm-t']]);
  });

  it('a photo on a sheet of the other kind does not follow the split of its new kind', () => {
    const first = sync(placed(), [wish('pm-x', 'set1')]).session;
    // It is a turning point on the map now, and "page 2" is about those pages.
    const { session: next } = sync({ ...first, mapNotMeasured: ['pm-x'] }, [wish('pm-x', 'set2')]);
    expect(ids(next)[0]).toContain('pm-x');
    expect(blockedMapMoves(next, false)).toEqual([]);
  });

  it('precision moves nothing; changed to rally later, it follows the wish it could not', () => {
    const first = sync(session({ sets: sheets([photo('pm-x')]) }), [wish('pm-x', 'set1')], true).session;
    const { session: next, moved } = sync(first, [wish('pm-x', 'set2')], true);
    expect(moved).toBe(0);
    expect(ids(next)).toEqual([['pm-x'], []]);
    expect(blockedMapMoves(next, true)).toEqual([]);
    expect(ids(sync(next, [wish('pm-x', 'set2')]).session)).toEqual([[], ['pm-x']]);
  });

  it('a split chosen for the first time moves photos that had none', () => {
    const first = sync(placed(), [wish('pm-x')]).session;
    expect(ids(sync(first, [wish('pm-x', 'set2')]).session)).toEqual([['pm-a'], ['pm-b', 'pm-x']]);
  });

  it('a photo in Candidates counts as answered: from there only the user places it', () => {
    const first = sync(session({ candidates: { photos: [photo('pm-x')] } }), [wish('pm-x', 'set1')]).session;
    const byHand = { ...first, candidates: { photos: [] }, sets: sheets([], [photo('pm-x')]) };
    expect(ids(sync(byHand, [wish('pm-x', 'set1')]).session)[1]).toEqual(['pm-x']);
  });

  it('a damaged row keeps the memory and moves nothing', () => {
    const first = sync(placed(), [wish('pm-x', 'set1')]).session;
    const damaged = applyMapPicks(first, [], new Set(['pm-x']), false).session;
    expect(damaged.mapPicks).toContainEqual({ photoId: 'pm-x', sent: true, wanted: 'set1', applied: 'set1' });
  });
});

describe('removed photos', () => {
  const taken = photo('pm-x', { label: 'C', returnedFromSet2: true, canvasState: makeCanvasState({ scale: 2 }) });

  it('is remembered with its edits, without the dead link and the protection of a placed photo', () => {
    const [remembered] = rememberRemovedPhoto(session(), taken, 'pick-track').removedMapPhotos!;
    expect(remembered).toMatchObject({ id: 'pm-x', url: '', flag: 'pick-track', label: 'C', canvasState: { scale: 2 } });
    expect(remembered).not.toHaveProperty('returnedFromSet2');
  });

  it.each<[string, ApiPhotoSession, ApiPhoto]>([
    ['added in the editor', session(), photo('own')],
    ['still on a sheet of the other mode', session({ setsTurning: sheets([taken]) }), taken],
    ['no longer sent by the map', session({ mapPicks: [{ photoId: 'pm-x', sent: false }] }), taken],
  ])('is not remembered when %s', (_why, from, what) => {
    expect(rememberRemovedPhoto(from, what, 'pick-track')).toBe(from);
  });

  it('is forgotten when the map stops sending it, and only then', () => {
    const removed = rememberRemovedPhoto(rememberRemovedPhoto(session(), taken, 'pick-track'), photo('pm-y'), 'pick-track');
    const kept = sync(removed, [wish('pm-x'), wish('pm-y')]);
    expect(kept.forgotten).toEqual([]);
    const less = sync(kept.session, [wish('pm-y')]);
    expect(less.forgotten).toEqual(['pm-x']);
    expect(less.session.removedMapPhotos!.map(p => p.id)).toEqual(['pm-y']);
    expect(sync(less.session, []).session).not.toHaveProperty('removedMapPhotos');
  });

  it('comes back with today\'s category, also without its picture', () => {
    const removed = rememberRemovedPhoto(rememberRemovedPhoto(session({ mapNotMeasured: ['pm-x'] }), taken, 'pick-track'), photo('pm-y'), 'pick-turning');
    const back = returnRemovedPhotos(removed, new Map([['pm-x', 'blob:new']]));
    expect(back.candidates!.photos).toMatchObject([
      { id: 'pm-x', url: 'blob:new', flag: 'pick-turning', canvasState: { scale: 2 } },
      { id: 'pm-y', url: '', flag: 'pick-track' },
    ]);
    expect(back).not.toHaveProperty('removedMapPhotos');
    expect(returnRemovedPhotos(back, new Map())).toBe(back);
  });
});
