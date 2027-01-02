// Single source of truth for the set1/set2 split at a user-chosen ROUTE
// turning point.
//
// The break is a route turning point (e.g. "TP4"), not a photo: "Set 2 starts at
// TP4" means set 2 begins with TP4. What decides differs by the kind of photo:
//  - a TRACK photo by the leg it is printed with on the answer sheet. The finished
//    match is passed in, never worked out here: near the break the two answers
//    differed and a photo "from CP 12" went to the sheet starting at CP 13
//    (2026-12-29);
//  - a TURNING-POINT photo by the point it is filed under, read from its name.
//    Never by its position: many are false on purpose, and by GPS a false photo
//    for TP 1 landed on the second sheet (LMC-N02, 2026-12-29).
//
// Both the handoff writer (buildMapPicks → MapPickEntry.set, which the editor
// obeys) and the right-side panel (dividers, count of photos to sort by hand)
// compute membership from THIS helper, so the file the editor receives and what
// the user sees in the panel can never disagree. (Route-TP reframe 2026-06-29 — see
// docs/photo-map-culling/set-split-suggestion-plan.md.)

import { isDiscipline, traitsOf } from '@airq/shared-discipline'
import { isPickFlag } from '@airq/shared-handoff'
import { matchedLegIndex, type CorridorMatch, type RouteWaypoint } from '../corridors/matchPoints'
import { photoMarkerDisplayName, type PhotoMarker } from '../types/markers'
import { filedWaypointIndex } from './filedWaypoint'

export type SetKey = 'set1' | 'set2'

/**
 * Resolve the effective break waypoint name, applying the rally-only rule in
 * ONE place: precision is single-sheet, so it never has a break (→ `null`, i.e.
 * default fill on the wire and no divider in the panel). Both `buildMapPicks`
 * write sites and the `PhotoListPanel` prop go through this so the "no break
 * under precision" rule can't drift between its call sites in the map.
 */
export function resolveSetBreakName(
  effectiveDiscipline: string | null | undefined,
  setBreakWaypointName: string | null | undefined,
): string | null {
  // A discipline nobody knows keeps the break.
  if (isDiscipline(effectiveDiscipline) && traitsOf(effectiveDiscipline).sheets === 1) return null
  return setBreakWaypointName ?? null
}

/** One option in the "Set 2 starts at …" selector — a route turning point. */
export interface RouteTpOption {
  /** Waypoint name as authored in the KML (e.g. "TP4"). Also the stored break. */
  name: string
}

/**
 * The route turning points the user can split at, in route order. Excludes SP
 * (would put everything in set2 — same as no split) and FP (would leave set2
 * empty). Pure + exported for the panel + tests.
 */
export function listRouteTpOptions(waypoints: readonly RouteWaypoint[]): RouteTpOption[] {
  return waypoints
    .filter(w => w.name !== 'SP' && w.name !== 'FP')
    .map(w => ({ name: w.name }))
}

/**
 * Index of the waypoint set 2 starts at, or null when there is no split: none
 * chosen, no route, a name the route no longer has, or SP (everything would be
 * in set 2).
 */
function breakIndex(waypoints: readonly RouteWaypoint[], breakWaypointName: string | null | undefined): number | null {
  if (!breakWaypointName || waypoints.length < 2) return null
  const index = waypoints.findIndex(w => w.name === breakWaypointName)
  return index > 0 ? index : null
}

/**
 * Set of a track photo from its answer-sheet match: `set2` when its leg starts at
 * the break or later. Null for a photo that belongs to no leg.
 */
function trackPhotoSet(
  match: CorridorMatch | null | undefined,
  waypoints: readonly RouteWaypoint[],
  breakIdx: number,
): SetKey | null {
  const leg = match ? matchedLegIndex(match, waypoints) : -1
  if (leg < 0) return null
  return leg < breakIdx ? 'set1' : 'set2'
}

