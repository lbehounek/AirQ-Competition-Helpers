import { cutLong, LONGEST_PIECE_M } from './cut.ts'
import type { TileEdge } from './tile.ts'

export type LngLat = readonly [lng: number, lat: number]

const SCALE = 100_000
const METRES_PER_DEGREE = 111_195
/**
 * The latitude all distances of the search are measured at, the middle of the Czech Republic
 * (48.55 to 51.06). One for all of them and not that of the first tile: tiles come in any order
 * and stay for the legs searched later, so the same leg got another way each time (2027-01-01).
 */
const LATITUDE = 49.8
/** Edges are found by position in cells of this size, about 1.4 x 2.2 km. */
const CELL = 2000

/** A piece of a line between two nodes. `numbers` is the place of its road numbers in `Network.numberSets`, 0 for none. */
export interface Edge { a: number; b: number; kind: number; numbers: number; points: Int32Array; lengthM: number }
/** The point of an edge nearest to a place: after point `segment`, at `x`, `y`, `alongM` from the start. */
export interface Snap { edge: number; segment: number; x: number; y: number; alongM: number; gapM: number }

/**
 * The lines of one layer as a graph. Tiles are added as they arrive.
 *
 * Distances are planar, at LATITUDE. At the northern and southern border of the country those
 * to the east are up to 2.6 % off. That is far below what the choice of a way needs, and it is
 * the same for every way compared; what the user sees is measured on the sphere (distance.ts).
 * A country at another latitude needs another one.
 */
export class Network {
  readonly edges: Edge[] = []
  /** x and y of every node. */
  readonly nodeX: number[] = []
  readonly nodeY: number[] = []
  /** Edges that end in each node. */
  readonly at: number[][] = []
  /** The sets of road numbers the edges carry, each set once; the first one is the empty set of an edge without a number. */
  readonly numberSets: string[][] = [[]]
  /**
   * The places that cutting long edges added to their lines (`placeKey`). They are no places
   * of the map, so a leg drawn along the line leaves them out again (routeAlong.ts).
   */
  readonly cutPlaces = new Set<number>()
  private readonly setOf = new Map<string, number>()
  private readonly nodes = new Map<number, number>()
  private readonly cells = new Map<string, number[]>()
  /** For every node another one it is connected with, in the end the one that stands for all of them (`partOf`). */
  private readonly toward: number[] = []
  /** Metres in one unit of the data to the east, and to the north. */
  readonly kx = (METRES_PER_DEGREE / SCALE) * Math.cos(LATITUDE * (Math.PI / 180))
  readonly ky = METRES_PER_DEGREE / SCALE

  /**
   * Take in the edges of a tile. They join the ones already here wherever their ends have the
   * same place. A long edge comes in as several pieces (cut.ts), joined by nodes of their own.
   */
  add(tile: readonly TileEdge[]) {
    for (const { kind, points, numbers } of tile) {
      const pieces = cutLong(points, LONGEST_PIECE_M, this.kx, this.ky), set = this.numbersOf(numbers)
      // The places the line has by itself; only a long line is asked.
      const own = new Set<number>()
      if (pieces.length > 1) for (let i = 0; i < points.length; i += 2) own.add(placeKey(points[i], points[i + 1]))
      let a = this.node(points[0], points[1])
      pieces.forEach((piece, i) => {
        const last = piece.length - 2
        if (i < pieces.length - 1 && !own.has(placeKey(piece[last], piece[last + 1]))) this.cutPlaces.add(placeKey(piece[last], piece[last + 1]))
        // A cut joins only the two pieces it made: another line that happens to end in that place does not meet this one there.
        const b = i === pieces.length - 1 ? this.node(piece[last], piece[last + 1]) : this.newNode(piece[last], piece[last + 1])
        this.addEdge({ a, b, kind, numbers: set, points: piece, lengthM: 0 })
        a = b
      })
    }
  }

  /** Take in one edge between two nodes: measure it, and note the cells it passes. */
  private addEdge(edge: Edge) {
    const index = this.edges.length, { points } = edge
    const seen = new Set<string>()
    for (let i = 0; i < points.length - 2; i += 2) {
      edge.lengthM += this.metres(points[i], points[i + 1], points[i + 2], points[i + 3])
      // Every cell the box of the segment touches; a segment is short, so that is one or two.
      for (let cx = Math.floor(Math.min(points[i], points[i + 2]) / CELL); cx <= Math.floor(Math.max(points[i], points[i + 2]) / CELL); cx += 1) {
        for (let cy = Math.floor(Math.min(points[i + 1], points[i + 3]) / CELL); cy <= Math.floor(Math.max(points[i + 1], points[i + 3]) / CELL); cy += 1) seen.add(`${cx}_${cy}`)
      }
    }
    for (const cell of seen) {
      const list = this.cells.get(cell)
      if (list) list.push(index)
      else this.cells.set(cell, [index])
    }
    this.edges.push(edge)
    this.toward[this.standsFor(edge.a)] = this.standsFor(edge.b)
    this.at[edge.a].push(index)
    if (edge.b !== edge.a) this.at[edge.b].push(index)
  }

