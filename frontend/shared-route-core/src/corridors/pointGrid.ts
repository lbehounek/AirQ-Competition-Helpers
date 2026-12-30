// Finds the points near a place without looking at all of them. Joining the ends of
// lines used to compare every end with every other one, which froze the page for
// seconds on a course file with hundreds of separate lines (review, 2026-12-29).

/** Mean length of one degree of latitude in metres (Earth radius 6371 km, as in `calculateDistance`). */
export const METRES_PER_DEGREE = (Math.PI / 180) * 6_371_000

/**
 * Reserve for the flat frame of the grid. In it two points may look a little further
 * apart than they are on the ground, by far less than this at the distances asked for.
 */
const FRAME_RESERVE = 1.01

/** Half of the numbers one coordinate of a cell can have; keeps the key of a cell a safe integer. */
const HALF_RANGE = 2 ** 25

type Position = readonly [number, number, number?]

/**
 * Calls `visit` with the index of every point within `radiusM` of `at`, and possibly
 * of some further away: the caller measures. In no particular order.
 */
export type VisitNear = (at: Position, radiusM: number, visit: (index: number) => void) => void

/**
 * Make `points` searchable by place. They are sorted into square cells, once for every
 * size of cells that the searches need: about the radius asked for, so that a search
 * for a space of a few metres and one across half the course both look into a few cells.
 */
export function gridOf(points: readonly Position[]): VisitNear {
  // One scale for the whole grid, the one of the point furthest from the equator:
  // elsewhere a degree of longitude is longer than the grid thinks, so no point near
  // on the ground is far in the grid.
  const furthest = points.reduce((max, p) => Math.max(max, Math.abs(p[1])), 0)
  const cosLat = Math.max(0, Math.cos((furthest * Math.PI) / 180))
  const x = (p: Position) => p[0] * cosLat * METRES_PER_DEGREE
  const y = (p: Position) => p[1] * METRES_PER_DEGREE
  const xs = Float64Array.from(points, x)
  const ys = Float64Array.from(points, y)
  const keyOf = (cx: number, cy: number) => (cx + HALF_RANGE) * 2 * HALF_RANGE + cy + HALF_RANGE

  const cellsBySize = new Map<number, Map<number, number[]>>()
  /** The points by cells of `sizeM` metres, sorted on the first request. */
  const cellsOf = (sizeM: number) => {
    const known = cellsBySize.get(sizeM)
    if (known) return known
    const cells = new Map<number, number[]>()
    for (let index = 0; index < points.length; index++) {
      const key = keyOf(Math.floor(xs[index] / sizeM), Math.floor(ys[index] / sizeM))
      const cell = cells.get(key)
      if (cell) cell.push(index)
      else cells.set(key, [index])
    }
    cellsBySize.set(sizeM, cells)
    return cells
  }

  return (at, radiusM, visit) => {
    const reachM = radiusM * FRAME_RESERVE
    // A power of two not above the radius: few sizes, and at most five cells across. A
    // cell under a metre would run out of numbers, and nothing is drawn that fine.
    const sizeM = 2 ** Math.max(0, Math.floor(Math.log2(reachM)))
    const cells = cellsOf(sizeM)
    const [atX, atY] = [x(at), y(at)]
    const toX = Math.floor((atX + reachM) / sizeM)
    const toY = Math.floor((atY + reachM) / sizeM)
    for (let cx = Math.floor((atX - reachM) / sizeM); cx <= toX; cx++) {
      for (let cy = Math.floor((atY - reachM) / sizeM); cy <= toY; cy++) {
        for (const index of cells.get(keyOf(cx, cy)) ?? []) {
          // The caller measures on the ground, which is slow; most points a little too
          // far away are cheaper to leave out here.
          const dx = xs[index] - atX
          const dy = ys[index] - atY
          if (dx * dx + dy * dy <= reachM * reachM) visit(index)
        }
      }
    }
  }
}
