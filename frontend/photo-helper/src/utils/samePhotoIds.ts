import type { ApiPhotoSession } from '../types/api';

/**
 * Compare two photo lists by id, in order.
 *
 * Returns `true` when both lists hold the same ids in the same positions.
 * The persist path uses the result to decide whether storage usage has to be
 * measured again after an edit.
 *
 * Edge cases: the same array reference short-circuits to `true`; two empty
 * lists are equal; a length difference is decided without touching elements.
 *
 * WHY: replaces `JSON.stringify(a.map(p => p.id)) === JSON.stringify(b.map(p => p.id))`
 * on the persist hot path (`useCompetitionSystem.updateCurrentCompetition`,
 * which runs on every canvas edit). Identical semantics for arrays of strings,
 * at O(n) with no intermediate array or string allocation.
 */
export function samePhotoIds(
  a: readonly { id: string }[],
  b: readonly { id: string }[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id) return false;
  }
  return true;
}

/**
 * True when both sessions print the same photos in the same order: the same mode
 * and the same ids on every sheet of the page. Precision has no second sheet.
 *
 * WHY: labels that go by position (SP, TP1 ... FP) are right only for the order the
 * user has seen. Before the PDF the map is read again, and that can add a photo at
 * the end, which takes over FP (2026-12-29).
 */
export function samePrintedPhotos(
  a: Pick<ApiPhotoSession, 'mode' | 'sets'>,
  b: Pick<ApiPhotoSession, 'mode' | 'sets'>,
  isPrecision: boolean,
): boolean {
  return a.mode === b.mode
    && samePhotoIds(a.sets.set1.photos, b.sets.set1.photos)
    && (isPrecision || samePhotoIds(a.sets.set2.photos, b.sets.set2.photos));
}
