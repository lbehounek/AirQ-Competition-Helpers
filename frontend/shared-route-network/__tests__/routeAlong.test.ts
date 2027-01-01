import { describe, expect, it } from 'vitest'
import { combine, decodeTile, distanceM, encodeTile, legOptions, Network, routeAlong, tilesAround, wayAlong, type LngLat } from '../src/index.ts'

// 0.01 degree is 1000 units: about 715 m to the east and 1112 m to the north.
const edge = (kind: number, ...points: number[]) => ({ kind, points: Int32Array.from(points.map((value, i) => (i % 2 ? 5_000_000 : 1_500_000) + value)) })
const at = (x: number, y: number): LngLat => [(1_500_000 + x) / 100_000, (5_000_000 + y) / 100_000]
const network = (...edges: ReturnType<typeof edge>[]) => { const made = new Network(); made.add(edges); return made }
const rounded = (points: readonly LngLat[]) => points.map(([x, y]) => [Math.round(x * 100_000) - 1_500_000, Math.round(y * 100_000) - 5_000_000])

describe('tiles', () => {
  it('are read as they were written, also with steps back and far apart', () => {
    const edges = [edge(3, 0, 0, 5000, -300, 5001, 7), edge(0, -90_000, 20, -90_000, 21)]
    expect(decodeTile(encodeTile(edges))).toEqual(edges)
  })
  it('keep the numbers of the roads, each set written once', () => {
    const edges = [{ ...edge(2, 0, 0, 500, 0), numbers: '7;16' }, edge(6, 500, 0, 500, 90), { ...edge(0, 500, 0, 900, 0), numbers: '7' }, { ...edge(2, 900, 0, 950, 0), numbers: '7;16' }]
    const bytes = encodeTile(edges)
    expect(decodeTile(bytes)).toEqual(edges)
    // two sets: 2, then "7;16" and "7" with their lengths, then four edges
    expect([...bytes.subarray(0, 9)]).toEqual([2, 4, 55, 59, 49, 54, 1, 55, 4])
  })
  it('may have a step as long as a tile, and any step between two lines', () => {
    const edges = [edge(3, 0, 0, 20_000, -20_000), edge(0, 900_000, 20, 900_000, 21)]
    expect(decodeTile(encodeTile(edges))).toEqual(edges)
    expect(() => decodeTile(encodeTile([edge(3, 0, 0, 20_001, 0)]))).toThrow('Damaged tile')
  })
  it('without any road number have no place for one on an edge', () => {
    // no set, one edge: class 3, two points
    expect([...encodeTile([edge(3, 0, 0, 1, 1)]).subarray(0, 4)]).toEqual([0, 1, 3, 2])
  })
  it.each([
    ['nothing', []], ['no edges after the sets', [0]], ['a set without its text', [1, 4, 55]], ['an empty set', [1, 0, 0]], ['a set that is no text', [1, 1, 255, 0]],
    ['more points than bytes', [0, 1, 0, 200, 1]], ['one point', [0, 1, 0, 1, 2, 2]], ['a set that is not there', [1, 1, 55, 1, 0, 2, 2, 2, 2, 2, 2]],
    ['a number without an end', [255, 255, 255, 255, 255, 255, 255]], ['bytes left over', [0, 0, 5]],
    // 2027-01-01: one edge of two places 40 degrees apart took 7.8 s and 500 MB in the network.
    ['a step of 40 degrees', [0, 1, 0, 2, 0, 0, 128, 164, 232, 3, 0]], ['a step just over a tile', [0, 1, 0, 2, 0, 0, 0, 194, 184, 2]],
    ['a place outside the Earth', [0, 1, 0, 2, 128, 180, 196, 17, 0, 2, 2]],
    // What format 1 wrote for one edge of class 3: read as one set of 3 bytes and then nothing.
    ['a tile of format 1', [1, 3, 2, 0, 0, 2, 2]],
  ])('a damaged one is refused: %s', (_name, bytes) => {
    expect(() => decodeTile(Uint8Array.from(bytes))).toThrow('Damaged tile')
  })
  it('around a place on their border are the right ones', () => {
    expect(tilesAround([[14.6, 50.2]], 0.2, 0)).toEqual(['73_251'])
    expect(tilesAround([[14.61, 50.21]], 0.2, 2)).toEqual(['72_250', '72_251', '73_250', '73_251'])
  })
})

