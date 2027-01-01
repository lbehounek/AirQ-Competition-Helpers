import type { LngLat } from './network.ts'

// Whether a found way turns back on itself. Nobody draws such a leg by hand, and the search has
// no way to know: the cheapest way along a double track ran 10 km on one track and returned on
// the other, a power line went into a substation on one line and out on its neighbour, a way
// took a railway junction backwards (2027-01-01). The turn at a fork is measured by the search
// itself (`turnAt` in routeAlong.ts); here is the check that a way has come back beside itself.

const METRES_PER_DEGREE = 111_195
/** The line is looked at in places this far apart. */
const STEP_M = 25

/** The places of a line in flat metres around its middle, and how far along the line each is. */
function flat(points: readonly LngLat[]): { xs: number[]; ys: number[]; alongM: number[]; kx: number } {
  const kx = METRES_PER_DEGREE * Math.cos(((points[0][1] + points[points.length - 1][1]) / 2) * (Math.PI / 180))
  const xs = points.map(([lng]) => lng * kx), ys = points.map(([, lat]) => lat * METRES_PER_DEGREE), alongM = [0]
  for (let i = 1; i < points.length; i += 1) alongM.push(alongM[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]))
  return { xs, ys, alongM, kx }
}

/**
 * Where a line comes within `closeM` of a place it left more than `apartM` of its way
 * earlier, null when nowhere: it runs back beside itself, or crosses itself.
 */
export function comesBackAt(points: readonly LngLat[], closeM: number, apartM: number): LngLat | null {
  const { xs: cornerX, ys: cornerY, kx } = flat(points)
  // Places every STEP_M along the line.
  const xs: number[] = [], ys: number[] = []
  let left = 0 // metres to the next place to look at
  for (let i = 1; i < points.length; i += 1) {
    const dx = cornerX[i] - cornerX[i - 1], dy = cornerY[i] - cornerY[i - 1], lengthM = Math.hypot(dx, dy)
    if (!lengthM) continue
    for (; left <= lengthM; left += STEP_M) { xs.push(cornerX[i - 1] + (dx * left) / lengthM); ys.push(cornerY[i - 1] + (dy * left) / lengthM) }
    left -= lengthM
  }
  // By cells of `closeM`, so that each place is compared only with those around it.
  const cells = new Map<string, number[]>()
  const ago = Math.ceil(apartM / STEP_M)
  for (let i = 0; i < xs.length; i += 1) {
    // Only places left long enough ago are in the cells yet.
    const old = i - ago
    if (old >= 0) {
      const key = `${Math.floor(xs[old] / closeM)}_${Math.floor(ys[old] / closeM)}`
      const cell = cells.get(key)
      if (cell) cell.push(old)
      else cells.set(key, [old])
    }
    const cx = Math.floor(xs[i] / closeM), cy = Math.floor(ys[i] / closeM)
    for (let x = cx - 1; x <= cx + 1; x += 1) {
      for (let y = cy - 1; y <= cy + 1; y += 1) {
        for (const j of cells.get(`${x}_${y}`) ?? []) if (Math.hypot(xs[i] - xs[j], ys[i] - ys[j]) < closeM) return [xs[i] / kx, ys[i] / METRES_PER_DEGREE]
      }
    }
  }
  return null
}
