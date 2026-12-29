// Cuts the drawn course into one piece of track per leg, so that a photo can be
// assigned to a leg by the line the crew really flies instead of by the straight
// line between the two turning points (LMC-N01).

import type { GeoJSON } from 'geojson'
import { buildContinuousTrackWithSources, calculateDistance, type LonLatAlt } from './segments'
import { nearestOnPiece } from './polylineDistance'

type LonLat = [number, number]

/**
 * How far from the drawn track a waypoint may lie and still be placed on it.
 * Same limit as the snapping of labels in preciseCorridor.ts. A waypoint
 * further away has no track of its own, so its legs stay straight lines.
 */
const MAX_WAYPOINT_OFFSET_M = 500

/**
 * Price of leaving a waypoint off the track, in the same unit as an offset
 * (metres). Higher than any allowed offset, so a waypoint is given up only when
 * the route order leaves no place for it.
 */
const SKIP_COST_M = 2 * MAX_WAYPOINT_OFFSET_M

/** A place on the track: the piece `track[index] → track[index + 1]` and the position on it (0..1). */
type TrackPosition = { index: number; t: number; offsetM: number }

/** Position as one number that grows along the track. */
const along = (p: TrackPosition): number => p.index + p.t

/**
 * Every place where the drawn track comes closest to `waypoint`, in track order.
 *
 * There can be more than one: a course that crosses itself or passes near itself
 * passes the waypoint several times, and only the order of the whole route tells
 * which pass is meant. Straight joins over missing geometry (`gapAfterIndex`)
 * are not drawn track, so nothing is placed on them.
 */
function candidatePositions(track: LonLatAlt[], gapAfterIndex: boolean[], waypoint: LonLat): TrackPosition[] {
  const nearest = Array.from({ length: track.length - 1 }, (_, i) =>
    gapAfterIndex[i] ? null : nearestOnPiece(waypoint, track[i], track[i + 1]))
  const out: TrackPosition[] = []
  nearest.forEach((here, index) => {
    if (!here || here.distanceM > MAX_WAYPOINT_OFFSET_M) return
    // Only local minima: the neighbouring pieces of the same pass are not places
    // of their own.
    if (here.distanceM > (nearest[index - 1]?.distanceM ?? Infinity)) return
    if (here.distanceM > (nearest[index + 1]?.distanceM ?? Infinity)) return
    const position = { index, t: here.t, offsetM: here.distanceM }
    // The vertex shared by two pieces is found twice.
    const previous = out[out.length - 1]
    if (previous && along(position) - along(previous) < 1e-6) return
    out.push(position)
  })
  return out
}

/**
 * Place the waypoints on the track so that their order on the track is the order
 * of the route, with the smallest total offset. Returns one position per
 * waypoint, `null` for one that has no place in that order.
 *
 * WHY not simply the nearest place for each: where the course crosses itself the
 * nearest place can be the other pass, and the leg would then contain a whole
 * loop that belongs to other legs. Offsets are compared in whole metres, so that
 * at a crossing rounding noise does not decide; the earlier pass then wins.
 */
function placeWaypoints(candidates: TrackPosition[][]): (TrackPosition | null)[] {
  type Node = { waypoint: number; position: TrackPosition; cost: number; previous: Node | null }
  const nodes: Node[] = []
  let best: Node | null = null
  let bestTotal = Infinity
  candidates.forEach((positions, waypoint) => {
    const earlier = nodes.slice()
    for (const position of positions) {
      let cost = waypoint * SKIP_COST_M
      let previous: Node | null = null
      for (const node of earlier) {
        if (along(node.position) > along(position)) continue
        const viaNode = node.cost + (waypoint - node.waypoint - 1) * SKIP_COST_M
        if (viaNode < cost) { cost = viaNode; previous = node }
      }
      const node: Node = { waypoint, position, cost: cost + Math.round(position.offsetM), previous }
      nodes.push(node)
      const total = node.cost + (candidates.length - 1 - waypoint) * SKIP_COST_M
      if (total < bestTotal) { bestTotal = total; best = node }
    }
  })
  const out = candidates.map((): TrackPosition | null => null)
  for (let node = best as Node | null; node; node = node.previous) out[node.waypoint] = node.position
  return out
}

/**
 * The same waypoint as the end of one leg and as the start of the next.
 *
 * They differ only when the course is drawn as separate lines and the waypoint
 * lies in the space between two of them: the leg before it ends with the first
 * line, the leg after it starts with the second. With one shared position the
 * space would belong to a single leg, on both sides of the turn.
 */