describe('a way along the lines', () => {
  //  a square of roads; the lower side is a detour through a street
  const square = network(edge(3, 0, 0, 0, 2000), edge(3, 0, 2000, 6000, 2000), edge(3, 6000, 2000, 6000, 0), edge(6, 0, 0, 6000, 0))
  it('prefers the road before a shorter street', () => {
    const wide = network(edge(3, 0, 0, 0, 600), edge(3, 0, 600, 6000, 600), edge(3, 6000, 600, 6000, 0), edge(6, 0, 0, 6000, 0))
    expect(rounded(routeAlong(wide, 'road', at(0, 0), at(6000, 0))!.points)).toEqual([[0, 0], [0, 600], [6000, 600], [6000, 0]])
    expect(rounded(routeAlong(square, 'road', at(0, 0), at(6000, 0))!.points)).toEqual([[0, 0], [6000, 0]])
  })
  it('starts and ends in the middle of a line, in both directions', () => {
    const there = routeAlong(square, 'road', at(0, 1000), at(3000, 2000))!
    expect(rounded(there.points)).toEqual([[0, 1000], [0, 2000], [3000, 2000]])
    const back = routeAlong(square, 'road', at(3000, 2000), at(0, 1000))!
    expect(rounded(back.points)).toEqual([[3000, 2000], [0, 2000], [0, 1000]])
  })
  it('keeps the bends of one line between two places on it', () => {
    const river = network(edge(0, 0, 0, 1000, 500, 2000, -500, 3000, 0))
    expect(rounded(routeAlong(river, 'water', at(500, 250), at(2500, -250))!.points)).toEqual([[500, 250], [1000, 500], [2000, -500], [2500, -250]])
    expect(rounded(routeAlong(river, 'water', at(2500, -250), at(500, 250))!.points)).toEqual([[2500, -250], [2000, -500], [1000, 500], [500, 250]])
  })
  it('leaves the line the point lies on only when that one leads nowhere, and only for one within 25 m', () => {
    // A piece that touches nothing, and the road 17 m from the point on it.
    const blind = network(edge(3, 0, 10, 0, 700), edge(3, -300, 0, 6000, 0))
    expect(rounded(routeAlong(blind, 'road', at(0, 15), at(6000, 0))!.points)).toEqual([[0, 15], [6000, 0]])
    // 2027-01-01: the same 133 m from the road was a way with a hop across the field.
    expect(routeAlong(network(edge(3, 0, 100, 0, 700), edge(3, -300, 0, 6000, 0)), 'road', at(0, 120), at(6000, 0))).toBeNull()
  })
  it('does not cross where the lines only cross on the map (a bridge)', () => {
    const bridge = network(edge(3, 0, 0, 40_000, 0), edge(3, 20_000, -20_000, 20_000, 20_000))
    expect(routeAlong(bridge, 'road', at(0, 0), at(20_000, 20_000))).toBeNull()
  })
  it('uses the shorter side of a loop', () => {
    const loop = network(edge(3, 0, 0, 1000, 0), edge(3, 1000, 0, 2000, 1000, 3000, 0, 2000, -4000, 1000, 0))
    expect(rounded(routeAlong(loop, 'road', at(0, 0), at(3000, 0))!.points)).toEqual([[0, 0], [1000, 0], [2000, 1000], [3000, 0]])
  })
  it('is null without any line near enough', () => {
    expect(routeAlong(network(), 'road', at(0, 0), at(1, 1))).toBeNull()
    expect(routeAlong(square, 'road', at(90_000, 0), at(0, 0))).toBeNull()
  })
  // The real check of the search: never dearer than a plain search over a random network.
  it('is the shortest one in random networks', () => {
    let seed = 7
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let round = 0; round < 60; round += 1) {
      const nodes = Array.from({ length: 14 }, () => [Math.floor(random() * 9000), Math.floor(random() * 6000)])
      const pairs = nodes.flatMap((_, a) => nodes.flatMap((__, b) => (a < b && random() < 0.25 ? [[a, b]] : [])))
      if (!pairs.length) continue
      const made = network(...pairs.map(([a, b]) => edge(3, ...nodes[a], ...nodes[b])))
      const far = nodes.map((_, a) => nodes.map((__, b) => (a === b ? 0 : Infinity)))
      for (const [a, b] of pairs) far[a][b] = far[b][a] = distanceM([at(nodes[a][0], nodes[a][1]), at(nodes[b][0], nodes[b][1])])
      for (const k of nodes.keys()) for (const a of nodes.keys()) for (const b of nodes.keys()) far[a][b] = Math.min(far[a][b], far[a][k] + far[k][b])
      const found = routeAlong(made, 'road', at(nodes[0][0], nodes[0][1]), at(nodes[1][0], nodes[1][1]))
      // Leaving the lines may be cheaper than a long way round, so it can only be shorter.
      if (far[0][1] < Infinity) expect(distanceM(found!.points)).toBeLessThanOrEqual(far[0][1] * 1.003)
    }
  })
})

