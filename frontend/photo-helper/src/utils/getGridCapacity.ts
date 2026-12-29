/**
 * How many photos one set takes. The only place that knows the number: adding,
 * importing from the map, the candidate tray, the statistics, the on-screen
 * grid and the "too many photos" warning all ask here, because the limit used
 * to be repeated at each of them and they drifted apart.
 *
 * Rules:
 *   • Turning points, rally: 10 per set in BOTH orientations. The landscape grid
 *     expands from 3×3 to 5×2 at the tenth photo; portrait is 2×5.
 *   • Turning points, precision: 9 in both orientations (SP, up to 7 turning
 *     points, FP), and there is only one set. Asked for on 2026-04-18, confirmed
 *     by the owner on 2026-12-29 (LPH-25); until then the screen offered 9 while
 *     everything behind it accepted 10.
 *   • Track, both disciplines: follows the page, 10 portrait and 9 landscape.
 *
 * Defensive about old sessions: a missing `mode` counts as track (the legacy
 * default) and a missing `layoutMode` as landscape.
 */
export type SessionShape = {
  mode?: 'track' | 'turningpoint';
  layoutMode?: 'portrait' | 'landscape' | string;
};

/** Rally only; ask `getGridCapacity` whenever the discipline can be either. */
export const TURNING_POINT_PER_SET = 10;
export const PRECISION_TURNING_POINT_PER_SET = 9;
export const TRACK_LANDSCAPE_PER_SET = 9;
export const TRACK_PORTRAIT_PER_SET = 10;

/**
 * Photos one set of `session` may hold in its active mode.
 *
 * `isPrecision` is required on purpose: a session does not know its discipline,
 * and a caller that forgot it would silently get the rally limit.
 */
export function getGridCapacity(session: SessionShape | null | undefined, isPrecision: boolean): number {
  if (!session) return TRACK_LANDSCAPE_PER_SET;
  if (session.mode === 'turningpoint') {
    return isPrecision ? PRECISION_TURNING_POINT_PER_SET : TURNING_POINT_PER_SET;
  }
  return session.layoutMode === 'portrait' ? TRACK_PORTRAIT_PER_SET : TRACK_LANDSCAPE_PER_SET;
}
