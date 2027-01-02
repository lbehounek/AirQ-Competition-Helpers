import { LAYERS, type Layer } from './classes.ts'
import { distanceM } from './distance.ts'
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
 * A line near a place: how far it is, and its own place nearest to that one. `parts` says of
 * which connected parts of the map data the lines through that place are (`Network.partOf`):
 * a way can lead to another place of the same layer only when they have one in common. The
 * numbers hold for places that were looked at together.
 *
 * `isOn` says whether the place lies on the line. Ask it instead of comparing `distanceM`, which
 * is the true distance to `at`, for people. The search goes by its own flat measure to the exact
 * place (`Snap.gapM`), and with the other one a point could lie on a line here and beside it
 * there: its leg got neither a way nor the step onto the line (2027-01-02).
 */
export interface NearLine { readonly along: Layer; readonly distanceM: number; readonly isOn: boolean; readonly at: LngLat; readonly parts: readonly number[] }

/** The place of a snap. To the grid of the map data, about 1 m: it is stored and shown as a turning point. */
const placeOf = ({ x, y }: Snap): LngLat => toLngLat(Math.round(x), Math.round(y))

/**
 * The nearest separate lines of one network, the nearest first. Edges that meet near the place
 * and are of one class are one line: whoever stands on one can go on along the other. A brook
 * is not one with the river it joins, or it would hide it (2027-01-01). And a line that runs
 * through a place already taken, as the other track of a railway does, is nothing new: a point
 * put there lies on both.
 */
function separateLines(network: Network, place: LngLat): Omit<NearLine, 'along'>[] {
  const near = network.nearest(place, NEAR_M, Infinity), open = new Set(near.map(({ edge }) => edge))
  /** The name of the line each edge near the place belongs to. */
  const lineOf = new Map<number, string>()
  for (const { edge: first } of near) {
    if (!open.delete(first)) continue
    const met = [first]
    // The list grows while it is gone through.
    for (const edge of met) {
      const { a, b, kind } = network.edges[edge]
      lineOf.set(edge, `${first} ${kind}`)
      for (const next of [...network.at[a], ...network.at[b]]) if (open.delete(next)) met.push(next)
    }
  }
  const taken = new Set<string | undefined>(), lines: Omit<NearLine, 'along'>[] = []
  for (const snap of near) {
    if (taken.has(lineOf.get(snap.edge))) continue
    const at = placeOf(snap), through = [snap.edge, ...network.nearest(at, ON_LINE_M, Infinity).map(({ edge }) => edge)]
    through.forEach((edge) => taken.add(lineOf.get(edge)))
    lines.push({ at, distanceM: distanceM([place, at]), isOn: snap.gapM <= ON_LINE_M, parts: [...new Set(through.map((edge) => network.partOf(edge)))] })
    if (lines.length === LINES_OF_A_LAYER) break
  }
  return lines
}

/**
 * What lies near a place, the nearest first: for each layer its nearest line and up to two
 * separate ones behind it. At most `NEAR_M` away. Says why a leg cannot go along something,
 * and where its point would have to be.
 */
export function nearLines(networks: Partial<Record<Layer, Network>>, place: LngLat): NearLine[] {
  return LAYERS.flatMap((along) => {
    const network = networks[along]
    return network ? separateLines(network, place).map((line) => ({ along, ...line })) : []
  }).sort((a, b) => a.distanceM - b.distanceM)
}