describe('a combined leg', () => {
  const river = network(edge(0, 0, 0, 10_000, 0)), rail = network(edge(0, 5000, -5000, 5000, 9000))
  it('changes from a river to a railway where they cross', () => {
    const leg = routeAlong(combine({ water: river, rail }, at(0, 0), at(5000, 9000), 10), 'mix', at(0, 0), at(5000, 9000))!
    expect(rounded(leg.points)).toEqual([[0, 0], [5000, 0], [5000, 9000]])
  })
  it('does not end at a crossing in the end of a line', () => {
    const touching = network(edge(0, 5000, 0, 5000, 9000))
    expect(rounded(routeAlong(combine({ water: river, rail: touching }, at(0, 0), at(5000, 9000), 10), 'mix', at(0, 0), at(5000, 9000))!.points)).toEqual([[0, 0], [5000, 0], [5000, 9000]])
  })
  // 2027-01-01: only the first place of a line was tested against the area around the leg.
  // 0.01 degree is 1.1 km: the lines leave the 2 km around the leg, and stay within the 8 km of the search.
  it.each([
    ['begins outside', edge(0, 5000, 14_000, 5000, -1000)],
    ['ends outside', edge(0, 5000, -1000, 5000, 14_000)],
    ['only passes through', edge(0, 5000, 14_000, 5000, -6000)],
  ])('uses a line which %s', (_name, far) => {
    const leg = routeAlong(combine({ water: river, rail: network(far) }, at(0, 0), at(5000, 9000), 2), 'mix', at(0, 0), at(5000, 9000))
    expect(leg && rounded(leg.points)).toEqual([[0, 0], [5000, 0], [5000, 9000]])
  })
  it('leaves out what does not come near', () => {
    const alone = combine({ water: river }, at(0, 0), at(5000, 9000), 2).edges
    expect(combine({ water: river, rail: network(edge(0, 5000, 14_000, 6000, 12_000)) }, at(0, 0), at(5000, 9000), 2).edges).toHaveLength(alone.length)
  })
  // 2027-01-01: a line from beyond the loaded tiles was used when another leg had loaded it before.
  // Until the long lines were cut, such a line was left out altogether: and with it most power lines.
  it.each([['begins', edge(0, 5000, 40_000, 5000, -1000)], ['ends', edge(0, 5000, -1000, 5000, 40_000)]])('takes of a line that %s beyond the area of the search only the pieces within it', (_name, far) => {
    const { edges, nodeY } = combine({ water: river, rail: network(far) }, at(0, 0), at(5000, 9000), 10)
    // The area ends 8 km north of the leg, at 9000 + 7194 units.
    expect(Math.max(...edges.flatMap(({ a, b }) => [nodeY[a], nodeY[b]])) - 5_000_000).toBeLessThanOrEqual(16_194)
    // And the part of the line inside is a way: up the railway, 4.4 km past the last point.
    const leg = routeAlong(combine({ water: river, rail: network(far) }, at(0, 0), at(5000, 9000), 10), 'mix', at(0, 0), at(5000, 13_000))
    expect(leg && rounded(leg.points)).toEqual([[0, 0], [5000, 0], [5000, 13_000]])
  })
  it('leaves out streams', () => {
    expect(combine({ water: network(edge(2, 0, 0, 10_000, 0)) }, at(0, 0), at(10_000, 0), 10).edges).toEqual([])
  })
})