function sidesOfWaypoint(
  track: LonLatAlt[],
  gapAfterIndex: boolean[],
  waypoint: LonLat,
  position: TrackPosition,
): { arriving: TrackPosition; leaving: TrackPosition } {
  const { index, t } = position
  /** Track vertex `vertex` as a position on `piece`, or null when it is too far to be this waypoint. */
  const atVertex = (vertex: number, piece: number, tOnPiece: number): TrackPosition | null => {
    if (piece < 0 || piece > track.length - 2) return null
    const offsetM = calculateDistance(track[vertex], waypoint)
    return offsetM <= MAX_WAYPOINT_OFFSET_M ? { index: piece, t: tOnPiece, offsetM } : null
  }
  const startsLine = t === 0 && index > 0 && gapAfterIndex[index - 1]
  const endsLine = t === 1 && gapAfterIndex[index + 1] === true
  return {
    arriving: (startsLine ? atVertex(index - 1, index - 2, 1) : null) ?? position,
    leaving: (endsLine ? atVertex(index + 2, index + 2, 0) : null) ?? position,
  }
}

/**
 * The drawn track between two positions, as a list of its unbroken lines.
 * One line when nothing is missing in between.
 */
function linesBetween(track: LonLatAlt[], gapAfterIndex: boolean[], from: TrackPosition, to: TrackPosition): LonLat[][] {
  const pointAt = ({ index, t }: TrackPosition): LonLat => [
    track[index][0] + (track[index + 1][0] - track[index][0]) * t,
    track[index][1] + (track[index + 1][1] - track[index][1]) * t,
  ]
  const lines: LonLat[][] = [[pointAt(from)]]
  for (let vertex = from.index + 1; vertex <= to.index; vertex++) {
    if (gapAfterIndex[vertex - 1]) lines.push([])
    lines[lines.length - 1].push([track[vertex][0], track[vertex][1]])
  }
  lines[lines.length - 1].push(pointAt(to))
  return lines
}

/**
 * Join the lines of one leg over the missing pieces, leaving out lines that do
 * not belong to it.
 *
 * A course file can hold a line that is not part of the route (a diversion, a
 * border) stored between two legs. Joining everything in file order would give
 * that line to a leg and attract photos to it. The choice is the chain with the
 * least undrawn distance: a real part of the leg shortens it, a line elsewhere
 * makes it longer. The first and the last line hold the waypoints and always stay.
 */
function joinLines(lines: LonLat[][]): LonLat[] {
  const undrawn: number[] = [0]
  const cameFrom: number[] = [-1]
  for (let k = 1; k < lines.length; k++) {
    undrawn[k] = Infinity
    for (let j = 0; j < k; j++) {
      const previous = lines[j]
      const total = undrawn[j] + calculateDistance(previous[previous.length - 1], lines[k][0])
      if (total < undrawn[k]) { undrawn[k] = total; cameFrom[k] = j }
    }
  }
  const chain: LonLat[][] = []
  for (let k = lines.length - 1; k >= 0; k = cameFrom[k]) chain.unshift(lines[k])
  return chain.flat()
}

/**
 * The drawn track of every leg `waypoints[i] → waypoints[i + 1]`, or `null` where
 * the file has no usable track for it (the caller then uses the straight line).
 * Each track starts and ends exactly in the waypoints, so neighbouring legs meet.
 *
 * `null` happens for a waypoint more than 500 m from any line, and for a course
 * whose lines are stored in another order or direction than they are flown;
 * corridors cannot be built for those either and the map says so.
 */
export function buildLegTracks(course: GeoJSON, waypoints: ReadonlyArray<{ coord: LonLat }>): (LonLat[] | null)[] {
  const { track, gapAfterIndex } = buildContinuousTrackWithSources(course)
  const legs = waypoints.slice(1)
  if (track.length < 2) return legs.map(() => null)

  const placed = placeWaypoints(waypoints.map(w => candidatePositions(track, gapAfterIndex, w.coord)))
  const sides = placed.map((position, i) =>
    position && sidesOfWaypoint(track, gapAfterIndex, waypoints[i].coord, position))
  return legs.map((next, i) => {
    const from = sides[i]?.leaving
    const to = sides[i + 1]?.arriving
    if (!from || !to || along(from) > along(to)) return null
    return [waypoints[i].coord, ...joinLines(linesBetween(track, gapAfterIndex, from, to)), next.coord]
  })
}
