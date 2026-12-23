import type { ApiPhotoSession } from '../types/api';
import { gridShapeFor, type GridLayoutMode } from './gridShapeFor';

export interface OverfilledSet {
  setKey: 'set1' | 'set2';
  count: number;
  /** Photos past the last cell of the page: on neither the screen nor the PDF. */
  hidden: number;
}

/**
 * Active sets holding more photos than their page has cells.
 *
 * New photos can no longer overfill a set, but sessions saved before the fix of
 * 2026-12-23 (LPH-03) can contain one. Its extra photos are invisible, so the
 * user has to be told. Measured against the page (`gridShapeFor`), not against
 * `getGridCapacity`: ten photos in a landscape set are over the cap for ADDING,
 * yet are shown and printed as 5×2.
 *
 * `isPrecision` skips set 2, which that discipline neither shows nor prints.
 */
export function findOverfilledSets(
  session: ApiPhotoSession,
  layoutMode: GridLayoutMode,
  isPrecision: boolean,
): OverfilledSet[] {
  const keys = isPrecision ? (['set1'] as const) : (['set1', 'set2'] as const);
  return keys.flatMap(setKey => {
    const count = session.sets[setKey]?.photos?.length ?? 0;
    const hidden = count - gridShapeFor(count, layoutMode).slots;
    return hidden > 0 ? [{ setKey, count, hidden }] : [];
  });
}
