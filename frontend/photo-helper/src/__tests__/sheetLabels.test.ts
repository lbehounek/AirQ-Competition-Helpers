// What is printed on the photos, and the check before the PDF. Regressions of the
// review of 2026-12-29: UX-N02 and LPH-07 (three places with three rules) and
// LPH-N04 (a label printed twice).

import { describe, it, expect } from 'vitest';
import { computeSheetLabels } from '../utils/sheetLabels';
import { findLabelProblems, type LabelCheckInput } from '../utils/findLabelProblems';
import type { ApiPhoto } from '../types/api';
import { makeCanvasState } from './support/testHelpers';

/** `'pm-1:C'` = a map photo with the letter C, `'own'` = a photo added in the editor. */
const photo = (spec: string): ApiPhoto => {
  const [id, label = ''] = spec.split(':');
  return { id, sessionId: 's', url: '', filename: `${id}.jpg`, label, canvasState: makeCanvasState() };
};
const input = (set1: string[], set2: string[] = [], over: Partial<LabelCheckInput> = {}): LabelCheckInput => ({
  mode: 'track', isPrecision: false, chosen: 'letters', onMap: 'letters',
  set1: { title: '', photos: set1.map(photo) }, set2: { title: '', photos: set2.map(photo) }, ...over,
});
const many = (count: number, prefix = 'own') => Array.from({ length: count }, (_, i) => `${prefix}${i}`);

describe('computeSheetLabels without letters from the map: as always', () => {
  it('counts on from set 1 to set 2, also for the empty cells', () => {
    const labels = computeSheetLabels(input(['own1', 'pm-2'], ['own3']));
    expect(labels.usesMapLetters).toBe(false);
    expect(labels.set1.slice(0, 4)).toEqual(['A', 'B', 'C', 'D']);
    expect(labels.set2.slice(0, 3)).toEqual(['C', 'D', 'E']);
    expect(labels.set2.at(-1)).toBe('T');
  });

  it('follows the choice of the user; without a photo of the map also when the map uses letters', () => {
    const labels = computeSheetLabels(input(['own1', 'own2'], [], { chosen: 'numbers', mapLabels: ['A', '1'], markerLabels: ['2'] }));
    expect(labels.usesMapLetters).toBe(false);
    expect(labels.set1.slice(0, 2)).toEqual(['1', '2']);
  });

  it('gives no label past the end of the alphabet', () => {
    const labels = computeSheetLabels(input(many(25), ['x']));
    expect(labels.set1.slice(18)).toEqual(['S', 'T', '', '', '', '', '']);
    expect(labels.set2).toEqual(['']);
  });
});

