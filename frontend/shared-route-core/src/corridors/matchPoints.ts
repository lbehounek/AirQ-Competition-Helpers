// Individual @turf subpackages rather than the `@turf/turf` barrel:
// same modules, no phantom dependency.
import { point as turfPoint, polygon as turfPolygon } from '@turf/helpers'
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import { distanceToPolylineM, nearestBeyond, polylineLengthM } from './polylineDistance'
import { GATE_MARGIN_M } from './preciseCorridor'
import { calculateDistance } from './segments'

export type CorridorPolygon = {
  name: string
  ring: [number, number][]
  bbox: [number, number, number, number]
  startName: string
  startCoord?: [number, number]
}

export type PointForMatching = { id: string; lng: number; lat: number }
export type CorridorMatch = { startCoord?: [number, number]; startName: string }

/**
 * Ordered route waypoints (SP, TP1, TP2, …, TPn, FP). When supplied, the
 * fallback path projects unmatched markers onto adjacent waypoint legs and
 * attributes them to the leg's PRECEDING waypoint — fixing the dashed/scenic
 * leg case (feedback 2026-05-03): when the corridor between TPn and TPn+1 is
 * dropped because the leg is a chain of dashed connectors, photos in the gap
 * fall back to "nearest startCoord" and get attributed to TPn+1 (the next
 * leg's start), which the rules dictate must be TPn (the preceding TP of the
 * leg the photo is actually on).
 *
 * `trackToNext` is the drawn track of the leg that starts here (see
 * legTracks.ts), from this waypoint to the next one. It is missing on the last
 * waypoint and where the file has no usable track; the leg is then the straight
 * line. WHY it matters: an arc can lie kilometres from its straight line, and a
 * photo on it was given to the leg before the turn (LMC-N01, 2026-12-29).
 *
 * `photosFromM` is how far after this waypoint the leg may hold photos, by the
 * rules of the discipline and the option of the competition; 0 is right from it. Without it nothing is
 * known about the leg, and it never takes a photo out of a corridor.
 *
 * `photosBesideM` is how far on each side of its track the leg may hold photos: the
 * width of a corridor, also on a leg that has none. In precision it is on the left only.
 */
export type RouteWaypoint = {
  name: string
  coord: [number, number]
  trackToNext?: ReadonlyArray<[number, number]>
  photosFromM?: number
  photosBesideM?: { left: number; right: number }
  /** Photos may be named by the words of the LAA rules ("ob4.jpg"), see `DisciplineConfig`. */
  laaWords?: true
}

/**
 * Maximum haversine distance (metres) from a marker to the chosen
 * fallback corridor's startCoord. Beyond this, "no attribution" is
 * preferred over "plausible but wrong attribution" — a marker 60 km
 * from every corridor almost certainly belongs to none of them, and
 * surfacing a blank cell is less harmful to the competitor than
 * printing a spurious "From TP" on the answer sheet.
 */
export const NEAREST_CORRIDOR_MAX_METERS = 50_000

/**
 * Set of "{from}→{to}" leg keys that are already covered by a corridor.
 *
 * WHAT THIS MEANS NOW: a *tie-break preference only*. When two legs are
 * exactly equidistant from a marker, the one WITHOUT a corridor wins —
 * because a marker inside a covered leg's corridor would already have
 * been attributed by the polygon-containment pass, so a marker outside
 * every corridor at equal distance is more plausibly on the
 * uncovered (scenic) leg. It can never make a leg unreachable.
 *
 * WHY IT IS NOT A HARD EXCLUSION ANY MORE — do not reinstate that (this
 * cost 6 of 18 en-route photos on the real MZB 2026 course, misattributed
 * by up to 25.9 km): the set used to be a `continue` in the projection
 * loop, encoding the user's shorthand rule "outside corridor → assigned
 * to nearest leg WITHOUT a corridor" (feedback 2026-05-03 follow-up).
 * But a rally corridor is only 300 m left + 300 m right. A photo that
 * misses its own leg's corridor by 42 m is still unambiguously ON that
 * leg — yet the exclusion permanently forbade that leg as an answer and
 * handed the marker to the nearest leg that happened to have NO corridor,
 * which on a real course is 10-26 km away. The failure got WORSE the more
 * corridors were built successfully: with all 8 MZB legs covered, 11 of 18
 * photos landed on whichever single leg was left uncovered.
 *
 * For a photo outside every corridor the governing invariant is: it is attributed
 * to the geometrically nearest leg. The only exception is `legThatMayHoldPhoto`,
 * and it never reaches further than a corridor would. What a corridor
 * decides on its own is described at `matchInsideCorridors`.
 *
 * Build keys as `${from}→${to}`, exactly as written by the `segmentName`
 * template in `generateSegmentedCorridors` (which now uses each waypoint's own
 * name, so a course authored `TP 1` keys as `SP→TP 1`, spaces included).
 */
