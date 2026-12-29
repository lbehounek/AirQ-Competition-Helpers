// Individual @turf subpackages rather than the `@turf/turf` barrel (see
// setSplit/partitionPicksBySet.ts) — same modules, no phantom dependency.
import { point as turfPoint, polygon as turfPolygon } from '@turf/helpers'
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import { distanceToPolylineM } from './polylineDistance'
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
 */
export type RouteWaypoint = {
  name: string
  coord: [number, number]
  trackToNext?: ReadonlyArray<[number, number]>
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
 * For a photo outside every corridor the governing invariant is: it must
 * never be attributed to a leg further away than the geometrically nearest
 * leg. What a corridor decides on its own is described at `matchInsideCorridors`.
 *
 * Build keys as `${from}→${to}`, exactly as written by the `segmentName`
 * template in `generateSegmentedCorridors` (which now uses each waypoint's own
 * name, so a course authored `TP 1` keys as `SP→TP 1`, spaces included).
 */
export type CoveredLegKey = `${string}→${string}`

export function legKey(fromName: string, toName: string): CoveredLegKey {
  return `${fromName}→${toName}` as CoveredLegKey
}

/**
 * How far after a turning point the corridor of the leg BEFORE it still decides.
 *
 * 1 NM: the stretch after a turning point that has no corridor of its own. On a
 * sharp turn that stretch runs back through the end of the previous corridor, so
 * a photo there can be closer to the next leg. Being inside a corridor is the
 * stronger evidence, so the previous leg keeps it.
 */
const NO_CORRIDOR_AFTER_TURN_M = 1852

/**
 * Attribute every point to the leg it lies on. Returns, per point id, the
 * waypoint that leg starts in, or `null` when no leg is near enough.
 *
 * 1. Inside a corridor: see `matchInsideCorridors`.
 * 2. Otherwise the nearest leg, measured to its drawn track.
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

    const nearest = waypoints ? findNearestLeg(m, waypoints, coveredLegs) : null
    const containing = corridorPolygons.filter(c => corridorContains(c, m))
    if (containing.length > 0) {
      out[m.id] = matchInsideCorridors(m, containing, waypoints ?? [], nearest)
    } else if (waypoints && nearest && nearest.distanceM <= NEAREST_CORRIDOR_MAX_METERS) {
      // Every leg competes, covered or not — a photo that overshoots its own
      // corridor by a few dozen metres is still on that leg (see the
      // `CoveredLegKey` doc-comment), and a dashed leg has no corridor at all.
      out[m.id] = legStart(waypoints[nearest.index])
    } else {
      out[m.id] = matchNearestStart(m, corridorPolygons)
    }
  }
  return out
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
 * - when the track of a leg WITHOUT a corridor here is nearer (a dashed leg, or
 *   the first mile after a turn, crossing this corridor), that leg wins.
 *
 * The second exception does not apply at the turn itself, to the leg that follows
 * this corridor: see `NO_CORRIDOR_AFTER_TURN_M`. Tracks are compared only when
 * both legs have one; the straight line of a curved leg may cut through a
 * corridor the crew never leaves.
 */
function matchInsideCorridors(
  m: PointForMatching,
  containing: ReadonlyArray<CorridorPolygon>,
  waypoints: ReadonlyArray<RouteWaypoint>,
  nearest: NearestLeg | null,
): CorridorMatch {
  let corridor = containing[0]
  let corridorLeg = -1
  let corridorM = Infinity
  for (const c of containing) {
    const leg = waypoints.findIndex(w => w.name === c.startName)
    const track = waypoints[leg]?.trackToNext
    const distanceM = track ? distanceToPolylineM([m.lng, m.lat], track) : Infinity
    if (distanceM < corridorM) { corridor = c; corridorLeg = leg; corridorM = distanceM }
  }

  const other = nearest ? waypoints[nearest.index] : undefined
  const comparable = other?.trackToNext !== undefined && Number.isFinite(corridorM)
  if (nearest && other && comparable && nearest.distanceM < corridorM - LEG_TIE_EPSILON_M) {
    const turn = other.coord
    const atTheTurn = nearest.index === corridorLeg + 1 &&
      calculateDistance(turn, [m.lng, m.lat]) <= NO_CORRIDOR_AFTER_TURN_M
    if (!atTheTurn) return legStart(other)
  }
  return { startCoord: corridor.startCoord, startName: corridor.startName }
}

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

/** A leg by the index of the waypoint it starts in, and the point's distance to it. */
export type NearestLeg = { index: number; distanceM: number }

/**
 * The leg `waypoints[i] → waypoints[i+1]` whose track is nearest to the marker,
 * or null when the route has no leg. Applies no distance cap; the caller does.
 *
 * The guaranteed floor is the invariant that makes this function correct: the
 * returned leg is never further from the marker than the geometrically nearest
 * leg. `coveredLegs` is consulted ONLY to settle exact ties (see `CoveredLegKey`
 * above for why it must never exclude a leg again); without it a tie goes to the
 * earlier leg.
 *
 * The distance is clamped at the ends of the leg, which gives sensible answers
 * for photos taken before SP (they clamp onto SP, so the SP→TP1 leg wins) or
 * after FP (they clamp onto FP, so the TPn→FP leg wins).
 *
 * Shared by the answer sheet and by the split into sets, so both use the same
 * line for a leg.
 */
export function findNearestLeg(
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
    const distanceM = distanceToPolylineM([m.lng, m.lat], from.trackToNext ?? [from.coord, to.coord])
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
