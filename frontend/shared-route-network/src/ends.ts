import { lineKind, type Layer } from './classes.ts'
import { distanceM } from './distance.ts'
import { ON_LINE_M } from './nearLines.ts'
import type { LngLat, Network, Snap } from './network.ts'

/** The least room around a leg for a way that goes around, in kilometres: that of a short leg. */
export const SEARCH_MARGIN_KM = 8
/** A longer leg gets this part of its straight length as room ... */
const MARGIN_PART = 0.5
/** ... up to this many kilometres. */
const LARGEST_MARGIN_KM = 20

/**
 * Room around a leg for a way that goes around, in kilometres. The search never leaves it,
 * and whoever loads the tiles for a leg has to ask for exactly this (`TileSource.load`), or
 * the same leg gets another way once more has been loaded.
 *
 * It grows with the leg. With 8 km for every leg a road that swings out was cut off: road 6
 * from Cheb towards Prague (58 km straight) was followed for 45 % only, from 12 km of room
 * on for all of it, and Praha - České Budějovice was 151 km instead of 146. More than 20 km
 * changed none of the legs measured, up to 480 km.
 *
 * Half of the straight length and not less: a line that winds strays far from a short
 * straight line. Of 300 walks of 50 km along one railway, river and power line, 18, 12 and 12
 * had no way with a quarter, and 1, 1 and 0 with a half.
 *
 * In tiles, for a leg heading east: 20 km 30 tiles (0.4 MB) as with 8 km for all, 40 km 70
 * (0.9 MB) instead of 50 (0.6 MB), 60 km 70 as before, 300 km 249 (3.3 MB) instead of 229.
 */
export function searchMarginKm(from: LngLat, to: LngLat): number {
  return Math.min(LARGEST_MARGIN_KM, Math.max(SEARCH_MARGIN_KM, (distanceM([from, to]) / 1000) * MARGIN_PART))
}

/** A rectangle in the units of the map data, 1/100000 of a degree. */
export interface Box { readonly west: number; readonly south: number; readonly east: number; readonly north: number }

/**
 * The rectangle around two points with a margin. The search stays inside it. Never wider
 * than what `tilesAround` loads for the same points and margin, in whichever order they are
 * given: the margin to the east is measured at the latitude nearer to the equator.
 */
export function boxAround(from: LngLat, to: LngLat, marginKm: number): Box {
  const high = (marginKm / 111.2) * 100_000
  const wide = high / Math.cos((Math.min(Math.abs(from[1]), Math.abs(to[1])) * Math.PI) / 180)
  return {
    west: Math.min(from[0], to[0]) * 100_000 - wide, east: Math.max(from[0], to[0]) * 100_000 + wide,
    south: Math.min(from[1], to[1]) * 100_000 - high, north: Math.max(from[1], to[1]) * 100_000 + high,
  }
}

/** Whether a place in the units of the data lies in a box. */
export const isInside = ({ west, south, east, north }: Box, x: number, y: number): boolean => x >= west && x <= east && y >= south && y <= north

/**
 * Up to this far from the point the other carriageway of the road it lies on is a place to
 * begin as well. It is 12 m away in the median, 15 m for nine of ten and 40 m for 99 of 100
 * places of a motorway. With the nearest line only, 14 of 56 legs along a motorway ended with
 * a hook through the last junction to get onto the "right" carriageway.
 */
const SAME_ROAD_M = 40
/**
 * Lines up to this much farther than the nearest one are the line the point lies on as well.
 * The data are simplified by 5 m, so nearer than that nobody can tell which of two it is.
 */
const SAME_LINE_M = 5
/** A metre between the point and the line it begins on costs this much; it chooses among the lines the point lies on. */
const HOP_COST = 3
/**
 * What beginning on another line than the one the point lies on costs: more than any way in
 * the data is long, so such a line is taken only when nothing at all leads from the point's
 * own line. A price per metre cannot do that. A hop of 20 m to the main road beside a street
 * saves 0.6 m on every metre of a long leg, and a hop of 12 m to the other carriageway must
 * stay cheaper than 500 m through a junction, so no price is right for both.
 */
const LAST_RESORT_M = 10_000_000
/** How many lines around a point are looked at. */
const TRIED = 24

/**
 * A place where a way can begin or end: on a line within reach of its point. `costM` is what
 * beginning there costs, `isOwn` whether it is the line the point lies on.
 */
export interface Joint { readonly snap: Snap; readonly costM: number; readonly isOwn: boolean }

/**
 * Where a way along `along` can begin or end at a place; empty when the place lies on no line.
 *
 * A point lies on a line up to ON_LINE_M from it, and a way exists only between two points
 * that do: nothing may jump from a point. It lies on the NEAREST line (and on what cannot be
 * told from it: SAME_LINE_M, the other carriageway of the same road number, the other tracks
 * of a railway). Other lines within ON_LINE_M are a last resort, for a point on a piece that
 * leads nowhere. Until 2027-01-01 the search weighed 3 m of hop against the class of the road,
 * and a point on a III. class road began its way on another road up to 1.5 km away.
 *
 * Only lines with both ends in `box` count, as in the search itself.
 */
export function jointsAt(network: Network, along: Layer | 'mix', place: LngLat, box: Box): Joint[] {
  const { edges, nodeX, nodeY, numberSets } = network
  const near = network.nearest(place, SAME_ROAD_M, TRIED).filter(({ edge }) => {
    const { a, b } = edges[edge]
    return isInside(box, nodeX[a], nodeY[a]) && isInside(box, nodeX[b], nodeY[b])
  })
  const on = near.filter(({ gapM }) => gapM <= ON_LINE_M)
  if (!on.length) return []
  const layerOf = ({ edge }: Snap) => lineKind(along, edges[edge].kind).layer
  const numbersOf = (snaps: readonly Snap[]) => new Set(snaps.flatMap((snap) => (layerOf(snap) === 'road' ? numberSets[edges[snap.edge].numbers] : [])))
  /** The other carriageways: roads within SAME_ROAD_M that share a number with one of `snaps`. */
  const sameRoadAs = (snaps: readonly Snap[]) => {
    const numbers = numbersOf(snaps)
    return near.filter((snap) => layerOf(snap) === 'road' && numberSets[edges[snap.edge].numbers].some((number) => numbers.has(number)))
  }
  const nearest = on.filter(({ gapM }) => gapM <= on[0].gapM + SAME_LINE_M)
  // The tracks of a railway are one line to a pilot, and a way may need the other one.
  const tracks = nearest.some((snap) => layerOf(snap) === 'rail') ? on.filter((snap) => layerOf(snap) === 'rail') : []
  const own = new Set([...nearest, ...tracks, ...sameRoadAs(nearest)])
  return [...new Set([...on, ...sameRoadAs(on)])].map((snap) => {
    const isOwn = own.has(snap)
    return { snap, isOwn, costM: snap.gapM * HOP_COST + (isOwn ? 0 : LAST_RESORT_M) }
  })
}

/** The road numbers a point lies on, by the places where its way can begin. */
export function numbersAt(network: Network, along: Layer | 'mix', joints: readonly Joint[]): Set<string> {
  return new Set(joints.flatMap(({ snap, isOwn }) => {
    const edge = network.edges[snap.edge]
    return isOwn && lineKind(along, edge.kind).layer === 'road' ? network.numberSets[edge.numbers] : []
  }))
}