/**
 * Map each pick's photoId to its target sheet, given the chosen break TP.
 *
 * Track photos go by their leg on the answer sheet, turning-point photos by the
 * turning point their name says (the name shown in the list): before the break
 * `set1`, from it on `set2`.
 *
 * `trackMatchById` are the matches the answer sheet prints, by marker id.
 *
 * A photo that gives no answer is LEFT OUT: a turning-point photo whose name does
 * not say a point of this route, a track photo without a leg (no position, or too
 * far from the course, where the answer sheet is blank as well). No `set` is
 * then sent and the editor fills it in its normal order, without moving photos
 * already placed. Guessing would print it on a wrong sheet silently.
 *
 * Returns an EMPTY map when there is no split (see `breakIndex`). Callers then
 * fall back to default behavior: the writer emits no `set`, the panel draws no
 * divider.
 */
export function partitionPicksByRouteTP(
  markers: readonly PhotoMarker[],
  waypoints: readonly RouteWaypoint[],
  breakWaypointName: string | null | undefined,
  trackMatchById: Readonly<Record<string, CorridorMatch | null>>,
): Map<string, SetKey> {
  const out = new Map<string, SetKey>()
  const breakIdx = breakIndex(waypoints, breakWaypointName)
  if (breakIdx === null) return out
  const waypointNames = waypoints.map(w => w.name)

  for (const m of markers) {
    if (!m.photoId || !isPickFlag(m.flag)) continue
    if (m.flag === 'pick-turning') {
      const filed = filedWaypointIndex(photoMarkerDisplayName(m), waypointNames, waypoints[0].laaWords)
      if (filed !== null) out.set(m.photoId, filed < breakIdx ? 'set1' : 'set2')
      continue
    }
    const set = trackPhotoSet(trackMatchById[m.id], waypoints, breakIdx)
    if (set) out.set(m.photoId, set)
    else console.warn('[partitionPicksByRouteTP] pick belongs to no leg; left to default fill:', m.photoId)
  }
  return out
}

/**
 * How many turning-point photos the user has to sort in the editor, because
 * their name does not say which point they show. 0 when there is no split: the
 * editor then fills the sheets in order and nothing is missing.
 *
 * `setByPhotoId` is the result of `partitionPicksByRouteTP` for the same
 * arguments, so the number can never disagree with what is sent.
 */
export function countTurningPicksToSort(
  markers: readonly PhotoMarker[],
  waypoints: readonly RouteWaypoint[],
  breakWaypointName: string | null | undefined,
  setByPhotoId: ReadonlyMap<string, SetKey>,
): number {
  if (breakIndex(waypoints, breakWaypointName) === null) return 0
  return markers.filter(m => m.photoId && m.flag === 'pick-turning' && !setByPhotoId.has(m.photoId)).length
}

/**
 * The turning-point photos of the list in the order set 1, set 2, not decided;
 * inside each part the order stays. Without a split nothing is decided and the
 * order does not change.
 *
 * WHY: the list goes by file name, where `fp` comes before `sp`. A single "Set 2"
 * divider then stood below a photo that goes to set 2.
 */
export function orderBySet(photos: readonly PhotoMarker[], setByPhotoId: ReadonlyMap<string, SetKey>): PhotoMarker[] {
  const inSet = (set: SetKey | undefined) =>
    photos.filter(m => (m.photoId ? setByPhotoId.get(m.photoId) : undefined) === set)
  return [...inSet('set1'), ...inSet('set2'), ...inSet(undefined)]
}

/**
 * Index in `orderedPhotoIds` at which to render the "set 2 begins" divider, or
 * -1 for none. The divider sits before the first `set2` photo, but only when at
 * least one `set1` photo precedes it in the SAME list — a group that is wholly
 * set1 or wholly set2 has no within-group boundary and shows no divider.
 *
 * Note: with route-TP membership the panel's filename order need not match route
 * order exactly (a route that doubles back can interleave), so the divider is a
 * best-effort indicator that's exact when filename order tracks route order (the
 * common case). Pure + exported so the boundary rule is unit-tested.
 */
export function setBreakDividerIndex(
  orderedPhotoIds: readonly string[],
  setByPhotoId: ReadonlyMap<string, SetKey>,
): number {
  let sawSet1 = false
  for (let i = 0; i < orderedPhotoIds.length; i++) {
    const set = setByPhotoId.get(orderedPhotoIds[i])
    if (set === 'set1') sawSet1 = true
    else if (set === 'set2' && sawSet1) return i
  }
  return -1
}
