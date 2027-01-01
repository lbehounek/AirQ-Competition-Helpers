import { LAYERS, type Layer } from './classes.ts'
import { distanceM } from './distance.ts'
import { toLngLat, type LngLat, type Network } from './network.ts'

/**
 * Up to this far from a line a turning point lies on it. One number for everything that can be
 * followed: the lines are drawn in the middle and simplified by 5 m, the other carriageway of a
 * motorway is 12 m away, and 50 m would already reach the parallel street (measured 2027-01-01).
 *
 * A way may begin and end only on a line. Until 2027-01-01 it was 4 km, and a leg jumped across
 * the fields to a power line and back.
 */
export const ON_LINE_M = 25

/** Farther than this a line is of no use as a place to move the point to. */
export const NEAR_M = 1000

/** The nearest line of one layer: how far it is, and its place nearest to the point. */
export interface NearLine { readonly along: Layer; readonly distanceM: number; readonly at: LngLat }

/**
 * What lies near a place, one line per layer, the nearest first. At most `NEAR_M` away. Says why
 * a leg cannot go along something, and where its point would have to be.
 */
export function nearLines(networks: Partial<Record<Layer, Network>>, place: LngLat): NearLine[] {
  return LAYERS.flatMap((along) => {
    const [snap] = networks[along]?.nearest(place, NEAR_M, 1) ?? []
    if (!snap) return []
    // To the grid of the map data, about 1 m: the place is stored and shown as a turning point.
    const at = toLngLat(Math.round(snap.x), Math.round(snap.y))
    return [{ along, distanceM: distanceM([place, at]), at }]
  }).sort((a, b) => a.distanceM - b.distanceM)
}
