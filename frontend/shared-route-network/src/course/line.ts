import type { LngLat } from '../network.ts'
import type { Line } from './types.ts'

const METRES_PER_DEGREE = 111_195

/** Up to this far from the straight line, a track of a file still counts as a straight leg. */
const STRAIGHT_M = 50

export const samePlace = (a: LngLat, b: LngLat): boolean => a[0] === b[0] && a[1] === b[1]

/**
 * A line from `from` to `to` through the given places, without repeated ones. The two ends
 * are always the exact points: a found way or a line of a file may miss them by a rounding,
 * and the computation of a course compares the ends of its legs with its points.
 */
export function lineThrough(from: LngLat, between: readonly LngLat[], to: LngLat): Line {
  const line: LngLat[] = [from]
  for (const [lng, lat] of between) if (!samePlace([lng, lat], line[line.length - 1])) line.push([lng, lat])
  // The last place is often `to` already. One that is `from` as well stays: a line has two ends.
  if (line.length > 1 && samePlace(line[line.length - 1], to)) line.pop()
  const [second, ...others] = [...line.slice(1), to]
  return [from, second, ...others]
}

/**
 * The place on a line nearest to `at`, how far away it is in metres, and after which vertex
 * it lies. Of two equally near ones the earlier. Flat geometry around `at`: exact near the
 * line, and far from it nobody needs the metres.
 */
export function nearestOnLine(line: Line, at: LngLat): { at: LngLat; after: number; distanceM: number } {
  const kx = METRES_PER_DEGREE * Math.cos((at[1] * Math.PI) / 180)
  let best = { at: line[0], after: 0, distanceM: Infinity }
  for (let i = 1; i < line.length; i += 1) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i]
    const dx = (bx - ax) * kx, dy = (by - ay) * METRES_PER_DEGREE
    const px = (at[0] - ax) * kx, py = (at[1] - ay) * METRES_PER_DEGREE
    const square = dx * dx + dy * dy
    const t = square ? Math.min(1, Math.max(0, (px * dx + py * dy) / square)) : 0
    const distanceM = Math.hypot(px - t * dx, py - t * dy)
    if (distanceM < best.distanceM) best = { at: [ax + (bx - ax) * t, ay + (by - ay) * t], after: i - 1, distanceM }
  }
  return best
}

/** Whether a line goes straight from its first to its last place. */
export function isStraight(line: Line): boolean {
  const chord: Line = [line[0], line[line.length - 1]]
  return line.every((place) => nearestOnLine(chord, place).distanceM <= STRAIGHT_M)
}
