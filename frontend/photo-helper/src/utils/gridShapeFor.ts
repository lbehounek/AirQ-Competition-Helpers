/**
 * Per-set grid layout (slot count and column count) for the on-screen photo
 * grid. Pure so the boundary at `count === 10` is unit-testable — a regression
 * turning `count >= 10` into `count > 10` resurrects the exact silent
 * photo-loss bug this exists to prevent (the 10th photo hidden behind a 3×3).
 *
 * Rules:
 *   • Portrait: 2 columns, 10 slots (2×5).
 *   • Landscape, count >= 10: 10 slots in 5 columns (5×2).
 *   • Landscape, count < 10: 9 slots in 3 columns (3×3) — below 10, keeping
 *     3×3 avoids rendering 4 trailing empties on a partial drop.
 *   • `maxPhotos` below 10 takes the tenth slot away in both layouts.
 *
 * The shape follows the count, NOT the discipline. This was `rallyGridFor`,
 * which left precision on a fixed 3×3 while the PDF switches to 5×2 on the count
 * alone, so a tenth photo was invisible right up until it appeared on the
 * printed answer sheet. Precision TRACK photos can still legitimately be ten:
 * a full portrait set may be switched to landscape, which hides nothing.
 *
 * Precision TURNING POINTS end at nine (`getGridCapacity`), so their callers
 * pass that as `maxPhotos`. A tenth one in an old session then has no slot, which
 * `findOverfilledSets` reports and the PDF export refuses: it is announced, not
 * silently hidden as before.
 *
 * Keep the >= 10 boundary in step with `pdfLandscapeGrid.ts`, which applies the
 * same rule to the printed page — they are the screen and paper halves of one
 * behaviour, and WYSIWYG depends on them agreeing.
 */
export type GridLayout = { slots: number; columns: number };
export type GridLayoutMode = 'portrait' | 'landscape';

/** Photo count at which a landscape page/grid switches from 3×3 to 5×2. */
export const LANDSCAPE_WIDE_AT = 10;

/** Most photos any page can show, in either layout. */
export const PAGE_MAX_SLOTS = 10;

/** Slots and columns of a page holding `count` photos and allowed `maxPhotos`. */
export function gridShapeFor(
  count: number,
  layoutMode: GridLayoutMode,
  maxPhotos: number = PAGE_MAX_SLOTS,
): GridLayout {
  const slots = Math.min(PAGE_MAX_SLOTS, maxPhotos);
  if (layoutMode === 'portrait') return { slots, columns: 2 };
  return count >= LANDSCAPE_WIDE_AT && slots >= LANDSCAPE_WIDE_AT
    ? { slots, columns: 5 }
    : { slots: 9, columns: 3 };
}
