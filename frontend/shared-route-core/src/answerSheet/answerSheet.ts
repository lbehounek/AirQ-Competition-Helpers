// The numbers of the answer sheet: how far a photo or a sign lies from the start of
// its leg, and the name of the point the leg starts at.

import { roundedIn, type LengthUnit } from '@airq/shared-discipline'
import type { CorridorMatch, RouteWaypoint } from '../corridors/matchPoints'
import { placeOnLeg } from '../corridors/placeOnLeg'
import { calculateDistance } from '../corridors/segments'

/** A photo or a sign on the map. */
type Placed = Readonly<{ id: string; lng: number; lat: number }>

/** The leg of each point by its id, as `CourseMatcher.match` returns it. */
type Matches = Readonly<Record<string, CorridorMatch | null>>

/**
 * Distance from the start of the leg in the unit of the discipline, two decimals, by the id
 * of the point: straight from the point before, which is what the judges ask for (for the
 * ultralights art. 2.8.7(g)(3) of LAA, rounded as 2.8.2(a) says). Null for a point that lies on no leg, or on one whose start is not known.
 */
export function distancesIn(points: readonly Placed[], matches: Matches, unit: LengthUnit): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  for (const m of points) {
    const match = matches[m.id]
    if (!match || !match.startCoord) { out[m.id] = null; continue }
    const meters = calculateDistance([match.startCoord[0], match.startCoord[1], 0], [m.lng, m.lat, 0])
    out[m.id] = roundedIn(meters, unit)
  }
  return out
}

/** The name of the point the leg starts at, by the id of the photo or sign; null when there is none. */
export function fromPointNames(points: readonly Placed[], matches: Matches): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const m of points) {
    const match = matches[m.id]
    out[m.id] = match ? (match.startName || null) : null
  }
  return out
}

/**
 * How far each photo or sign lies from the axis of its leg, in whole metres, by its id: the
 * number the rules of the ultralights limit (art. 2.8.7(a), (b)). Null where no leg is known.
 */
export function besideAxisM(points: readonly Placed[], matches: Matches, waypoints: readonly RouteWaypoint[]): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  for (const m of points) {
    const place = placeOnLeg([m.lng, m.lat], matches[m.id], waypoints)
    out[m.id] = place ? Math.round(place.besideM) : null
  }
  return out
}
