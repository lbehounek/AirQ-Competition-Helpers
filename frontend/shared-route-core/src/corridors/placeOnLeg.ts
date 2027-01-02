// Where a photo or a sign lies on the leg it belongs to: how far beside the line of the leg
// and how far along it. One place, because the window of a photo shows these numbers and the
// checks of a discipline compare the very same ones with their limits.

import type { CourseMatcher } from './courseMatcher'
import { matchedLegIndex, type CorridorMatch, type RouteWaypoint } from './matchPoints'
import { nearestOnPiece } from './polylineDistance'
import { calculateDistance } from './segments'

type LonLat = [number, number]

/** A place on its leg. Lengths in metres, not rounded. */
export interface PlaceOnLeg {
  /** The number of the leg from 0, which is also that of the waypoint it starts in. */
  readonly index: number
  readonly from: RouteWaypoint
  readonly to: RouteWaypoint
  /** The line of the leg: its drawn track, or the straight line between the two waypoints. */
  readonly line: readonly LonLat[]
  /** From the nearest place of the line. */
  readonly besideM: number
  /** From the start of the leg along its line to that nearest place. */
  readonly alongM: number
}

/** How far a place is from a line, and how far along the line its nearest place is. */
function besideLine(at: LonLat, line: readonly LonLat[]): { besideM: number; alongM: number } {
  let best = { besideM: Infinity, alongM: 0 }, passedM = 0
  for (let i = 1; i < line.length; i += 1) {
    const { distanceM, t } = nearestOnPiece(at, line[i - 1], line[i]), lengthM = calculateDistance(line[i - 1], line[i])
    if (distanceM < best.besideM) best = { besideM: distanceM, alongM: passedM + t * lengthM }
    passedM += lengthM
  }
  return best
}

/**
 * The place on the leg a match names (`CourseMatcher.match`, the leg the answer sheet prints),
 * so that a window, a check and the sheet never speak of different turning points. Null
 * without a match, and for a course nobody can measure.
 */
export function placeOnLeg(at: LonLat, match: CorridorMatch | null | undefined, waypoints: readonly RouteWaypoint[]): PlaceOnLeg | null {
  const index = match ? matchedLegIndex(match, waypoints) : -1
  const [from, to] = [waypoints[index], waypoints[index + 1]]
  if (!from || !to) return null
  const line = from.trackToNext ?? [from.coord, to.coord]
  return { index, from, to, line, ...besideLine(at, line) }
}

/** The same for an object that has not been matched yet. */
export const placeOnCourse = (id: string, at: LonLat, { waypoints, match }: Pick<CourseMatcher, 'waypoints' | 'match'>): PlaceOnLeg | null =>
  placeOnLeg(at, match([{ id, lng: at[0], lat: at[1] }])[id], waypoints)