describe('computeSheetLabels with letters from the map', () => {
  it('UX-N02 2026-12-29: the letter of the map wins, photos added here get the next one it does not use', () => {
    const labels = computeSheetLabels(input(['own1', 'pm-1:B', 'own2'], ['pm-2:A', 'own3']));
    expect(labels).toEqual({ set1: ['C', 'B', 'D'], set2: ['A', 'E'], usesMapLetters: true });
  });

  it.each<[string, Partial<LabelCheckInput>]>([
    ['a marker without a photo', { markerLabels: ['A', 'B'] }],
    ['a photo outside the sheets', { mapLabels: ['A', 'B'] }],
  ])('letters of plain markers 2026-12-29: a map photo without a letter gets none while %s has one', (_who, over) => {
    // It used to get A, the line of something else in the answer sheet.
    expect(computeSheetLabels(input(['pm-1', 'pm-2'], [], over))).toEqual({ set1: ['', ''], set2: [], usesMapLetters: true });
    expect(computeSheetLabels(input(['pm-1', 'pm-3:C'], [], over)).set1).toEqual(['', 'C']);
  });

  it('a photo added here may get the letter of a marker without a photo: it may be its photo', () => {
    const labels = computeSheetLabels(input(['pm-1:A', 'pm-2:B', 'own'], [], { mapLabels: ['A', 'B'], markerLabels: ['C'] }));
    expect(labels.set1).toEqual(['A', 'B', 'C']);
  });

  it('LPH-N04 2026-12-29: prints nothing twice, wherever the letters lie', () => {
    const labels = computeSheetLabels(input([...many(5), 'pm-1:A', 'pm-2:E'], [...many(4, 'x'), 'pm-3:C']));
    const all = [...labels.set1, ...labels.set2];
    expect(new Set(all).size).toBe(all.length);
  });

  it('keeps clear of letters of map photos that are not on the sheets: the answer sheet has a line for them', () => {
    expect(computeSheetLabels(input(['pm-1:A', 'own'], [], { mapLabels: ['A', 'B'] })).set1).toEqual(['A', 'C']);
  });

  it('uses the alphabet of the map, not the one chosen here', () => {
    expect(computeSheetLabels(input(['pm-1:B', 'own'], [], { chosen: 'numbers' })).set1).toEqual(['B', 'A']);
    expect(computeSheetLabels(input(['pm-1:2', 'own'], [], { onMap: 'numbers', isPrecision: true })).set1).toEqual(['2', '1']);
  });

  it('promises nothing in the empty cells', () => {
    expect(computeSheetLabels(input(['pm-1:A'])).set1).toHaveLength(1);
  });

  it('precision ignores a stale second set', () => {
    const labels = computeSheetLabels(input(['own'], ['pm-1:1'], { isPrecision: true, onMap: 'numbers', chosen: 'numbers' }));
    expect(labels.usesMapLetters).toBe(false);
    expect(labels.set2).toEqual([]);
  });

  it('labels a "no photo" cell like any other', () => {
    const withPlaceholder = input(['pm-1:A', 'ph-1']);
    withPlaceholder.set1.photos[1].isPlaceholder = true;
    expect(computeSheetLabels(withPlaceholder).set1).toEqual(['A', 'B']);
  });

  it('turning points stay positional whatever the map says', () => {
    expect(computeSheetLabels(input(['pm-1:F', 'pm-2:B'], ['pm-3:A'], { mode: 'turningpoint' })))
      .toEqual({ set1: ['SP', 'TP1'], set2: ['FP'], usesMapLetters: false });
  });
});

