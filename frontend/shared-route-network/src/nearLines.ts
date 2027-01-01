import { LAYERS, type Layer } from './classes.ts'
import { toLngLat, type LngLat, type Network, type Snap } from './network.ts'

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

/**
 * So many separate lines of one layer are told at most. The nearest one may be a siding or a
 * branch that leads nowhere, and the line meant runs behind it. Each costs a search or two.
 */
const LINES_OF_A_LAYER = 3

/**
 * A line near a place: how far it is, and its own place nearest to that one. The distance is the
 * one the search goes by (`Snap.gapM`), not that to `at`, which is rounded to the grid: with two
 * measures a point could lie on a line here and beside it there, and its leg was told nothing true.
 */
export interface NearLine { readonly along: Layer; readonly distanceM: number; readonly at: LngLat }

/** The place of a snap. To the grid of the map data, about 1 m: it is stored and shown as a turning point. */
const placeOf = ({ x, y }: Snap): LngLat => toLngLat(Math.round(x), Math.round(y))

/**
 * The places of the nearest separate lines of one network, the nearest first. Edges that meet
 * near the place are one line: whoever stands on one can go on along the other, so for roads
 * there is hardly ever a second one. And a line that runs through a place already taken, as the
 * other track of a railway does, is nothing new either: a point put there lies on both.
 */
function separatePlaces(network: Network, place: LngLat): { at: LngLat; distanceM: number }[] {
  const near = network.nearest(place, NEAR_M, Infinity), open = new Set(near.map(({ edge }) => edge)), places: { at: LngLat; distanceM: number }[] = []
  for (const snap of near) {
    if (!open.has(snap.edge)) continue
    const at = placeOf(snap)
    places.push({ at, distanceM: snap.gapM })
    if (places.length === LINES_OF_A_LAYER) break
    // Everything that belongs to this line is no longer open; the list grows while it is gone through.
    const line = [snap.edge, ...network.nearest(at, ON_LINE_M, Infinity).map(({ edge }) => edge)]
    line.forEach((edge) => open.delete(edge))
    for (const edge of line) {
      const { a, b } = network.edges[edge]
      for (const next of [...network.at[a], ...network.at[b]]) if (open.delete(next)) line.push(next)
    }
  }
  return places
}

/**
 * What lies near a place, the nearest first: for each layer its nearest line and up to two
 * separate ones behind it. At most `NEAR_M` away. Says why a leg cannot go along something,
 * and where its point would have to be.
 */
export function nearLines(networks: Partial<Record<Layer, Network>>, place: LngLat): NearLine[] {
  return LAYERS.flatMap((along) => {
    const network = networks[along]
    return network ? separatePlaces(network, place).map((found) => ({ along, ...found })) : []
  }).sort((a, b) => a.distanceM - b.distanceM)
}