  /** The node that stands for all those connected with `node`. The path to it gets shorter with every question. */
  private standsFor(node: number): number {
    const { toward } = this
    while (toward[node] !== node) {
      toward[node] = toward[toward[node]]
      node = toward[node]
    }
    return node
  }

  /**
   * The same number for all edges that are connected somehow in what has been loaded, another
   * one for the rest: nothing leads from one part to another. More tiles change the numbers.
   */
  partOf(edge: number): number {
    return this.standsFor(this.edges[edge].a)
  }

  /** Metres between two places given in the units of the data. */
  metres(ax: number, ay: number, bx: number, by: number) {
    return Math.hypot((bx - ax) * this.kx, (by - ay) * this.ky)
  }

  /**
   * The nearest points of up to `count` edges within `limitM` of a place, nearest first.
   * Several, because the nearest line may be a blind alley and the next one the right way.
   */
  nearest(place: LngLat, limitM: number, count: number): Snap[] {
    const px = place[0] * SCALE, py = place[1] * SCALE
    const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL)
    const rx = Math.ceil(limitM / this.kx / CELL), ry = Math.ceil(limitM / this.ky / CELL)
    const found = new Map<number, Snap>()
    for (let x = cx - rx; x <= cx + rx; x += 1) {
      for (let y = cy - ry; y <= cy + ry; y += 1) {
        for (const index of this.cells.get(`${x}_${y}`) ?? []) {
          if (found.has(index)) continue
          const snap = this.snap(index, px, py)
          if (snap.gapM <= limitM) found.set(index, snap)
        }
      }
    }
    return [...found.values()].sort((a, b) => a.gapM - b.gapM).slice(0, count)
  }

  /** The point of one edge nearest to a place given in the units of the data. */
  private snap(index: number, px: number, py: number): Snap {
    const { points } = this.edges[index]
    let best: Snap = { edge: index, segment: 0, x: 0, y: 0, alongM: 0, gapM: Infinity }
    let before = 0
    for (let i = 0; i < points.length - 2; i += 2) {
      const ax = points[i], ay = points[i + 1]
      const dx = (points[i + 2] - ax) * this.kx, dy = (points[i + 3] - ay) * this.ky
      const square = dx * dx + dy * dy
      const t = square ? Math.min(1, Math.max(0, ((px - ax) * this.kx * dx + (py - ay) * this.ky * dy) / square)) : 0
      const x = ax + (points[i + 2] - ax) * t, y = ay + (points[i + 3] - ay) * t
      const gapM = this.metres(px, py, x, y)
      if (gapM < best.gapM) best = { edge: index, segment: i / 2, x, y, alongM: before + Math.sqrt(square) * t, gapM }
      before += Math.sqrt(square)
    }
    return best
  }

  /** The place of a set of road numbers in `numberSets`; the same text of any tile gives the same place. */
  private numbersOf(numbers: string | undefined): number {
    if (!numbers) return 0
    let index = this.setOf.get(numbers)
    if (index === undefined) {
      index = this.numberSets.length
      this.setOf.set(numbers, index)
      this.numberSets.push(numbers.split(';'))
    }
    return index
  }

  /** The node at a place, a new one when no edge has ended there yet. */
  private node(x: number, y: number) {
    const key = placeKey(x, y)
    let index = this.nodes.get(key)
    if (index === undefined) {
      index = this.newNode(x, y)
      this.nodes.set(key, index)
    }
    return index
  }

  /** A node of its own at a place, which nothing else will ever end in. */
  private newNode(x: number, y: number) {
    this.nodeX.push(x); this.nodeY.push(y); this.at.push([]); this.toward.push(this.toward.length)
    return this.at.length - 1
  }
}

/** One number for a place in the units of the data. Exact: both are below 2^25. */
export const placeKey = (x: number, y: number): number => x * 2 ** 26 + y

/** A place in the units of the data as degrees. */
export const toLngLat = (x: number, y: number): LngLat => [x / SCALE, y / SCALE]
