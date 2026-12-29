import { METRES_PER_DEGREE } from './pointGrid'
import { calculateDistance } from './segments'

/** The point of one straight line piece that is closest to a target. */
export type NearestOnPiece = {
  /** Distance to the target in metres. */
  distanceM: number
  /** Position along the piece, 0 at its start and 1 at its end. */
  t: number
  /** Whether the target lies to the left when looking from the start of the piece to its end. */
  onLeft: boolean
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
  // The target is the origin of the frame, so this is the cross product of the
  // direction and the way from `a` to the target.
  return { distanceM: Math.hypot(ax + t * dx, ay + t * dy), t, onLeft: dy * ax - dx * ay > 0 }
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

/** The nearest point of a part of a line, see `nearestBeyond`. */
export type NearestInPart = {
  distanceM: number
  /** It is the very beginning of the part: the target lies beside what was left out. */
  atStart: boolean
  /** It is the last point of the line: the target lies beyond it. */
  atEnd: boolean
  /** The target lies to the left of the line, in its direction. */
  onLeft: boolean
}

/**
 * The nearest point of the part of `line` that lies more than `startM` metres from
 * its beginning. Null when the line is not that long.
 */
export function nearestBeyond(
  target: readonly [number, number],
  line: ReadonlyArray<readonly [number, number, number?]>,
  startM: number,
): NearestInPart | null {
  let best: NearestInPart | null = null
  let alongM = 0
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const lengthM = calculateDistance([a[0], a[1]], [b[0], b[1]])
    const cut = lengthM > 0 ? Math.max(0, (startM - alongM) / lengthM) : 0
    const isLeftOut = alongM + lengthM <= startM
    alongM += lengthM
    if (isLeftOut) continue
    const from: [number, number] = [a[0] + (b[0] - a[0]) * cut, a[1] + (b[1] - a[1]) * cut]
    const { distanceM, t, onLeft } = nearestOnPiece(target, from, b)
    if (!best || distanceM < best.distanceM) {
      best = { distanceM, atStart: best === null && t === 0, atEnd: i === line.length - 1 && t === 1, onLeft }
    }
  }
  return best
}
