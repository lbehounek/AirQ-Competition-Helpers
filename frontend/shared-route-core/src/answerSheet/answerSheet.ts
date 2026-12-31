// The numbers of the answer sheet: how far a photo or a sign lies from the start of
// its leg, and the name of the point the leg starts at.

import type { CorridorMatch } from '../corridors/matchPoints'
import { calculateDistance } from '../corridors/segments'

/** A photo or a sign on the map. */
type Placed = Readonly<{ id: string; lng: number; lat: number }>

/** The leg of each point by its id, as `CourseMatcher.match` returns it. */
type Matches = Readonly<Record<string, CorridorMatch | null>>

const NM = 1852

/**
 * Distance from the start of the leg in nautical miles, two decimals, by the id of the
 * point. Null for a point that lies on no leg, or on one whose start is not known.
 */
export function distancesNm(points: readonly Placed[], matches: Matches): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  for (const m of points) {
    const match = matches[m.id]
    if (!match || !match.startCoord) { out[m.id] = null; continue }
    const meters = calculateDistance([match.startCoord[0], match.startCoord[1], 0], [m.lng, m.lat, 0])
    out[m.id] = Math.round((meters / NM) * 100) / 100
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