export type CoveredLegKey = `${string}→${string}`

/** The key of the leg between two waypoints; see `CoveredLegKey`. */
export function legKey(fromName: string, toName: string): CoveredLegKey {
  return `${fromName}→${toName}` as CoveredLegKey
}

/**
 * Attribute every point to the leg it lies on. Returns, per point id, the
 * waypoint that leg starts in, or `null` when no leg is near enough.
 *
 * 1. Inside a corridor: see `matchInsideCorridors`.
 * 2. Otherwise the nearest leg, measured to its drawn track, unless the rules allow
 *    no photo there and another leg may hold it: see `legThatMayHoldPhoto`.
 * 3. Without ordered waypoints: the corridor whose `startCoord` is closest,
 *    otherwise markers that drift outside the polygon by a metre would leave the
 *    answer sheet distance column blank (feedback 2026-04-23). Compared in
 *    latitude-scaled degrees (`Δlng · cos(lat)`): 1° lng at 50° N is ~71 km while
 *    1° lat is ~111 km, and a naive `Δlng² + Δlat²` misattributes markers by ~35 %.
 *
 * Only the leg is decided here. The printed distance is measured by the caller,
 * in a straight line from the returned `startCoord` to the point.
 *
 * Polygon evaluation errors are logged (not swallowed). A malformed ring coming
 * out of `buildPreciseCorridorsAndGates` is a real bug.
 */
export function matchPointsToCorridors(
  pts: ReadonlyArray<PointForMatching>,
  corridorPolygons: ReadonlyArray<CorridorPolygon>,
  waypoints?: ReadonlyArray<RouteWaypoint>,
  coveredLegs?: ReadonlySet<string>,
): Record<string, CorridorMatch | null> {
  const out: Record<string, CorridorMatch | null> = {}
  for (const m of pts) {
    // No-GPS / malformed coordinates: a photo whose EXIF carried no
    // position (or an unparseable one) reaches the marker list with a
    // non-finite lng/lat. Bail out explicitly instead of letting NaN
    // flow into the geometry — `booleanPointInPolygon` on a NaN point throws
    // (logged once per corridor, noise), and NaN comparisons silently
    // evaluate false in every "is this closer" test below, so the point
    // would fall through to `null` anyway but by accident rather than
    // by contract. Answer sheet shows a blank cell, which is correct:
    // an unpositioned photo belongs to no leg.
    if (!Number.isFinite(m.lng) || !Number.isFinite(m.lat)) { out[m.id] = null; continue }

    const containing = corridorPolygons.filter(c => corridorContains(c, m))
    const nearest = waypoints && containing.length === 0 ? findNearestLeg(m, waypoints, coveredLegs) : null
    if (containing.length > 0) {
      out[m.id] = matchInsideCorridors(m, containing, corridorPolygons, waypoints ?? [])
    } else if (waypoints && nearest && nearest.distanceM <= NEAREST_CORRIDOR_MAX_METERS) {
      // Every leg competes, covered or not — a photo that overshoots its own
      // corridor by a few dozen metres is still on that leg (see the
      // `CoveredLegKey` doc-comment), and a dashed leg has no corridor at all.
      out[m.id] = legStart(waypoints[legThatMayHoldPhoto(m, waypoints, nearest)])
    } else {
      out[m.id] = matchNearestStart(m, corridorPolygons)
    }
  }
  return out
}

/**
 * Index of the waypoint a match says the leg starts in, or -1 when the route has
 * none. The name decides, and the position too where two waypoints share a name.
 */
export function matchedLegIndex(match: CorridorMatch, waypoints: ReadonlyArray<RouteWaypoint>): number {
  const sameName = waypoints.flatMap((w, i) => (w.name === match.startName ? [i] : []))
  const [lng, lat] = match.startCoord ?? []
  return sameName.find(i => waypoints[i].coord[0] === lng && waypoints[i].coord[1] === lat) ?? sameName[0] ?? -1
}

