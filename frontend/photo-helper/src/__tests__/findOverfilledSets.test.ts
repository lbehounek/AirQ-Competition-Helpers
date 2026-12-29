import { describe, it, expect } from 'vitest';
import type { ApiPhotoSession } from '../types/api';
import { findOverfilledSets } from '../utils/findOverfilledSets';
import { makeCanvasState } from './support/testHelpers';

/** A session with this many photos on its active sheets. */
function session(mode: ApiPhotoSession['mode'], set1: number, set2 = 0): ApiPhotoSession {
  const sheet = (count: number) => ({
    title: '',
    photos: Array.from({ length: count }, (_, i) => ({
      id: `p${i}`, sessionId: 's', url: '', label: '', filename: '', canvasState: makeCanvasState(),
    })),
  });
  return {
    id: 's', version: 1, createdAt: '', updatedAt: '', mode, competition_name: '',
    sets: { set1: sheet(set1), set2: sheet(set2) },
  };
}

describe('findOverfilledSets', () => {
  it.each(['landscape', 'portrait'] as const)('LPH-25 (2026-12-29): reports the tenth precision turning point (%s)', (layout) => {
    expect(findOverfilledSets(session('turningpoint', 9), layout, true)).toEqual([]);
    expect(findOverfilledSets(session('turningpoint', 10), layout, true))
      .toEqual([{ setKey: 'set1', count: 10, hidden: 1, limit: 9 }]);
  });

  it.each(['landscape', 'portrait'] as const)('ten is fine for rally turning points and for track photos (%s)', (layout) => {
    expect(findOverfilledSets(session('turningpoint', 10, 10), layout, false)).toEqual([]);
    expect(findOverfilledSets(session('track', 10), layout, true)).toEqual([]);
    expect(findOverfilledSets(session('track', 10, 12), layout, false))
      .toEqual([{ setKey: 'set2', count: 12, hidden: 2, limit: 10 }]);
  });
});
