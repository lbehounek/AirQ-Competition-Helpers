// Everything needed to say which leg a photo belongs to, built from a stored route.
//
// One place on purpose: the answer sheet prints the leg and the split into sets
// follows it. When each worked it out on its own, a photo was printed "from CP 12"
// and still sent to the sheet that starts at CP 13 (review, 2026-12-29).

import type { GeoJSON } from 'geojson'
import { buildRouteWaypoints } from './buildRouteWaypoints'
import { extractEndName, extractStartName } from './extractStartName'
import { isPoint } from './isPoint'
import {
  legKey,
  matchPointsToCorridors,
  type CorridorMatch,
  type CorridorPolygon,
  type PointForMatching,
  type RouteWaypoint,
} from './matchPoints'
import type { DisciplineConfig } from './preciseCorridor'

type LonLat = [number, number]

/** The parts of a stored competition that describe its course. */
export type StoredCourse = {
  geojson?: GeoJSON | null
  exactPoints?: GeoJSON | null
  leftSegments?: GeoJSON | null
  rightSegments?: GeoJSON | null
}

export type CourseMatcher = {
  /** SP, turning points and FP in the order of flight, each with the track of its leg. */
  waypoints: RouteWaypoint[]
  corridors: CorridorPolygon[]
  /** Legs that have a corridor; see `CoveredLegKey` for what this may decide. */
  coveredLegs: ReadonlySet<string>
  /** The leg of every point, by its id; null for a point that belongs to none. */
  match: (points: ReadonlyArray<PointForMatching>) => Record<string, CorridorMatch | null>
}

/** The lines of a stored collection by the name of their corridor, as plain [lng, lat] pairs. */
function sidesByCorridor(collection: GeoJSON | null | undefined): Map<string, LonLat[]> {
  type Side = { properties?: { segment?: string } | null; geometry?: { coordinates?: unknown } | null }
  const sides = new Map<string, LonLat[]>()
  for (const side of (collection as unknown as { features?: Side[] } | null)?.features ?? []) {
    const name = side.properties?.segment
    if (!name) continue
    // Runs while the page renders, so one point that is none (`null` in an opened file)
    // must not throw: the competition could never be shown again (2026-12-30).
    const stored = side.geometry?.coordinates
    sides.set(name, (Array.isArray(stored) ? stored : []).filter(isPoint).map((c): LonLat => [c[0], c[1]]))
  }
  return sides
}

/** The corridors as closed rings. One with a side missing or shorter than two points is left out. */
function corridorPolygons(course: StoredCourse, waypoints: readonly RouteWaypoint[]): CorridorPolygon[] {
  const leftSides = sidesByCorridor(course.leftSegments)
  const rightSides = sidesByCorridor(course.rightSegments)
  // The last one wins for a repeated name.
  const coordByName = new Map(waypoints.map(w => [w.name, w.coord]))
  return [...leftSides].flatMap(([name, left]): CorridorPolygon[] => {
    const right = rightSides.get(name)
    if (!right || left.length < 2 || right.length < 2) return []
    const outline = [...left, ...right.slice().reverse()]
    const [first, last] = [outline[0], outline[outline.length - 1]]
    const ring = first[0] === last[0] && first[1] === last[1] ? outline : [...outline, first]
    const lngs = ring.map(c => c[0])
    const lats = ring.map(c => c[1])
    const startName = extractStartName(name)
    return [{
      name,
      ring,
      bbox: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
      startName,
      startCoord: coordByName.get(startName),
    }]
  })
}

/** Build the matcher of a course flown by `rules`. A competition without a route gives one that matches nothing. */
export function buildCourseMatcher(course: StoredCourse | null | undefined, rules: DisciplineConfig): CourseMatcher {
  const waypoints = buildRouteWaypoints(course?.exactPoints, course?.geojson, rules)
  const corridors = course ? corridorPolygons(course, waypoints) : []
  // Built from the corridor names, so a change of their template only needs the
  // parsers in extractStartName.ts.
  const coveredLegs = new Set<string>(corridors.flatMap(c => {
    const from = extractStartName(c.name)
    const to = extractEndName(c.name)
    return from && to ? [legKey(from, to)] : []
  }))
  return {
    waypoints,
    corridors,
    coveredLegs,
    match: points => matchPointsToCorridors(points, corridors, waypoints, coveredLegs),
  }
}