/** The match that says "this point is on the leg starting in `waypoint`". */
const legStart = (waypoint: RouteWaypoint): CorridorMatch => ({ startName: waypoint.name, startCoord: waypoint.coord })

/** Whether the corridor contains the point. A corridor that cannot be evaluated contains nothing, and is logged. */
function corridorContains(c: CorridorPolygon, m: PointForMatching): boolean {
  const [minLng, minLat, maxLng, maxLat] = c.bbox
  if (m.lng < minLng || m.lng > maxLng || m.lat < minLat || m.lat > maxLat) return false
  try {
    return booleanPointInPolygon(turfPoint([m.lng, m.lat]), turfPolygon([c.ring]))
  } catch (err) {
    console.error('[matchPointsToCorridors] polygon eval failed for corridor', c.startName, err)
    return false
  }
}

/**
 * Decide for a point inside at least one corridor. Never null: such a point has
 * a leg.
 *
 * The corridor decides, with two exceptions for a course that crosses itself or
 * passes near itself (2026-12-29; before, the first corridor in the list won):
 * - inside several corridors, the one whose track is nearest wins;
 * - a nearer leg that has NO corridor (dashed, or one that could not be built)
 *   wins, but only where it may hold photos.
 *
 * WHY only there: in the first miles after SP and after a turning point there are
 * no photos by the rules, so a photo beside that stretch belongs to the corridor
 * around it. The last leg crossing the first one 2 NM after SP lost its photos to
 * SP (review, 2026-12-29). A leg WITH a corridor never wins outside of it.
 *
 * Only drawn tracks are compared; the straight line of a curved leg may cut
 * through a corridor the crew never leaves.
 */
function matchInsideCorridors(
  m: PointForMatching,
  containing: ReadonlyArray<CorridorPolygon>,
  corridorPolygons: ReadonlyArray<CorridorPolygon>,
  waypoints: ReadonlyArray<RouteWaypoint>,
): CorridorMatch {
  const target: [number, number] = [m.lng, m.lat]
  const legOf = (c: CorridorPolygon) => waypoints.find(w => w.name === c.startName)
  let corridor = containing[0]
  let corridorM = Infinity
  for (const c of containing) {
    const distanceM = distanceToCorridorTrackM(target, legOf(c))
    if (distanceM < corridorM) { corridor = c; corridorM = distanceM }
  }

  const hasCorridor = (w: RouteWaypoint) => corridorPolygons.some(c => c.startName === w.name)
  // Against a leg without a corridor the whole track counts: a line drawn against
  // the direction of flight can get a corridor from its very beginning.
  const corridorTrack = legOf(corridor)?.trackToNext
  const wholeTrackM = corridorTrack ? distanceToPolylineM(target, corridorTrack) : -Infinity
  // Such a corridor also covers the first miles, where its leg holds no photos. There
  // it decides nothing against a leg that may hold the photo.
  if (corridorTrack && corridorM > wholeTrackM + LEG_TIE_EPSILON_M) {
    const other = nearestLegHolding(target, waypoints, index => !hasCorridor(waypoints[index]))
    if (other !== null) return legStart(waypoints[other])
  }

  let withoutCorridor: RouteWaypoint | null = null
  // Without a drawn track of the corridor's own leg there is nothing to compare
  // with, and no other leg may win.
  let bestM = wholeTrackM - LEG_TIE_EPSILON_M
  for (const w of waypoints) {
    if (!w.trackToNext || w.photosFromM === undefined || hasCorridor(w)) continue
    const nearest = nearestBeyond(target, w.trackToNext, w.photosFromM)
    if (!nearest || nearest.atStart || nearest.distanceM >= bestM) continue
    withoutCorridor = w
    bestM = nearest.distanceM
  }
  return withoutCorridor
    ? legStart(withoutCorridor)
    : { startCoord: corridor.startCoord, startName: corridor.startName }
}

/**
 * Distance to the track the corridor of `waypoint` was built on, that is without
 * the stretch where the leg may not hold photos. Infinity without a drawn track.
 *
 * On a leg not longer than that stretch the corridor is still drawn before its end
 * (see `clampedGateOffset` in preciseCorridor.ts), so it is measured from there.
 */
function distanceToCorridorTrackM(target: [number, number], waypoint: RouteWaypoint | undefined): number {
  if (!waypoint?.trackToNext) return Infinity
  return nearestBeyond(target, waypoint.trackToNext, corridorStartM(waypoint, waypoint.trackToNext))?.distanceM ?? Infinity
}

