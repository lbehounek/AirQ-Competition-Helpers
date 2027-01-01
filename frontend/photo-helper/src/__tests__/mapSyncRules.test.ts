/** The rules of the sync from the map (second review of 2026-12-29), see `utils/mapSyncRules`. */
import { describe, expect, it } from 'vitest';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import {
  applyMapPicks, blockedMapMoves, rememberRemovedPhoto, returnRemovedPhotos, settlePlacement,
  type MapPickWish,
} from '../utils/mapSyncRules';
import { addFromMap, isOrderToldByNames, keptOffWhenRemovedFromTray, trayWithoutOtherKind } from '../utils/mapWaiting';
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

describe('applyMapPicks: photos waiting in Candidates (2026-12-29)', () => {
  const waiting = (id: string, extra: Partial<ApiPhoto> = {}) => photo(id, { flag: 'pick-track', ...extra });
  const tray = (s: ApiPhotoSession) => (s.candidates?.photos ?? []).map(p => p.id);
  /** Set 2 is full, pm-w waits for it, and the map takes pm-a from it. */
  const madeRoom = (extra: Partial<ApiPhoto> = {}, rest: Partial<ApiPhotoSession> = {}) => {
    const start = session({ sets: sheets([], [photo('pm-a'), ...photos(8, 'own')]), candidates: { photos: [waiting('pm-w', extra)] }, ...rest });
    const first = sync(start, [wish('pm-a', 'set2'), wish('pm-w', 'set2')]).session;
    return sync(first, [wish('pm-a', 'set1'), wish('pm-w', 'set2')]);
  };

  it('gets the room a move makes, without the keys of Candidates, also in the stored sheets', () => {
    const { session: next, moved } = madeRoom({ canvasState: makeCanvasState({ scale: 3 }) });
    expect(moved).toBe(2);
    expect(ids(next)[1].at(-1)).toBe('pm-w');
    expect(next.sets.set2.photos.at(-1)).toMatchObject({ url: 'blob:pm-w', canvasState: { scale: 3 } });
    expect(next.sets.set2.photos.at(-1)).not.toHaveProperty('flag');
    expect(tray(next)).toEqual([]);
    expect(next.setsTrack).toBe(next.sets);
  });

  it.each<[string, Partial<ApiPhoto>, Partial<ApiPhotoSession>]>([
    ['put aside by the user', { keptOff: 'track' }, {}],
    ['from precision\'s set 2', { returnedFromSet2: true }, {}],
    ['a turning point', { flag: 'pick-turning' }, { mapNotMeasured: ['pm-w'] }],
  ])('not one %s', (_what, extra, rest) => {
    const { session: next, moved } = madeRoom(extra, rest);
    expect(moved).toBe(1);
    expect(tray(next)).toEqual(['pm-w']);
  });

  it('one taken off the OTHER kind of sheet waits for this one like any other', () => {
    expect(tray(madeRoom({ keptOff: 'turningpoint' }).session)).toEqual([]);
  });

  it('gets one chance per changed wish: room made later by the user is his', () => {
    const start = session({ sets: sheets(photos(9, 'own'), photos(9, 'oth')), candidates: { photos: [waiting('pm-w')] } });
    const first = sync(start, [wish('pm-w', 'set1')]).session;
    const refused = sync(first, [wish('pm-w', 'set2')]).session;
    expect(tray(refused)).toEqual(['pm-w']);
    const room = { ...refused, sets: sheets(photos(9, 'own'), photos(5, 'oth')) };
    expect(tray(sync(room, [wish('pm-w', 'set2')]).session)).toEqual(['pm-w']);
    expect(ids(sync(room, [wish('pm-w', 'set1')]).session)[0]).not.toContain('pm-w');
  });

  it('the split is taken back: it goes where there is room', () => {
    const start = session({ sets: sheets(photos(9, 'own'), photos(2, 'oth')), candidates: { photos: [waiting('pm-w')] } });
    const first = sync(start, [wish('pm-w', 'set1')]).session;
    expect(tray(first)).toEqual(['pm-w']);
    const { session: next } = sync(first, [wish('pm-w')]);
    expect(ids(next)[1].at(-1)).toBe('pm-w');
    expect(sync(next, [wish('pm-w')]).session).toBe(next);
  });

  it('precision has nowhere to put it', () => {
    const start = session({ sets: sheets(photos(3, 'own')), candidates: { photos: [waiting('pm-w')] } });
    const first = sync(start, [wish('pm-w', 'set1')], true).session;
    expect(tray(sync(first, [wish('pm-w', 'set2')], true).session)).toEqual(['pm-w']);
  });
});

