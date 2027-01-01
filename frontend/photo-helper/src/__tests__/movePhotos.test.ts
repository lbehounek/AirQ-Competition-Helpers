/** Moves of one or several photos between the sheets and the unplaced ones (2026-12-31). */
import { describe, expect, it } from 'vitest';
import type { ApiPhoto, ApiPhotoSession, MapPickMemory } from '../types/api';
import { movePhotosToSheet, swapPhotos, takeOffSheets } from '../utils/movePhotos';
import { movePhotosToOtherKind, placeAllFromTray } from '../utils/placeFromTray';
import { computeSheetLabels } from '../utils/sheetLabels';
import { makeCanvasState, makeEmptySession } from './support/testHelpers';

const photo = (id: string, more: Partial<ApiPhoto> = {}): ApiPhoto =>
  ({ id, sessionId: 's', url: `blob:${id}`, filename: `${id}.jpg`, label: '', canvasState: makeCanvasState(), ...more });
const many = (...ids: string[]) => ids.map(id => photo(id, id.startsWith('blank') ? { isPlaceholder: true, url: '' } : {}));
const session = (set1: ApiPhoto[], set2: ApiPhoto[] = [], tray: ApiPhoto[] = [], more: Partial<ApiPhotoSession> = {}): ApiPhotoSession =>
  ({ ...makeEmptySession('x'), sets: { set1: { title: 'one', photos: set1 }, set2: { title: 'two', photos: set2 } }, candidates: { photos: tray }, ...more });
/** Ids on sheet 1, on sheet 2 and unplaced. */
const layout = ({ sets, candidates }: ApiPhotoSession) =>
  [sets.set1.photos, sets.set2.photos, candidates?.photos ?? []].map(photos => photos.map(p => p.id).join(' '));

describe('two photos change places', () => {
  const start = session(many('a', 'b', 'c'), many('d', 'e'), many('t'));

  it.each([
    ['on one sheet', 'a', 'c', ['c b a', 'd e', 't']],
    ['on two sheets', 'b', 'e', ['a e c', 'd b', 't']],
    ['an unplaced one with one on a sheet', 't', 'b', ['a t c', 'd e', 'b']],
    ['and the other way round', 'b', 't', ['a t c', 'd e', 'b']],
  ])('%s', (_name, first, second, expected) => {
    const next = swapPhotos(start, first, second, false);
    expect(layout(next)).toEqual(expected);
    // The stored sheets of the mode as well, or a change of the mode would undo it.
    expect(next.setsTrack).toBe(next.sets);
    expect(next.sets.set1.title).toBe('one');
    // What did not move is not drawn again.
    expect(next.sets.set1.photos[0]).toBe(first === 'a' ? start.sets.set1.photos[2] : start.sets.set1.photos[0]);
  });

  it('two unplaced ones, one with itself, or a sheet precision does not have: nothing', () => {
    expect(swapPhotos(start, 't', 't', false)).toBe(start);
    expect(swapPhotos(session([], [], many('t', 'u')), 't', 'u', false).version).toBe(makeEmptySession('x').version);
    expect(swapPhotos(start, 'a', 'd', true)).toBe(start);
  });

  it('a "no photo" cell can be swapped, but never ends among the unplaced photos (2026-12-31)', () => {
    const blank = session(many('a', 'blank'), [], many('t'));
    expect(layout(swapPhotos(blank, 'a', 'blank', false))[0]).toBe('blank a');
    // It used to appear there as a photo that cannot be shown.
    expect(layout(swapPhotos(blank, 't', 'blank', false))).toEqual(['a t', '', '']);
  });

  it('a letter from the map goes with its photo, so the answer sheet printed there stays right', () => {
    const [a, b, c] = many('pm-a', 'pm-b', 'pm-c').map((p, i) => ({ ...p, label: 'ABC'[i] }));
    const next = swapPhotos(session([a, b], [c]), 'pm-a', 'pm-c', false);
    const { set1, set2 } = computeSheetLabels({
      mode: next.mode, ...next.sets, chosen: 'numbers', onMap: 'letters', mapLabels: ['A', 'B', 'C'], isPrecision: false,
    });
    expect([set1.slice(0, 2), set2.slice(0, 1)]).toEqual([['C', 'B'], ['A']]);
  });

  it('across the sheets answers the wish of the map, so the next export does not move them back', () => {
    const pick = (photoId: string, wanted: 'set1' | 'set2'): MapPickMemory => ({ photoId, sent: true, wanted });
    const from = session(many('pm-a'), many('pm-b'), [], { mapPicks: [pick('pm-a', 'set1'), pick('pm-b', 'set2')] });
    expect(swapPhotos(from, 'pm-a', 'pm-b', false).mapPicks).toMatchObject([{ applied: 'set1' }, { applied: 'set2' }]);
  });
});