describe('the options of a leg', () => {
  it('are the straight one and what leads there without a long detour', () => {
    const road = network(edge(3, 0, 0, 5000, 2000, 10_000, 0)), rail = network(edge(0, 0, 0, 0, 30_000, 10_000, 0))
    const options = legOptions({ road, rail, water: network() }, at(0, 0), at(10_000, 0))
    expect(options.map(({ along }) => along)).toEqual(['straight', 'road'])
    expect(options[1].detour).toBeGreaterThan(1.1)
    expect(options[1].lengthM).toBeCloseTo(distanceM(options[1].points))
  })
  it('leave out a combination that is one of the lines alone, but a leg along it is still found', () => {
    const river = network(edge(0, 0, 0, 5000, 2000, 10_000, 0))
    expect(legOptions({ water: river }, at(0, 0), at(10_000, 0)).map(({ along }) => along)).toEqual(['straight', 'water'])
    expect(rounded(wayAlong({ water: river }, 'mix', at(0, 0), at(10_000, 0))!.points)).toEqual([[0, 0], [5000, 2000], [10_000, 0]])
  })
  // 2026-12-31: as long as another option was enough to leave the combination out.
  it('offer a combination that is as long as a road but leads elsewhere', () => {
    const road = network(edge(1, 0, 0, 5000, -3000, 10_000, 0))
    const river = network(edge(0, 0, 0, 5000, 3000)), rail = network(edge(0, 5000, 3000, 10_000, 0))
    const options = legOptions({ road, water: river, rail }, at(0, 0), at(10_000, 0))
    expect(options.map(({ along }) => along)).toEqual(['straight', 'road', 'mix'])
    expect(Math.abs(options[2].lengthM / options[1].lengthM - 1)).toBeLessThan(0.01)
  })
  it('leave out a combination that is a road but for a short piece', () => {
    // One village in the middle is passed on the other side, 330 m away for 2 % of the way.
    const road = network(edge(3, 0, 0, 24_500, 0), edge(3, 24_500, 0, 24_500, -300, 25_500, -300, 25_500, 0), edge(3, 25_500, 0, 50_000, 0))
    const water = network(edge(0, 0, 0, 24_500, 0), edge(0, 24_500, 0, 25_500, 0), edge(0, 25_500, 0, 50_000, 0))
    expect(legOptions({ road, water }, at(0, 0), at(50_000, 0)).map(({ along }) => along)).toEqual(['straight', 'road', 'water'])
  })
  it('are none along a layer without data or with too long a detour', () => {
    const rail = network(edge(0, 0, 0, 0, 30_000, 10_000, 0))
    expect(wayAlong({ rail }, 'rail', at(0, 0), at(10_000, 0))).toBeNull()
    expect(wayAlong({ rail }, 'lane', at(0, 0), at(10_000, 0))).toBeNull()
  })
})
