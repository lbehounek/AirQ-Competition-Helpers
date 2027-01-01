import { MIX_PARTS as PARTS, mixKind, type Layer } from './classes.ts'
import { boxAround, isInside, SEARCH_MARGIN_KM } from './ends.ts'
import { Network, type LngLat } from './network.ts'
import type { TileEdge } from './tile.ts'

/** Segments are looked up by position in cells of this size, in the units of the data. */
const CELL = 1000

/** A line on its way into the combined network: which part it is of, and where other lines cut it. */
interface Cut { at: number; x: number; y: number }
interface CombinedLine { part: number; kind: number; numbers: string; points: Int32Array; cuts: Cut[] }

/**
 * One network of water, railways, power lines and roads around a leg. An aircraft can
 * change from one to another wherever they cross, although the map has no node there, so
 * both lines are cut at every crossing. An edge keeps its class and its road numbers
 * (`mixKind`), so the rules of each kind of line hold in the combination as well.
 *
 * Only lines with both ends within SEARCH_MARGIN_KM of the leg are taken, as in the search
 * itself (routeAlong.ts). Those are loaded for every search of this leg; a line from farther
 * away is there only when something else asked for its tile before, and the same leg has to
 * get the same way each time. Both ends and not the first one, which is an accident of the map.
 */
export function combine(networks: Partial<Record<Layer, Network>>, from: LngLat, to: LngLat, marginKm: number): Network {
  const high = (marginKm / 111.2) * 100_000, wide = high / Math.cos((from[1] * Math.PI) / 180)
  const west = Math.min(from[0], to[0]) * 100_000 - wide, east = Math.max(from[0], to[0]) * 100_000 + wide
  const south = Math.min(from[1], to[1]) * 100_000 - high, north = Math.max(from[1], to[1]) * 100_000 + high
  const loaded = boxAround(from, to, SEARCH_MARGIN_KM)
  const lines: CombinedLine[] = []
  PARTS.forEach(({ layer, kinds }, part) => {
    const network = networks[layer]
    for (const { kind, points, numbers } of network?.edges ?? []) {
      const last = points.length - 2
      if (kinds.includes(kind) && isInside(loaded, points[0], points[1]) && isInside(loaded, points[last], points[last + 1]) && reaches(points, west, south, east, north)) {
        lines.push({ part, kind, numbers: network!.numberSets[numbers].join(';'), points, cuts: [] })
      }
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
  lines.forEach(({ part, points }, line) => {
    if (PARTS[part].layer === 'road') return
    for (let i = 0; i < points.length - 2; i += 2) for (const cell of cellsOf(points, i)) segments.set(cell, [...(segments.get(cell) ?? []), { line, i }])
  })
  lines.forEach((one, index) => {
    for (let i = 0; i < one.points.length - 2; i += 2) {
      const met = new Set<string>() // two segments may share several cells
      for (const cell of cellsOf(one.points, i)) {
        for (const { line, i: j } of segments.get(cell) ?? []) {
          const other = lines[line]
          if (other.part === one.part || (PARTS[one.part].layer !== 'road' && line < index) || met.has(`${line}_${j}`)) continue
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
  // The pieces of a long line came here as lines of their own, with the places their cuts added.
  for (const { layer } of PARTS) for (const place of networks[layer]?.cutPlaces ?? []) network.cutPlaces.add(place)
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
function split({ part, kind, numbers, points, cuts }: CombinedLine): TileEdge[] {
  const pieces: TileEdge[] = []
  let current = [points[0], points[1]]
  const finish = () => {
    // A cut in an end of the line leaves a piece without any length.
    if (current.some((value, k) => value !== current[k % 2])) pieces.push({ kind: mixKind(part, kind), points: Int32Array.from(current), ...(numbers && { numbers }) })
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