describe('photos to a sheet', () => {
  const start = session(many('a', 'b', 'c', 'd'), many('e'), many('t', 'u'));

  it.each([
    ['to its end, in the order they are seen', ['u', 'c', 'a'], 'set2', undefined, ['b d', 'e a c u', 't']],
    ['between two photos', ['t', 'u'], 'set1', 1, ['a t u b c d', 'e', '']],
    ['together, also from the same sheet', ['a', 'd', 't'], 'set1', 2, ['b a d t c', 'e', 'u']],
    ['further back on the same sheet', ['a'], 'set1', 3, ['b c a d', 'e', 't u']],
  ] as const)('%s', (_name, ids, setKey, at, expected) => {
    const { session: next, left } = movePhotosToSheet(start, ids, setKey, false, at);
    expect(layout(next)).toEqual(expected);
    expect(left).toBe(0);
  });

  it('the button takes as many as fit, a drop all or none; nothing is ever pushed out', () => {
    const full = session(many('1', '2', '3', '4', '5', '6', '7', '8'), many('x', 'y'));
    const byButton = movePhotosToSheet(full, ['x', 'y'], 'set1', false);
    expect(byButton).toMatchObject({ moved: 1, left: 1 });
    expect(layout(byButton.session)).toEqual(['1 2 3 4 5 6 7 8 x', 'y', '']);
    expect(movePhotosToSheet(full, ['x', 'y'], 'set1', false, 0)).toEqual({ session: full, moved: 0, left: 2 });
  });

  it('that are there already do not move, and precision has no second sheet', () => {
    expect(movePhotosToSheet(start, ['a', 'b'], 'set1', false).session).toBe(start);
    expect(movePhotosToSheet(start, ['a'], 'set1', false, 1).session).toBe(start);
    expect(movePhotosToSheet(start, ['a'], 'set2', true).session).toBe(start);
  });
});

describe('several photos off the sheets', () => {
  it('become unplaced; "no photo" cells vanish; unplaced ones stay as they are', () => {
    const start = session(many('a', 'blank', 'b'), many('c'), many('t'));
    const { session: next, photos, placeholders } = takeOffSheets(start, ['a', 'blank', 'c', 't'], false);
    expect([photos, placeholders]).toEqual([2, 1]);
    expect(layout(next).slice(0, 2)).toEqual(['b', '']);
    expect(layout(next)[2].split(' ').sort()).toEqual(['a', 'c', 't']);
    expect(takeOffSheets(start, ['t', 'nobody'], false).session).toBe(start);
  });
});

describe('several photos to the other kind', () => {
  it('says apart what did not fit and what is there already (2026-12-31: both were "full")', () => {
    const turning = { set1: { title: '', photos: many('a', '1', '2', '3', '4', '5', '6', '7', '8') }, set2: { title: '', photos: [] } };
    const start = session(many('a', 'blank', 'b'), [], many('t'), { setsTurning: turning });
    const { session: next, ...counts } = movePhotosToOtherKind(start, ['a', 'blank', 'b', 't'], true);
    expect(counts).toEqual({ moved: 0, left: 2, leftIds: ['b', 't'], already: 1 });
    expect(next).toBe(start);

    const rally = movePhotosToOtherKind(start, ['a', 'blank', 'b', 't'], false);
    expect(rally).toMatchObject({ moved: 2, left: 0, already: 1 });
    expect(layout(rally.session)).toEqual(['a blank', '', '']);
  });
});

describe('a photo on a sheet and among the unplaced ones at once (2027-01-01: every move doubled it)', () => {
  it('is unplaced once after a swap, and placing all gives it one place', () => {
    const swapped = swapPhotos(session(many('a', 'b'), [], many('a', 't')), 't', 'a', false);
    expect(layout(swapped)).toEqual(['t b', '', 'a']);
    // Also when the list of unplaced photos came doubled already.
    const doubled = { ...swapped, candidates: { photos: many('a', 'a') } };
    expect(layout(placeAllFromTray(doubled, new Map(), false).session)[0].split(' ').sort()).toEqual(['a', 'b', 't']);
    // A rejected copy does not hide the good one.
    const half = { ...swapped, candidates: { photos: [photo('a', { flag: 'reject' }), photo('a')] } };
    expect(layout(placeAllFromTray(half, new Map(), false).session)[0].split(' ').sort()).toEqual(['a', 'b', 't']);
  });
  const start = session(many('a', 'b', 'c'), many('d'), [photo('a', { filename: 'old.jpg' }), photo('t')]);
  it.each([
    ['another place on its sheet', () => movePhotosToSheet(start, ['a'], 'set1', false, 3).session, ['b c a', 'd', 'a t']],
    ['the other sheet', () => movePhotosToSheet(start, ['a'], 'set2', false).session, ['b c', 'd a', 't']],
    ['off the sheets', () => takeOffSheets(start, ['a'], false).session, ['b c', 'd', 't a']],
    ['the other kind', () => movePhotosToOtherKind(start, ['a'], false).session, ['b c', 'd', 't']],
    ['"Place on sheets"', () => placeAllFromTray(start, new Map(), false).session, ['a b c t', 'd', 'a']],
  ])('%s: it is there once, as it was on the sheet', (_name, move, expected) => {
    const next = move();
    expect(layout(next)).toEqual(expected);
    expect([...next.sets.set1.photos, ...next.sets.set2.photos].map(p => p.filename)).not.toContain('old.jpg');
    expect((next.setsTurning?.set1.photos ?? []).filter(p => p.id === 'a').length).toBeLessThan(2);
  });
});
