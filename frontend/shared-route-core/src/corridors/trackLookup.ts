// Questions about the whole track, asked for every turning point. Turf answers them
// too, but on a course of thousands of points, or with thousands of lines drawn beside
// it, that froze the page for a second or more (review, 2026-12-29).

import type { Position } from 'geojson'
import { lineString, point } from '@turf/helpers'
import { getCoord } from '@turf/invariant'
import { nearestPointOnLine } from '@turf/nearest-point-on-line'
import { nearestOnPiece } from './polylineDistance'
import { calculateDistance, type LonLatAlt } from './segments'

const EARTH_RADIUS_M = 6_371_000

/** A position without its altitude. */
const lonLat = (p: LonLatAlt | Position): [number, number] => [p[0], p[1]]

/**
 * The point of `track` nearest to `target` and the number of the piece it lies on (or
 * of the next one when it is the end of the piece). The same answer as turf's
 * `nearestPointOnLine` over the whole track.
 *
 * The distances are first estimated in a flat frame, and turf measures only the
 * pieces that can be the nearest.
 */
export function nearestOnTrack(track: readonly LonLatAlt[], target: LonLatAlt): { coord: [number, number]; index: number } {
  const at = lonLat(target)
  // How much the flat estimate may be wrong. It grows with the distance, and a long
  // piece is a straight line on the map but an arc on the globe: 100 km from west to
  // east is about 230 m apart in the middle at 50° N. Several times that is allowed.
  const atLeastM = new Float64Array(track.length - 1)
  let nearestM = Infinity
  for (let i = 0; i < atLeastM.length; i++) {
    const { distanceM } = nearestOnPiece(at, track[i], track[i + 1])
    const errorM = 1 + 0.05 * distanceM + calculateDistance(track[i], track[i + 1]) ** 2 / EARTH_RADIUS_M
    atLeastM[i] = distanceM - errorM
    nearestM = Math.min(nearestM, distanceM + errorM)
  }

  let best = { coord: lonLat(track[0]), index: 0 }
  let bestKm = Infinity
  atLeastM.forEach((lowestM, i) => {
    if (lowestM > nearestM) return
    const piece = lineString([lonLat(track[i]), lonLat(track[i + 1])])
    const found = nearestPointOnLine(piece, point(at))
    if (found.properties.pointDistance >= bestKm) return
    bestKm = found.properties.pointDistance
    best = { coord: lonLat(getCoord(found)), index: i + found.properties.segmentIndex }
  })
  return best
}

/**
 * How far past its end a piece still crosses, as a share of its length. A gate usually
 * goes exactly through a vertex of the track, where rounding alone decides whether the
 * crossing lies on the piece before, on the piece after, or on neither. A tenth of a
 * millimetre on a piece of 100 km.
 */
const END_RESERVE = 1e-9

/** The point where the pieces `a → b` and `c → d` cross on the map, or null. */
function crossingOf(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): [number, number] | null {
  // From left to right, and the piece that begins further right first: the order turf
  // calculates in, so that the result is the same to the last digit.
  const isLeft = (p: [number, number], q: [number, number]) => (p[0] !== q[0] ? p[0] < q[0] : p[1] <= q[1])
  const [track, gate] = [isLeft(a, b) ? [a, b] : [b, a], isLeft(c, d) ? [c, d] : [d, c]]
  const [[p, q], [r, s]] = isLeft(track[0], gate[0]) ? [gate, track] : [track, gate]
  const [pqX, pqY, rsX, rsY] = [q[0] - p[0], q[1] - p[1], s[0] - r[0], s[1] - r[1]]
  const cross = rsY * pqX - rsX * pqY
  if (cross === 0) return null
  const alongPq = (rsX * (p[1] - r[1]) - rsY * (p[0] - r[0])) / cross
  const alongRs = (pqX * (p[1] - r[1]) - pqY * (p[0] - r[0])) / cross
  const isInside = (share: number) => share >= -END_RESERVE && share <= 1 + END_RESERVE
  return isInside(alongPq) && isInside(alongRs) ? [p[0] + alongPq * pqX, p[1] + alongPq * pqY] : null
}

/**
 * Every point where `gate` crosses `track`. One that lies in a vertex can be there
 * more than once.
 *
 * WHY not turf's `lineIntersect`: over a whole track it can miss a crossing. In
 * RF_RED.kml with its lines stored in another order it missed the one at FP and
 * offered another, 308 m away, as the finish (2026-12-29). It is also slow, because it
 * sorts all points of the track for every gate.
 */
export function crossingsOf(track: readonly LonLatAlt[], gate: readonly LonLatAlt[]): [number, number][] {
  const crossings: [number, number][] = []
  for (let i = 1; i < track.length; i++) {
    for (let k = 1; k < gate.length; k++) {
      const crossing = crossingOf(lonLat(track[i - 1]), lonLat(track[i]), lonLat(gate[k - 1]), lonLat(gate[k]))
      if (crossing) crossings.push(crossing)
    }
  }
  return crossings
}