/** How far along `track` the corridor of the leg starting in `waypoint` begins. */
const corridorStartM = ({ photosFromM = 0 }: RouteWaypoint, track: ReadonlyArray<[number, number]>): number =>
  Math.max(0, Math.min(photosFromM, polylineLengthM(track) - GATE_MARGIN_M))

/** The corridor with the closest `startCoord` within the sanity cap; the fallback for a route without waypoints. */
function matchNearestStart(m: PointForMatching, corridorPolygons: ReadonlyArray<CorridorPolygon>): CorridorMatch | null {
  const cosLat = Math.cos((m.lat * Math.PI) / 180) || 1e-9
  let nearest: CorridorPolygon | null = null
  let bestD2 = Infinity
  for (const c of corridorPolygons) {
    if (!c.startCoord) continue
    const dx = (c.startCoord[0] - m.lng) * cosLat
    const dy = c.startCoord[1] - m.lat
    const d2 = dx * dx + dy * dy
    if (d2 < bestD2) { bestD2 = d2; nearest = c }
  }
  if (!nearest?.startCoord) return null
  // Scaled-square distance is fine for picking the minimum, but the cap must be
  // in real metres — haversine on the winner, not an approximation.
  const meters = calculateDistance(nearest.startCoord, [m.lng, m.lat])
  return meters <= NEAREST_CORRIDOR_MAX_METERS
    ? { startCoord: nearest.startCoord, startName: nearest.startName }
    : null
}

/**
 * Width (metres) within which two legs count as "the same distance" from the
 * marker, so the `coveredLegs` preference may pick between them.
 *
 * 1 cm. Wide enough to absorb rounding where a marker clamps onto the vertex
 * SHARED by two adjacent legs. Narrow enough to be meaningless geographically: a
 * good civilian GPS fix is ±5 m, so a 1 cm band can never mask a real difference
 * between two legs and the coverage preference can never override actual
 * geometry. Anything materially wider would re-open the defect the
 * `CoveredLegKey` comment documents.
 */
export const LEG_TIE_EPSILON_M = 0.01

/** The line leg `index` is flown along: the drawn track, or the straight line where there is none. */
const legLine = (waypoints: ReadonlyArray<RouteWaypoint>, index: number): ReadonlyArray<[number, number]> =>
  waypoints[index].trackToNext ?? [waypoints[index].coord, waypoints[index + 1].coord]

/** A leg by the index of the waypoint it starts in, and the point's distance to it. */
type NearestLeg = { index: number; distanceM: number }

/**
 * The leg `waypoints[i] → waypoints[i+1]` whose track is nearest to the marker,
 * or null when the route has no leg. Applies no distance cap; the caller does.
 *
 * Geometry only; `legThatMayHoldPhoto` then looks at the rules. The guaranteed
 * floor is the invariant that makes this function correct: the
 * returned leg is never further from the marker than the geometrically nearest
 * leg. `coveredLegs` is consulted ONLY to settle exact ties (see `CoveredLegKey`
 * above for why it must never exclude a leg again); without it a tie goes to the
 * earlier leg.
 *
 * The distance is clamped at the ends of the leg, which gives sensible answers
 * for photos taken before SP (they clamp onto SP, so the SP→TP1 leg wins) or
 * after FP (they clamp onto FP, so the TPn→FP leg wins).
 */
function findNearestLeg(
  m: { lng: number; lat: number },
  waypoints: ReadonlyArray<RouteWaypoint>,
  coveredLegs?: ReadonlySet<string>,
): NearestLeg | null {
  let best: NearestLeg | null = null
  // Coverage of the current best leg. Seeded `true` so the very first
  // candidate always wins outright regardless of its own coverage.
  let bestCovered = true
  for (let index = 0; index < waypoints.length - 1; index++) {
    const from = waypoints[index]
    const to = waypoints[index + 1]
    const distanceM = distanceToPolylineM([m.lng, m.lat], legLine(waypoints, index))
    if (!Number.isFinite(distanceM)) continue
    const covered = !!coveredLegs?.has(legKey(from.name, to.name))
    // Strictly nearer wins. Otherwise, on an exact tie, an uncovered
    // (scenic) leg takes precedence over a covered one — a marker at equal
    // distance from both has already failed the covered leg's polygon test,
    // so the scenic leg is the better explanation.
    const bestM: number = best?.distanceM ?? Infinity
    const strictlyNearer = distanceM < bestM - LEG_TIE_EPSILON_M
    const tiedButUncovered = Math.abs(distanceM - bestM) <= LEG_TIE_EPSILON_M && bestCovered && !covered
    if (strictlyNearer || tiedButUncovered) {
      best = { index, distanceM: Math.min(distanceM, bestM) }
      bestCovered = covered
    }
  }
  return best
}

