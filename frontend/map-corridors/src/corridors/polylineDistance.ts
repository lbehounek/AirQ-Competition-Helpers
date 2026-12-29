import { calculateDistance } from './segments'

/** Mean length of one degree of latitude in metres (Earth radius 6371 km, as in `calculateDistance`). */
const METRES_PER_DEGREE = (Math.PI / 180) * 6_371_000

/** The point of one straight line piece that is closest to a target. */
export type NearestOnPiece = {
  /** Distance to the target in metres. */
  distanceM: number
  /** Position along the piece, 0 at its start and 1 at its end. */
  t: number
}

/**
 * Closest point of the piece `a → b` to `target`: its distance and position.
 *
 * Works in a flat frame centred on the target. WHY not turf: a leg can have
 * hundreds of vertices (an arc, a recorded GPX), and this runs for every photo
 * against every one of them. The frame is exact at the target and off by well
 * under 1 % at 50 km, so it cannot change which of two nearby lines is closer.
 * It is also how the map draws a line between two vertices.
 */
export function nearestOnPiece(
  target: readonly [number, number],
  a: readonly [number, number, number?],
  b: readonly [number, number, number?],
): NearestOnPiece {
  const cosLat = Math.cos((target[1] * Math.PI) / 180)
  const ax = (a[0] - target[0]) * cosLat * METRES_PER_DEGREE
  const ay = (a[1] - target[1]) * METRES_PER_DEGREE
  const dx = (b[0] - a[0]) * cosLat * METRES_PER_DEGREE
  const dy = (b[1] - a[1]) * METRES_PER_DEGREE
  const lengthSquared = dx * dx + dy * dy
  // Two equal vertices (a point drawn twice, two waypoints at one place) have no
  // direction to project onto; measure to the point itself.
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared))
  return { distanceM: Math.hypot(ax + t * dx, ay + t * dy), t }
}

/** Distance in metres from `target` to the nearest point of `line`; Infinity for fewer than two vertices. */
export function distanceToPolylineM(
  target: readonly [number, number],
  line: ReadonlyArray<readonly [number, number, number?]>,
): number {
  let best = Infinity
  for (let i = 1; i < line.length; i++) {
    const { distanceM } = nearestOnPiece(target, line[i - 1], line[i])
    if (distanceM < best) best = distanceM
  }
  return best
}

/** Length of `line` in metres. */
export function polylineLengthM(line: ReadonlyArray<readonly [number, number, number?]>): number {
  let total = 0
  for (let i = 1; i < line.length; i++) {
    total += calculateDistance([line[i - 1][0], line[i - 1][1]], [line[i][0], line[i][1]])
  }
  return total
}

/**
 * The nearest point of the part of `line` that lies more than `startM` metres from
 * its beginning. `atStart` says that it is the very beginning of that part: the
 * target then lies beside the part left out. Null when the line is not that long.
 */
export function nearestBeyond(
  target: readonly [number, number],
  line: ReadonlyArray<readonly [number, number, number?]>,
  startM: number,
): { distanceM: number; atStart: boolean } | null {
  let best: { distanceM: number; atStart: boolean } | null = null
  let alongM = 0
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const lengthM = calculateDistance([a[0], a[1]], [b[0], b[1]])
    const cut = lengthM > 0 ? Math.max(0, (startM - alongM) / lengthM) : 0
    const isLeftOut = alongM + lengthM <= startM
    alongM += lengthM
    if (isLeftOut) continue
    const from: [number, number] = [a[0] + (b[0] - a[0]) * cut, a[1] + (b[1] - a[1]) * cut]
    const { distanceM, t } = nearestOnPiece(target, from, b)
    if (!best || distanceM < best.distanceM) best = { distanceM, atStart: best === null && t === 0 }
  }
  return best
}
