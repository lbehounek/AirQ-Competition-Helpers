/**
 * `imageProcessing` is down to two pure helpers. The surface assertion at the
 * bottom is the point of the file: it fails if a dead export is resurrected,
 * which is how the divergent third brightness/contrast implementation got to
 * live here unnoticed in the first place.
 */

import { describe, it, expect } from 'vitest';
import * as imageProcessing from '../utils/imageProcessing';
import { generateTurningPointLabels } from '../utils/imageProcessing';

describe('generateTurningPointLabels', () => {
  it('labels a single photo as the start point', () => {
    expect(generateTurningPointLabels(1, 0)).toEqual({ set1: ['SP'], set2: [] });
  });

  it('splits SP / TPn / FP across both sets', () => {
    expect(generateTurningPointLabels(2, 3)).toEqual({
      set1: ['SP', 'TP1'],
      set2: ['TP2', 'TP3', 'FP'],
    });
  });

  it('returns empty arrays when there are no photos', () => {
    expect(generateTurningPointLabels(0, 0)).toEqual({ set1: [], set2: [] });
  });
});

describe('module surface', () => {
  it('exports only the live helper', () => {
    expect(Object.keys(imageProcessing).sort()).toEqual([
      'generateTurningPointLabels',
    ]);
  });
});