/**
 * The leg to print for a point outside every corridor whose nearest leg is
 * `nearest`, as the index of the waypoint it starts in.
 *
 * Usually the nearest leg itself. But the first miles after SP and after a turning
 * point hold no photos by the rules. When the nearest point of the leg lies there,
 * the photo belongs to another leg that may hold it, if there is one: the last leg,
 * dashed, crossing the first one 2 NM after SP lost its photos to SP, which printed
 * a wrong turning point and distance (review, 2026-12-29). The same rule as inside a
 * corridor, for a leg that has none.
 *
 * "May hold it" means what a corridor of that leg would contain: beside the part of
 * its track that may hold photos and not further than a corridor reaches on that side.
 * Before that part, or beyond the turning point where the leg ends, does not count,
 * so a photo on the outer side of a turn stays where it was. A leg that has a
 * corridor counts too: outside of a bend, or when its line is drawn backwards, the
 * corridor may miss a place it should cover.
 *
 * Without such a leg the nearest one stays, wrong place or not: it is the best guess
 * for a photo taken somewhere it should not be.
 */
function legThatMayHoldPhoto(
  m: { lng: number; lat: number },
  waypoints: ReadonlyArray<RouteWaypoint>,
  nearest: NearestLeg,
): number {
  const target: [number, number] = [m.lng, m.lat]
  const { photosFromM } = waypoints[nearest.index]
  if (photosFromM === undefined) return nearest.index
  const allowed = nearestBeyond(target, legLine(waypoints, nearest.index), photosFromM)
  // The nearest point is in the part that may hold photos.
  if (allowed && allowed.distanceM <= nearest.distanceM + LEG_TIE_EPSILON_M) return nearest.index

  // The nearest leg takes part as well: it may cross its own first miles.
  return nearestLegHolding(target, waypoints) ?? nearest.index
}

/** Extra width in `isBesideLeg`; in precision a photo on the track itself lies on the very border. */
const BESIDE_RESERVE_M = 1

/**
 * Whether a point lies beside the part of leg `index` that may hold photos, not further
 * than a corridor reaches there. The same for a leg that has no corridor. Measured to the
 * track and not to the drawn corridor, which misses places on the outside of a sharp bend.
 */
export function isBesideLeg(target: [number, number], waypoints: ReadonlyArray<RouteWaypoint>, index: number): boolean {
  const { photosBesideM } = waypoints[index]
  if (!photosBesideM || index >= waypoints.length - 1) return false
  const track = legLine(waypoints, index)
  const beside = nearestBeyond(target, track, corridorStartM(waypoints[index], track))
  // Where photos may lie right behind the point, one in the point itself is beside the leg.
  const isInPoint = beside?.atStart && waypoints[index].photosFromM === 0 && beside.distanceM <= BESIDE_RESERVE_M
  return beside !== null && (!beside.atStart || !!isInPoint) && !beside.atEnd
    && beside.distanceM <= (beside.onLeft ? photosBesideM.left : photosBesideM.right) + BESIDE_RESERVE_M
}

/**
 * The nearest leg whose corridor would contain the point if every leg had one built
 * exactly by the rules, as the index of the waypoint it starts in, or null. `isAsked`
 * can leave legs out.
 */
function nearestLegHolding(
  target: [number, number],
  waypoints: ReadonlyArray<RouteWaypoint>,
  isAsked: (index: number) => boolean = () => true,
): number | null {
  let best: number | null = null
  let bestM = Infinity
  for (let index = 0; index < waypoints.length - 1; index++) {
    const { photosFromM, photosBesideM } = waypoints[index]
    if (photosFromM === undefined || !photosBesideM || !isAsked(index)) continue
    const beside = nearestBeyond(target, legLine(waypoints, index), photosFromM)
    if (!beside || beside.atStart || beside.atEnd) continue
    if (beside.distanceM > (beside.onLeft ? photosBesideM.left : photosBesideM.right)) continue
    if (beside.distanceM < bestM) { best = index; bestM = beside.distanceM }
  }
  return best
}