describe('findLabelProblems', () => {
  it.each<[string, LabelCheckInput]>([
    ['no letters from the map', input(many(9), many(9, 'x'))],
    ['map photos when the map uses no letters', input(['pm-1', 'pm-2'], ['pm-3'], { mapLabels: [] })],
    ['every map photo has a letter', input(['pm-1:A', 'own'], ['pm-2:B'], { mapLabels: ['A', 'B'] })],
    ['turning points', input(['pm-1:A', 'pm-2'], [], { mode: 'turningpoint', mapLabels: ['A'] })],
    ['a stale second set in precision', input(['pm-1:1'], ['pm-2:1', 'pm-3'], { isPrecision: true, onMap: 'numbers' })],
    ['only photos added here, whatever markers the map has', input(['own1', 'own2'], ['own3'], { mapLabels: ['A'], markerLabels: ['B', 'C'] })],
    ['a photo of the map that is measured', input(['pm-1:A'], [], { mapLabels: ['A'], notMeasured: ['pm-9'] })],
    ['empty sheets', input([])],
  ])('says nothing: %s', (_name, sheets) => {
    expect(findLabelProblems(sheets)).toBeNull();
  });

  it('LPH-N04 2026-12-29: reports a label on two photos', () => {
    // Only possible when the map itself has it twice (an old session).
    expect(findLabelProblems(input(['pm-1:A', 'pm-2:B'], ['pm-3:A']))).toEqual({
      duplicates: [{ label: 'A', places: [
        { setKey: 'set1', position: 1, filename: 'pm-1.jpg', label: 'A' },
        { setKey: 'set2', position: 1, filename: 'pm-3.jpg', label: 'A' },
      ] }],
      unlabelled: [], notInAnswerSheet: [], notMeasured: [], onMarker: [], otherPoint: [],
    });
  });

  it('reports photos the alphabet has no label for', () => {
    expect(findLabelProblems(input(many(21)))!.unlabelled).toEqual([
      { setKey: 'set1', position: 21, filename: 'own20.jpg', label: '' },
    ]);
  });

  it('reports map photos without a letter once the map uses letters', () => {
    const pm2 = { setKey: 'set1', filename: 'pm-2.jpg', label: '' };
    expect(findLabelProblems(input(['pm-1:B', 'pm-2', 'own']))).toEqual({
      duplicates: [], unlabelled: [{ ...pm2, position: 2 }], notInAnswerSheet: [], notMeasured: [], onMarker: [], otherPoint: [],
    });
    // Also when only photos outside these sheets or plain markers have one.
    expect(findLabelProblems(input(['pm-2'], [], { mapLabels: ['C'] }))!.unlabelled).toEqual([{ ...pm2, position: 1 }]);
    expect(findLabelProblems(input(['pm-2'], [], { markerLabels: ['C'] }))!.unlabelled).toEqual([{ ...pm2, position: 1 }]);
  });

  it('letters of plain markers 2026-12-29: asks about a photo added here that prints such a letter', () => {
    const found = findLabelProblems(input(['pm-1:A', 'own1'], ['own2'], { mapLabels: ['A'], markerLabels: ['B'] }))!;
    expect(found).toEqual({
      duplicates: [], unlabelled: [], notInAnswerSheet: [], notMeasured: [],
      onMarker: [{ setKey: 'set1', position: 2, filename: 'own1.jpg', label: 'B' }],
      otherPoint: [],
    });
  });

  it('re-categorised photo 2026-12-29: reports a placed photo the map does not measure', () => {
    const turned = { setKey: 'set1', position: 1, filename: 'pm-1.jpg' };
    const over = { notMeasured: ['pm-1'] };
    expect(findLabelProblems(input(['pm-1:A', 'pm-2:B'], [], over))!.notMeasured).toEqual([{ ...turned, label: 'A' }]);
    // Even when the map uses no letters: it is on the wrong kind of sheet all the same.
    expect(findLabelProblems(input(['pm-1', 'pm-2'], [], over))!.notMeasured).toEqual([{ ...turned, label: 'A' }]);
    expect(findLabelProblems(input(['pm-1:A'], [], { ...over, mode: 'turningpoint' }))).toBeNull();
  });

  it('turning points 2026-12-30: reports the ones printed as another point than their name says', () => {
    const memory = (photoId: string, pointLabel?: string) => ({ photoId, sent: true, ...(pointLabel ? { point: 1, pointLabel } : {}) });
    const over = { mode: 'turningpoint' as const, mapPicks: [memory('pm-1', 'SP'), memory('pm-2', 'TP2'), memory('pm-3'), memory('pm-4', 'FP')] };
    const wrong = { setKey: 'set1', position: 2, filename: 'pm-2.jpg', label: 'TP1', named: 'TP2' };
    // One without a point in its name and one added here say nothing; page 2 continues page 1.
    expect(findLabelProblems(input(['pm-1', 'pm-2'], ['pm-3', 'own', 'pm-4'], over))!.otherPoint).toEqual([wrong]);
    // The place of a missing photo held by a "no photo" cell.
    const held = input(['pm-1', 'ph-1', 'pm-2'], ['pm-4'], over);
    held.set1.photos[1].isPlaceholder = true;
    expect(findLabelProblems(held)).toBeNull();
    // No longer a turning point on the map: another question asks about it.
    expect(findLabelProblems(input(['pm-2', 'pm-3'], [], { ...over, mapPicks: [{ ...memory('pm-2', 'TP2'), sent: false }] }))).toBeNull();
  });

  it('reports a label the answer sheet of this discipline has no line for', () => {
    // Labelled as precision (numbers), then flown as rally: the sheet lists A to T.
    expect(findLabelProblems(input(['pm-1:3']))!.notInAnswerSheet).toEqual([
      { setKey: 'set1', position: 1, filename: 'pm-1.jpg', label: '3' },
    ]);
  });
});