describe('removed photos', () => {
  const taken = photo('pm-x', { label: 'C', returnedFromSet2: true, canvasState: makeCanvasState({ scale: 2 }) });

  it('is remembered with its edits, without the dead link and the protection of a placed photo', () => {
    const [remembered] = rememberRemovedPhoto(session(), taken, 'pick-track', 'track').removedMapPhotos!;
    expect(remembered).toMatchObject({ id: 'pm-x', url: '', flag: 'pick-track', label: 'C', canvasState: { scale: 2 } });
    expect(remembered).not.toHaveProperty('returnedFromSet2');
  });

  it.each<[string, ApiPhotoSession, ApiPhoto]>([
    ['added in the editor', session(), photo('own')],
    ['still on a sheet of the other mode', session({ setsTurning: sheets([taken]) }), taken],
    ['no longer sent by the map', session({ mapPicks: [{ photoId: 'pm-x', sent: false }] }), taken],
  ])('is not remembered when %s', (_why, from, what) => {
    expect(rememberRemovedPhoto(from, what, 'pick-track', 'track')).toBe(from);
  });

  it('from Candidates: what the removal is about (2026-12-29)', () => {
    const turning = session({ mapNotMeasured: ['pm-x'] });
    // Taken off the track sheet and thrown away with those sheets on screen: no track photo.
    expect(keptOffWhenRemovedFromTray(turning, { ...taken, keptOff: 'track' })).toBe('track');
    // Thrown away among the turning points: no turning point either.
    expect(keptOffWhenRemovedFromTray({ ...turning, mode: 'turningpoint' }, { ...taken, keptOff: 'track' })).toBe('turningpoint');
    expect(keptOffWhenRemovedFromTray(turning, taken)).toBe('turningpoint');
    expect(keptOffWhenRemovedFromTray(session(), taken)).toBe('track');
  });

  it('is forgotten when the map stops sending it, and only then', () => {
    const removed = rememberRemovedPhoto(rememberRemovedPhoto(session(), taken, 'pick-track', 'track'), photo('pm-y'), 'pick-track', 'track');
    const kept = sync(removed, [wish('pm-x'), wish('pm-y')]);
    expect(kept.forgotten).toEqual([]);
    const less = sync(kept.session, [wish('pm-y')]);
    expect(less.forgotten).toEqual(['pm-x']);
    expect(less.session.removedMapPhotos!.map(p => p.id)).toEqual(['pm-y']);
    expect(sync(less.session, []).session).not.toHaveProperty('removedMapPhotos');
  });

  it('comes back with today\'s category, also without its picture', () => {
    const removed = rememberRemovedPhoto(rememberRemovedPhoto(session({ mapNotMeasured: ['pm-x'] }), taken, 'pick-track', 'track'), photo('pm-y'), 'pick-turning', 'turningpoint');
    const back = returnRemovedPhotos(removed, new Map([['pm-x', 'blob:new']]));
    expect(back.candidates!.photos).toMatchObject([
      { id: 'pm-x', url: 'blob:new', flag: 'pick-turning', canvasState: { scale: 2 } },
      { id: 'pm-y', url: '', flag: 'pick-track' },
    ]);
    expect(back).not.toHaveProperty('removedMapPhotos');
    expect(returnRemovedPhotos(back, new Map())).toBe(back);
  });
});

