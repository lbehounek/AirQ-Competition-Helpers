// 2027-01-01, review of the search: a point on a power line or a railway that runs for more
// than 8 km between two junctions lay "on no line", because the search takes only pieces with
// both ends in its room. Long lines are cut when they come into the network (cut.ts).

import { describe, expect, it } from 'vitest'
import { cutLong, LONGEST_PIECE_M } from '../src/cut.ts'
import { Network, wayAlong, type LngLat } from '../src/index.ts'
import { findWay } from '../src/routeAlong.ts'

// A unit is 1/100000 of a degree: 0.72 m to the east and 1.11 m to the north.
const KX = 0.7177, KY = 1.11195
const line = (...places: number[]) => Int32Array.from(places.map((value, i) => (i % 2 ? 5_000_000 : 1_500_000) + value))
const at = (x: number, y: number): LngLat => [(1_500_000 + x) / 100_000, (5_000_000 + y) / 100_000]
const lengthM = (points: ArrayLike<number>) => { let sum = 0; for (let i = 2; i < points.length; i += 2) sum += Math.hypot((points[i] - points[i - 2]) * KX, (points[i + 1] - points[i - 1]) * KY); return sum }
const network = (...edges: Array<{ kind: number; points: Int32Array; numbers?: string }>) => { const made = new Network(); made.add(edges); return made }

describe('a long line is cut into pieces', () => {
  // 43 km with a place every 2.2 km and one span of 14 km.
  const long = line(0, 0, 3000, 500, 6000, 0, 9000, 800, 12_000, 0, 32_000, 300, 35_000, 0, 38_000, 900, 41_000, 0, 44_000, 700, 47_000, 0, 50_000, 500, 60_000, 0)
  const pieces = cutLong(long, LONGEST_PIECE_M, KX, KY)
  it('of at most 4 km and never less than half of that, so that none is a "short piece" of a road', () => {
    expect(pieces.length).toBe(Math.ceil(lengthM(long) / LONGEST_PIECE_M))
    for (const piece of pieces) {
      expect(lengthM(piece)).toBeLessThanOrEqual(LONGEST_PIECE_M + 2)
      expect(lengthM(piece)).toBeGreaterThan(LONGEST_PIECE_M / 2)
    }
  })
  it('which follow one another from its first place to its last and keep its length', () => {
    expect([...pieces[0].subarray(0, 2)]).toEqual([...long.subarray(0, 2)])
    expect([...pieces[pieces.length - 1].subarray(-2)]).toEqual([...long.subarray(-2)])
    pieces.slice(1).forEach((piece, i) => expect([...piece.subarray(0, 2)]).toEqual([...pieces[i].subarray(-2)]))
    expect(pieces.reduce((sum, piece) => sum + lengthM(piece), 0)).toBeCloseTo(lengthM(long), -1)
  })
  it('the same ones each time, and whichever way the line is stored none is longer', () => {
    expect(cutLong(long, LONGEST_PIECE_M, KX, KY)).toEqual(pieces)
    const back = Int32Array.from(Array.from({ length: long.length / 2 }, (_, i) => [long[long.length - 2 - 2 * i], long[long.length - 1 - 2 * i]]).flat())
    expect(cutLong(back, LONGEST_PIECE_M, KX, KY)).toHaveLength(pieces.length)
  })
  it('but a line of up to 4 km stays as it is', () => {
    const short = line(0, 0, 2000, 500, 5000, 0)
    expect(cutLong(short, LONGEST_PIECE_M, KX, KY)).toEqual([short])
  })
  it('also a line without any length, and one cut exactly in a place it has', () => {
    const none = line(5, 5, 5, 5)
    expect(cutLong(none, LONGEST_PIECE_M, KX, KY)).toEqual([none])
    // 2 x 3000 m to the north: the cut falls on the middle place, which is not doubled.
    const even = line(0, 0, 0, 2698, 0, 5396)
    expect(cutLong(even, LONGEST_PIECE_M, KX, KY).map((piece) => piece.length)).toEqual([4, 4])
  })
})

describe('a way along a line that runs far beyond the room of the search (2027-01-01)', () => {
  // A power line of 86 km between two substations, in one edge with spans of 14 km.
  const power = network({ kind: 1, points: line(-60_000, 0, -40_000, 200, -20_000, 0, 0, 200, 20_000, 0, 40_000, 200, 60_000, 0) })
  it('is found between two points on it, 5 km apart', () => {
    const way = wayAlong({ power }, 'power', at(0, 200), at(7000, 130))
    expect(way!.detour).toBeLessThan(1.01)
  })
  it('is drawn without the places the cuts added', () => {
    const way = wayAlong({ power }, 'power', at(-10_000, 100), at(30_000, 100))
    expect(way!.points.map(([x, y]) => [Math.round(x * 100_000) - 1_500_000, Math.round(y * 100_000) - 5_000_000])).toEqual([[-10_000, 100], [0, 200], [20_000, 0], [30_000, 100]])
  })
  it('passes no fork at a cut, and a cut joins nothing else', () => {
    // A second line ends exactly where the first one is cut in two (43 km, so in its middle): it does not meet it there.
    const first = { kind: 0, points: line(-30_000, 0, 30_000, 0) }, second = { kind: 0, points: line(0, 0, 0, 3000) }
    const rail = network(first, second)
    expect(findWay(rail, 'rail', at(-5000, 0), at(5000, 0))!.turnDeg).toBe(0)
    expect(wayAlong({ rail }, 'rail', at(-5000, 0), at(0, 2000))).toBeNull()
  })
  it('keeps the number of a long road: its pieces cost no change', () => {
    // 43 km of road 7 in one edge, and the same in pieces of 200 m, whose number the rules pass over.
    const whole = network({ kind: 2, numbers: '7', points: line(-30_000, 0, 30_000, 0) })
    const found = findWay(whole, 'road', at(-20_000, 0), at(20_000, 0))!
    expect(found.costM).toBeCloseTo(40_000 * whole.kx, 0)
    // Every piece carries the number: a way onto road 8 at the end pays one change, not one per piece.
    const onto = network({ kind: 2, numbers: '7', points: line(-30_000, 0, 30_000, 0) }, { kind: 2, numbers: '8', points: line(30_000, 0, 30_000, 2000) })
    expect(findWay(onto, 'road', at(-20_000, 0), at(30_000, 1500))!.costM).toBeCloseTo(50_000 * onto.kx + 1500 * onto.ky + 300, 0)
  })
})
