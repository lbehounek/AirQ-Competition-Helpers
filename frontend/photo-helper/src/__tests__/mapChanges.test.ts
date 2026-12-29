/** What of a sync the user has not seen (second review of 2026-12-29), see `utils/mapChanges`. */
import { describe, expect, it } from 'vitest';
import type { ApiPhoto } from '../types/api';
import { NO_CHANGES, addChanges, dropSettled, listChanges, printedSheets, samePrinted } from '../utils/mapChanges';
import { makeCanvasState } from './support/testHelpers';

type Input = Parameters<typeof printedSheets>[0];
/** `'pm-1:C'` = a photo with the letter C from the map. */
const photo = (spec: string): ApiPhoto => {
  const [id, label = ''] = spec.split(':');
  return { id, sessionId: 's', url: '', filename: `${id}.jpg`, label, canvasState: makeCanvasState() };
};
const sheet = (set1: string[], set2: string[] = [], extra: Partial<Input> = {}) => printedSheets({
  mode: 'turningpoint', isPrecision: false, chosen: 'letters', onMap: 'letters',
  set1: { title: '', photos: set1.map(photo) }, set2: { title: '', photos: set2.map(photo) }, ...extra,
});
const track = (set1: string[], extra: Partial<Input> = {}) => sheet(set1, [], { mode: 'track', ...extra });
/** The lines as `id before>after`, places as `sheet/label`. */
const lines = (...[unseen, now]: Parameters<typeof listChanges>) => listChanges(unseen, now).map(({ photoId, before, after }) =>
  `${photoId} ${before ? `${before.set}/${before.label}` : '-'}>${after ? `${after.set}/${after.label}` : '-'}`);

describe('mapChanges', () => {
  const before = sheet(['pm-a', 'pm-b']);
  const after = sheet(['pm-a', 'pm-b', 'pm-c']);

  it('lists the added photo first, then the labels it shifted', () => {
    expect(lines(addChanges(NO_CHANGES, before, after), after)).toEqual(['pm-c ->set1/FP', 'pm-b set1/FP>set1/TP1']);
  });

  it('nothing printed has changed: the same object, so nothing is announced', () => {
    expect(addChanges(NO_CHANGES, before, sheet(['pm-a', 'pm-b']))).toBe(NO_CHANGES);
  });

  it('several syncs: compared with what the user saw, and gone when it is the same again', () => {
    const later = sheet(['pm-a', 'pm-b'], ['pm-c']);
    const twice = addChanges(addChanges(NO_CHANGES, before, after), after, later);
    expect(lines(twice, later)).toEqual(['pm-c ->set2/FP', 'pm-b set1/FP>set1/TP1']);
    const undone = addChanges(twice, later, before);
    expect(lines(undone, before)).toEqual([]);
    expect(dropSettled(undone, before).size).toBe(0);
  });

  it('a photo the sync took off is listed; one the user took off is not', () => {
    const taken = addChanges(NO_CHANGES, after, before);
    expect(lines(taken, before)).toContain('pm-c set1/FP>-');
    const added = addChanges(NO_CHANGES, before, after);
    expect(dropSettled(added, sheet(['pm-a'])).size).toBe(0);
  });

  it('the letter of the photo itself is exempt; the first letter of the map on other photos is not', () => {
    const positional = track(['own', 'pm-a']);
    const lettered = track(['own', 'pm-a:C'], { mapLabels: ['C', 'A'] });
    expect(lines(addChanges(NO_CHANGES, positional, lettered), lettered)).toEqual(['own set1/A>set1/B']);
    // Letters taken off the map: the label goes by the place again, which is news.
    expect(lines(addChanges(NO_CHANGES, lettered, positional), positional)).toEqual(['own set1/B>set1/A', 'pm-a set1/C>set1/B']);
  });

  it.each<[string, ReturnType<typeof sheet>, boolean]>([
    ['the same sheets', sheet(['a', 'b'], ['c']), true],
    ['a photo added at the end', sheet(['a', 'b', 'd'], ['c']), false],
    ['two photos swapped', sheet(['b', 'a'], ['c']), false],
    ['a photo missing on page 2', sheet(['a', 'b']), false],
  ])('what the user saw at the click against what would be printed: %s (2026-12-29)', (_name, now, same) => {
    expect(samePrinted(sheet(['a', 'b'], ['c']), now)).toBe(same);
  });

  it('with letters from the map the order is free, but not for photos added here (2026-12-29)', () => {
    const letters = { mapLabels: ['A', 'B'] };
    expect(samePrinted(track(['pm-a:A', 'pm-b:B', 'own'], letters), track(['pm-b:B', 'pm-a:A', 'own'], letters))).toBe(true);
    expect(samePrinted(track(['pm-a:A', 'own', 'own2'], letters), track(['pm-a:A', 'own2', 'own'], letters))).toBe(false);
  });

  it('precision does not print set 2', () => {
    expect([...sheet(['pm-a'], ['pm-b'], { isPrecision: true }).keys()]).toEqual(['pm-a']);
  });
});
