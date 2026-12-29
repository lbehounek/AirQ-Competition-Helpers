import type { ApiPhotoSession } from '../types/api';
import { getGridCapacity } from './getGridCapacity';
import { gridShapeFor, type GridLayoutMode } from './gridShapeFor';

export interface OverfilledSet {
  setKey: 'set1' | 'set2';
  count: number;
  /** Photos past the last cell of the page: on neither the screen nor the PDF. */
  hidden: number;
  /** How many photos may stay in the set. */
  limit: number;
}

/**
 * Active sets holding more photos than their page has cells.
 *
 * New photos can no longer overfill a set, but sessions saved before the fix of
 * 2026-12-23 (LPH-03) can contain one, and so can a precision sheet saved while
 * turning points still accepted a tenth photo (LPH-25, 2026-12-29). The extra
 * photos are invisible, so the user has to be told.
 *
 * Measured against the page (`gridShapeFor`), which for TRACK photos is not the
 * same as `getGridCapacity`: ten of them in a landscape set are over the cap for
 * ADDING, yet are shown and printed as 5×2. Turning points have no such gap,
 * their page ends at the capacity.
 *
 * `isPrecision` skips set 2, which that discipline neither shows nor prints.
 */
export function findOverfilledSets(
  session: ApiPhotoSession,
  layoutMode: GridLayoutMode,
  isPrecision: boolean,
): OverfilledSet[] {
  const keys = isPrecision ? (['set1'] as const) : (['set1', 'set2'] as const);
  const maxPhotos = session.mode === 'turningpoint' ? getGridCapacity(session, isPrecision) : undefined;
  return keys.flatMap(setKey => {
    const count = session.sets[setKey]?.photos?.length ?? 0;
    const limit = gridShapeFor(count, layoutMode, maxPhotos).slots;
    return count > limit ? [{ setKey, count, hidden: count - limit, limit }] : [];
  });
}
