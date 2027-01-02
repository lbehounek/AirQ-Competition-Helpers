import type { GeoJSON } from 'geojson'
import { toMetres } from '@airq/shared-discipline'
import { buildLegTracks, legTracksOf } from './legTracks'
import type { RouteWaypoint } from './matchPoints'
import type { DisciplineConfig } from './preciseCorridor'

/**
 * Build the ordered route-waypoint list (SP, TP1, TP2, …, TPn, FP) used to
 * find the leg a photo lies on in `matchPointsToCorridors` (feedback
 * 2026-05-03) and to split the photos into sets. Extracted from `App.tsx` so the ordering rule and the
 * NaN-coord filter are unit-testable without mounting the React tree.
 *
 * Input is whatever shape `session.exactPoints` carries — typically a
 * GeoJSON `FeatureCollection`, but the call site historically casts it
 * through `as any` so we accept `unknown` and defensively pull out the
 * `features` array.
 *
 * Filters dropped on each feature:
 *   • `properties.role` must be `'exact'`
 *   • `properties.name` must be a non-empty string
 *   • `geometry.coordinates[0..1]` must coerce to finite numbers — round-5
 *     fix: `Number("abc")` → NaN was previously pushed straight through to
 *     the distance function, which propagates NaN silently and excluded the
 *     bad leg from leg-projection without any signal to the user. With the
 *     filter we drop the malformed waypoint and `console.warn` so the
 *     issue is visible during a KML import that has bad coords.
 *
 * Sort: SP first, FP last, TPs sorted numerically in between (so "TP10"
 * sorts after "TP9", not lex-sorted). Names that don't fit the pattern
 * (rare authoring quirk) fall after the numeric block — leg projection
 * skips unknown adjacency anyway because perpendicular distances will be
 * larger than to the real legs.
 *
 * `course` is the route as parsed from the file (`session.geojson`). With it each
 * waypoint also carries the drawn track of the leg that starts in it. It is
 * derived here and not stored, so a competition saved by an older version gets it
 * too. Without it, or when the track cannot be read, the legs are straight lines.
 *
 * `rules` say how far after each waypoint a leg may hold photos (`photosFromM`) and
 * how far beside its track (`photosBesideM`).
 */
export function buildRouteWaypoints(
  exactPoints: unknown,
  course?: GeoJSON | null,
  rules?: DisciplineConfig,
): RouteWaypoint[] {
  const out: RouteWaypoint[] = []
  const features = (exactPoints as { features?: unknown })?.features
  if (!Array.isArray(features)) return out
  for (const f of features) {
    const role = (f as { properties?: { role?: unknown } })?.properties?.role
    const name = (f as { properties?: { name?: unknown } })?.properties?.name
    const coords = (f as { geometry?: { coordinates?: unknown } })?.geometry?.coordinates
    if (role !== 'exact' || typeof name !== 'string' || !name) continue
    if (!Array.isArray(coords) || coords.length < 2) continue
    const lng = Number(coords[0])
    const lat = Number(coords[1])
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
      console.warn('[buildRouteWaypoints] dropping waypoint with non-finite coords:', name, coords)
      continue
    }
    out.push({ name, coord: [lng, lat] })
  }
  const tpNum = (s: string) => {
    const m = s.match(/(\d+)/)
    return m ? parseInt(m[1], 10) : NaN
  }
  out.sort((a, b) => {
    if (a.name === b.name) return 0
    if (a.name === 'SP') return -1
    if (b.name === 'SP') return 1
    if (a.name === 'FP') return 1
    if (b.name === 'FP') return -1
    const an = tpNum(a.name)
    const bn = tpNum(b.name)
    if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn
    return a.name.localeCompare(b.name)
  })
  const route = rules
    ? out.map(w => ({
        ...w,
        photosFromM: toMetres(w.name === 'SP' ? rules.spAfter : rules.tpAfter, rules.unit),
        photosBesideM: { left: rules.leftDistanceM, right: rules.rightDistanceM },
        ...(rules.laaWords ? { laaWords: rules.laaWords } : {}),
      }))
    : out
  return course ? withLegTracks(route, course) : route
}

/** Copy of `waypoints` where each one also has the drawn track to the next, when there is one. */
function withLegTracks(waypoints: RouteWaypoint[], course: GeoJSON): RouteWaypoint[] {
  try {
    const tracks = buildLegTracks(course, waypoints)
    return waypoints.map((w, i) => {
      const trackToNext = tracks[i]
      return trackToNext ? { ...w, trackToNext } : w
    })
  } catch (err) {
    // Runs while the page renders. A stored course with a malformed line must
    // not take the whole map down; straight legs are still usable.
    console.error('[buildRouteWaypoints] the track of the legs could not be read:', err)
    return waypoints
  }
}

/**
 * How many lines the course has when they are too many to look for the legs along them,
 * else null. The legs are then straight lines, which the user has to be told.
 */
export function tooManyLinesIn(exactPoints: unknown, course: GeoJSON): number | null {
  try {
    return legTracksOf(course, buildRouteWaypoints(exactPoints)).tooManyLines
  } catch {
    // Reported by `withLegTracks`, which reads the same tracks right after this.
    return null
  }
}