// 2026-12-30: a turning point moved by a changed split stood behind the finish and was
// printed as FP. Then `fp` was put in front of `sp`, because the alphabet has it so.
describe('addFromMap: the place of a photo the map puts on a page', () => {
  const points = new Map([['sp', 0], ['tp1', 1], ['tp2', 2], ['tp2b', 2], ['tp3', 3], ['fp', 4]]);
  const added = (onPage: string[], id: string, kind: 'track' | 'turningpoint' = 'turningpoint') =>
    addFromMap(onPage.map(p => photo(p)), photo(id), kind, points).map(p => p.id);

  it.each<[string, string[], string, string[]]>([
    ['first', ['tp1', 'fp'], 'sp', ['sp', 'tp1', 'fp']],
    ['between', ['sp', 'tp1', 'fp'], 'tp2', ['sp', 'tp1', 'tp2', 'fp']],
    ['last', ['sp', 'tp1'], 'fp', ['sp', 'tp1', 'fp']],
    ['on an empty page', [], 'tp1', ['tp1']],
    ['next to the other photo of the same point', ['tp1', 'tp2', 'fp'], 'tp2b', ['tp1', 'tp2', 'tp2b', 'fp']],
    ['before a later one when a point between has no photo', ['sp', 'fp'], 'tp3', ['sp', 'tp3', 'fp']],
    ['before the finish added from the computer', ['sp', 'tp1', 'own'], 'tp2', ['sp', 'tp1', 'tp2', 'own']],
    ['behind a point added from the computer', ['sp', 'tp1', 'own'], 'tp3', ['sp', 'tp1', 'own', 'tp3']],
    ['at its number, with a photo of the user after it', ['sp', 'own', 'fp', 'own2'], 'tp1', ['sp', 'tp1', 'own', 'fp', 'own2']],
    ['behind a photo of the user before the first known one', ['own', 'tp1'], 'sp', ['own', 'sp', 'tp1']],
    ['ahead of a photo that can be the point between', ['own', 'tp2'], 'sp', ['sp', 'own', 'tp2']],
    ['at the end once the user has sorted the page', ['fp', 'sp', 'tp1'], 'tp2', ['fp', 'sp', 'tp1', 'tp2']],
    ['at the end when its name does not say the point', ['sp', 'fp'], 'own', ['sp', 'fp', 'own']],
    ['at the end when no other name says it', ['own', 'own2'], 'tp1', ['own', 'own2', 'tp1']],
  ])('%s', (_where, onPage, id, expected) => expect(added(onPage, id)).toEqual(expected));

  it('a track photo goes to the end: the map labels it', () => {
    expect(added(['sp', 'fp'], 'tp1', 'track')).toEqual(['sp', 'fp', 'tp1']);
  });
});

describe('the point the name of a turning point says (2026-12-30)', () => {
  it('a page the user has put in the order of the route takes the next photo at its place', () => {
    // It came as `fp tp3` from an older version, and sorting it used to switch the rule off.
    const names = [['sp', 0], ['tp2', 2], ['tp3', 3], ['fp', 4]] as const;
    const wishes = (split: number) => names.map(([id, point]): MapPickWish =>
      ({ photoId: `pm-${id}`, set: point < split ? 'set1' : 'set2', point }));
    const pages = { set1: { title: '', photos: [photo('pm-sp'), photo('pm-tp2')] }, set2: { title: '', photos: [photo('pm-tp3'), photo('pm-fp')] } };
    const before = sync(session({ mode: 'turningpoint', sets: pages, mapNotMeasured: names.map(([id]) => `pm-${id}`) }), wishes(3)).session;
    const { sets, mapPicks } = sync(before, wishes(2)).session;
    expect(sets.set2.photos.map(p => p.id)).toEqual(['pm-tp2', 'pm-tp3', 'pm-fp']);
    expect(mapPicks!.map(m => m.point)).toEqual([0, 2, 3, 4]);
  });

  it('is told only when every name says it and the pages follow it', () => {
    const points = new Map([['sp', 0], ['tp1', 1], ['fp', 2]]);
    const told = (set1: string[], set2: string[] = []) =>
      isOrderToldByNames({ set1: { title: '', photos: set1.map(p => photo(p)) }, set2: { title: '', photos: set2.map(p => photo(p)) } }, points);
    expect([told(['sp', 'tp1'], ['fp']), told(['sp', 'fp'], ['tp1']), told(['sp', 'own', 'fp'])]).toEqual([true, false, false]);
  });
});

// 2026-12-30: after the track PDF the finish that waited for its own was offered for deletion.
it('trayWithoutOtherKind leaves out what the map means for the other kind, whoever put it aside', () => {
  const tray = [
    photo('own', { flag: 'pick-turning' }), photo('pm-track', { flag: 'pick-track' }), photo('pm-none', { flag: 'neutral' }),
    photo('pm-turning', { flag: 'pick-turning' }), photo('pm-aside', { flag: 'pick-turning', keptOff: 'turningpoint' }),
  ];
  const left = (kind: 'track' | 'turningpoint') => trayWithoutOtherKind(session({ candidates: { photos: tray } }), kind).map(p => p.id);
  expect(left('track')).toEqual(['own', 'pm-track', 'pm-none']);
  expect(left('turningpoint')).toEqual(['own', 'pm-none', 'pm-turning', 'pm-aside']);
});
