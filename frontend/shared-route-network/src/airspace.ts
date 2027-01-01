import type { LngLat } from './network.ts'

export type AirspaceKind = 'P' | 'R' | 'D' | 'CTR' | 'TMA' | 'RMZ' | 'TMZ' | 'TRA' | 'TSA' | 'ATZ' | 'MATZ' | 'drop' | 'glide'

/** One area of `airspace.json`, made by `scripts/route-network/build_airspace.py`. */
export interface Airspace {
  name: string
  kind: AirspaceKind
  /** Vertical limits as pilots write them. */
  from: string
  to: string
  /** It begins at the ground, so there is no way under it. */
  ground: boolean
  /** The outline, its last place the same as the first. */
  ring: readonly LngLat[]
}
/** `data` is the day the file was made. */
export interface AirspaceFile {
  format: number
  data: string
  attribution: string
  /**
   * How far the areas reach: the border of their country as one ring, at most 50 m from the
   * real one. Files made before 2027-01-01 do not have it, and then nobody knows.
   */
  covered?: readonly LngLat[]
  areas: Airspace[]
}

/** Whether a place is inside an outline: how many of its sides a ray to the east meets. */
export function isInside([x, y]: LngLat, ring: readonly LngLat[]): boolean {
  let inside = false
  for (let i = 1; i < ring.length; i += 1) {
    const [ax, ay] = ring[i - 1], [bx, by] = ring[i]
    if ((ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside
  }
  return inside
}

/** On which side of the line a-b is c: positive to the left, 0 on it. */
const side = (a: LngLat, b: LngLat, c: LngLat) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const segmentsCross = (a: LngLat, b: LngLat, c: LngLat, d: LngLat) =>
  side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0
/** West, south, east, north. */
const boundsOf = (line: readonly LngLat[]) => line.reduce(([w, s, e, n], [x, y]) =>
  [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)], [Infinity, Infinity, -Infinity, -Infinity])
const apart = (a: readonly number[], b: readonly number[]) => a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3]

/**
 * Whether a line is somewhere outside a ring, also when both its ends are inside. About such
 * a line the areas of the ring do not say everything. Touching the ring counts as outside.
 */
export function leaves(line: readonly LngLat[], ring: readonly LngLat[]): boolean {
  if (!line.length) return false
  if (!isInside(line[0], ring)) return true
  // The border of a country has thousands of sides, and a leg along it thousands as well. So
  // only the sides near the line are looked at, and by plain numbers: ten times faster.
  const whole = boundsOf(line), near: LngLat[][] = []
  for (let j = 1; j < ring.length; j += 1) {
    if (!apart(whole, boundsOf([ring[j - 1], ring[j]]))) near.push([ring[j - 1], ring[j]])
  }
  return line.some((to, i) => {
    if (i === 0) return false
    const from = line[i - 1]
    const west = Math.min(from[0], to[0]), east = Math.max(from[0], to[0]), south = Math.min(from[1], to[1]), north = Math.max(from[1], to[1])
    return near.some(([a, b]) => !(
      (a[0] < west && b[0] < west) || (a[0] > east && b[0] > east) || (a[1] < south && b[1] < south) || (a[1] > north && b[1] > north)
    ) && segmentsCross(from, to, a, b))
  })
}

/** The areas a line goes through, in their given order; one it only touches counts, too. */
export function areasOnTheWay(line: readonly LngLat[], areas: readonly Airspace[]): Airspace[] {
  if (!line.length) return []
  const whole = boundsOf(line)
  return areas.filter(({ ring }) => {
    const area = boundsOf(ring)
    if (apart(whole, area)) return false
    if (isInside(line[0], ring)) return true // also a line that never leaves the area
    for (let i = 1; i < line.length; i += 1) {
      const segment = [line[i - 1], line[i]] as const, near = boundsOf(segment)
      if (apart(near, area)) continue
      for (let j = 1; j < ring.length; j += 1) {
        if (!apart(near, boundsOf([ring[j - 1], ring[j]])) && segmentsCross(...segment, ring[j - 1], ring[j])) return true
      }
    }
    return false
  })
}
