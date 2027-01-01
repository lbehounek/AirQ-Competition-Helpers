import type { Layer } from './classes.ts'
import { Network, type LngLat } from './network.ts'
import type { TileEdge } from './tile.ts'

/** What a combined leg is made of; its place in the list is the class number in `COST.mix`. */
const PARTS: ReadonlyArray<{ layer: Layer; kinds: readonly number[] }> = [
  { layer: 'water', kinds: [0, 1] }, // a stream is too small to change to in flight
  { layer: 'rail', kinds: [0, 1] },
  { layer: 'power', kinds: [0] },
  { layer: 'road', kinds: [1, 2, 3, 4] },
  { layer: 'road', kinds: [0, 5, 6, 7] },
]
const CELL = 1000

/**
 * One network of water, railways, power lines and roads around a leg. An aircraft can
 * change from one to another wherever they cross, although the map has no node there, so
 * both lines are cut at every crossing.
 */
export function combine(networks: Partial<Record<Layer, Network>>, from: LngLat, to: LngLat, marginKm: number): Network {
  const high = (marginKm / 111.2) * 100_000, wide = high / Math.cos((from[1] * Math.PI) / 180)
  const west = Math.min(from[0], to[0]) * 100_000 - wide, east = Math.max(from[0], to[0]) * 100_000 + wide
  const south = Math.min(from[1], to[1]) * 100_000 - high, north = Math.max(from[1], to[1]) * 100_000 + high
  const lines: Array<{ kind: number; points: Int32Array; cuts: Array<{ at: number; x: number; y: number }> }> = []
  PARTS.forEach(({ layer, kinds }, kind) => {
    for (const { kind: own, points } of networks[layer]?.edges ?? []) {
      if (kinds.includes(own) && reaches(points, west, south, east, north)) lines.push({ kind, points, cuts: [] })
    }
  })

  // Roads are nine tenths of it all, so they are only looked up, and only near the others.
  const segments = new Map<string, Array<{ line: number; i: number }>>()
  const cellsOf = (p: Int32Array, i: number) => {
    const cells: string[] = []
    for (let x = Math.floor(Math.min(p[i], p[i + 2]) / CELL); x <= Math.floor(Math.max(p[i], p[i + 2]) / CELL); x += 1) {
      for (let y = Math.floor(Math.min(p[i + 1], p[i + 3]) / CELL); y <= Math.floor(Math.max(p[i + 1], p[i + 3]) / CELL); y += 1) cells.push(`${x}_${y}`)
    }
    return cells
  }
  lines.forEach(({ kind, points }, line) => {
    if (PARTS[kind].layer === 'road') return
    for (let i = 0; i < points.length - 2; i += 2) for (const cell of cellsOf(points, i)) segments.set(cell, [...(segments.get(cell) ?? []), { line, i }])
  })
  lines.forEach((one, index) => {
    for (let i = 0; i < one.points.length - 2; i += 2) {
      const met = new Set<string>() // two segments may share several cells
      for (const cell of cellsOf(one.points, i)) {
        for (const { line, i: j } of segments.get(cell) ?? []) {
          const other = lines[line]
          if (PARTS[other.kind].layer === PARTS[one.kind].layer || (PARTS[one.kind].layer !== 'road' && line < index) || met.has(`${line}_${j}`)) continue
          met.add(`${line}_${j}`)
          const crossing = cross(one.points, i, other.points, j)
          if (!crossing) continue
          one.cuts.push({ at: i / 2 + crossing.t, x: crossing.x, y: crossing.y })
          other.cuts.push({ at: j / 2 + crossing.u, x: crossing.x, y: crossing.y })
        }
      }
    }
  })
  const network = new Network()
  network.add(lines.flatMap(split))
  return network
}

/**
 * Whether the box around a line has something in common with a rectangle. All of the line
 * counts: where it begins is an accident of the map. By its first place alone a railway that
 * only came into the area was left out, and the same leg was up to 4 km longer with the line
 * stored the other way round (2027-01-01).
 */
function reaches(points: Int32Array, west: number, south: number, east: number, north: number): boolean {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (let i = 0; i < points.length; i += 2) {
    w = Math.min(w, points[i]); e = Math.max(e, points[i])
    s = Math.min(s, points[i + 1]); n = Math.max(n, points[i + 1])
  }
  return w <= east && e >= west && s <= north && n >= south
}

/** Where two segments cross: the place, and how far along each of them it is. */
function cross(p: Int32Array, i: number, q: Int32Array, j: number) {
  const ax = p[i], ay = p[i + 1], bx = p[i + 2] - ax, by = p[i + 3] - ay
  const cx = q[j], cy = q[j + 1], dx = q[j + 2] - cx, dy = q[j + 3] - cy
  const size = bx * dy - by * dx
  if (!size) return null // parallel
  const t = ((cx - ax) * dy - (cy - ay) * dx) / size, u = ((cx - ax) * by - (cy - ay) * bx) / size
  if (t < 0 || t > 1 || u < 0 || u > 1) return null
  return { t, u, x: Math.round(ax + bx * t), y: Math.round(ay + by * t) }
}

/** The pieces of a line between its cuts. */
function split({ kind, points, cuts }: { kind: number; points: Int32Array; cuts: Array<{ at: number; x: number; y: number }> }): TileEdge[] {
  const pieces: TileEdge[] = []
  let current = [points[0], points[1]]
  const finish = () => {
    // A cut in an end of the line leaves a piece without any length.
    if (current.some((value, k) => value !== current[k % 2])) pieces.push({ kind, points: Int32Array.from(current) })
  }
  cuts.sort((a, b) => a.at - b.at)
  let next = 0
  for (let i = 1; i < points.length / 2; i += 1) {
    for (; next < cuts.length && cuts[next].at <= i; next += 1) {
      current.push(cuts[next].x, cuts[next].y)
      finish()
      current = [cuts[next].x, cuts[next].y]
    }
    current.push(points[2 * i], points[2 * i + 1])
  }
  finish()
  return pieces
}
