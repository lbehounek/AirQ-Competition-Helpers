// 2027-01-01, review of the search: the way back was another way. Of 150 legs per kind of
// line, 14 along power lines, 12 along rivers and 7 combined ones were offered in one direction
// only, and the lengths of 20 combined ways differed by more than 1 %. Lines have no direction
// for an aircraft, so a leg and the same leg turned round must get the same way.

import { describe, expect, it } from 'vitest'
import { MIX_PARTS } from '../src/classes.ts'
import { combine, Network, wayAlong, type LegOption, type LngLat } from '../src/index.ts'
import { findWay } from '../src/routeAlong.ts'

const edge = (kind: number, ...points: number[]) => ({ kind, points: Int32Array.from(points.map((value, i) => (i % 2 ? 5_000_000 : 1_500_000) + value)) })
const at = (x: number, y: number): LngLat => [(1_500_000 + x) / 100_000, (5_000_000 + y) / 100_000]
const network = (...edges: ReturnType<typeof edge>[]) => { const made = new Network(); made.add(edges); return made }
/** A way as its places, or null. */
const placesOf = (way: LegOption | null) => way && way.points.map(([x, y]) => [x, y])
/** The way from one point to the other, and the way back turned round: the two have to be one. */
const bothWays = (networks: Parameters<typeof wayAlong>[0], along: Parameters<typeof wayAlong>[1], a: LngLat, b: LngLat) =>
  [placesOf(wayAlong(networks, along, a, b)), placesOf(wayAlong(networks, along, b, a))?.reverse() ?? null]

describe('the way back is the same way (2027-01-01)', () => {
  // The search without sharp turns kept one state per node. The cheap way reached the junction
  // first and could not turn there; the dearer one, which comes from the other side and can,
  // was thrown away as dearer. (Water 49.24997,14.27435 -> 49.26864,14.22623: found, and not the way back.)
  it('a junction is reached by the dearer line when only that one can go on from it', () => {
    const rail = network(
      edge(0, 0, -6000, 5000, -3000), edge(0, 5000, -3000, 10_000, 0), // the short way to the junction, heading north-east
      edge(0, 5000, -3000, 10_200, 1000, 10_000, 0), // around, into the junction from the north
      edge(0, 10_000, 0, 8000, -60_000), // and on to the south: 134 degrees from the short way, straight on from the other
    )
    const [there, back] = bothWays({ rail }, 'rail', at(0, -6000), at(8000, -60_000))
    expect(there).not.toBeNull()
    // Around, through the bend north of the junction.
    expect(there!.some(([, y]) => y > 50.009)).toBe(true)
    expect(back).toEqual(there)
  })
  // A fork near the first point was not judged (too little of the way behind it), the same fork
  // near the last point was. (Power 49.11289,16.70000 -> 49.06204,16.29377.) Now a fork counts
  // by its distance to both points.
  it.each([[30, 'is offered'], [80, 'is not offered']])('a way that turns back at a fork %i m from one of its points %s, whichever point it is', (metres, _what) => {
    // A branch leaves the track straight on, and within 100 m it has curled round to run back: 136 degrees.
    // It never comes within 25 m of the point, which lies on the track just before the fork.
    const east = (m: number) => Math.round(5000 + m / 0.7177), north = (m: number) => Math.round(m / 1.11195)
    const tracks = network(
      edge(0, 0, 0, 5000, 0), edge(0, 5000, 0, 9000, 0),
      edge(0, 5000, 0, east(30), north(15), east(-60), north(40), -5000, 9000),
    )
    const [there, back] = bothWays({ rail: tracks }, 'rail', at(east(-metres), 0), at(-5000, 9000))
    expect(back).toEqual(there)
    expect(there !== null).toBe(metres < 50)
  })
  it('a combined way is put together from the same lines for both directions', () => {
    // The room around a combined leg was measured at the latitude of its first point: a line at its
    // eastern edge was in for one direction and out for the other. From 60 to 50 degrees north here.
    const water = new Network(), rail = new Network()
    const place = (lng: number, lat: number) => [Math.round(lng * 100_000), Math.round(lat * 100_000)]
    // 6 km to the east of the eastern point is 0.1079 degree at 60 degrees north and 0.0839 at 50.
    water.add([{ kind: 0, points: Int32Array.from([...place(15, 50), ...place(15, 60)]) }])
    rail.add([{ kind: 0, points: Int32Array.from([...place(15.095, 55), ...place(15.095, 55.02)]) }])
    const a: LngLat = [15, 50.01], b: LngLat = [15, 59.99]
    expect(combine({ water, rail }, a, b, 6).edges.length).toBe(combine({ water, rail }, b, a, 6).edges.length)
    expect(wayAlong({ water, rail }, 'mix', a, b)?.lengthM).toEqual(wayAlong({ water, rail }, 'mix', b, a)?.lengthM)
  })
})

describe('on random networks a leg and the leg turned round get the same way', () => {
  /** `rounds` networks of 16 places, joined at random; every pair of places asked both ways. */
  function compare(along: 'rail' | 'power' | 'mix', seedOf: number, rounds: number, width: number, height: number) {
    let seed = seedOf, offered = 0
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let round = 0; round < rounds; round += 1) {
      const nodes = Array.from({ length: 16 }, () => [Math.floor(random() * width), Math.floor(random() * height)])
      const networks: Partial<Record<'rail' | 'power' | 'water' | 'road', Network>> = {}
      nodes.forEach((_, a) => nodes.forEach((__, b) => {
        if (a >= b || random() >= 0.2) return
        const { layer, kinds } = along === 'mix' ? MIX_PARTS[Math.floor(random() * MIX_PARTS.length)] : { layer: along, kinds: [0] }
        const made = (networks[layer as 'rail'] ??= new Network())
        made.add([edge(kinds[Math.floor(random() * kinds.length)], nodes[a][0], nodes[a][1], nodes[b][0], nodes[b][1])])
      }))
      for (let a = 0; a < nodes.length; a += 1) {
        for (let b = a + 1; b < nodes.length; b += 1) {
          const [there, back] = bothWays(networks, along, at(nodes[a][0], nodes[a][1]), at(nodes[b][0], nodes[b][1]))
          expect(back).toEqual(there)
          if (there) offered += 1
        }
      }
    }
    return offered
  }
  // These count ways, not time. The limit is only there so that a search that never ends is
  // noticed: the work takes seconds, and minutes on a computer that is busy with other things.
  const PATIENCE = 300_000
  // Acute forks everywhere, so the search without sharp turns is what is tested.
  it('along railways', () => { expect(compare('rail', 5, 25, 9000, 6000)).toBeGreaterThan(300) }, PATIENCE)
  it('along power lines', () => { expect(compare('power', 9, 25, 3000, 2000)).toBeGreaterThan(300) }, PATIENCE)
  it('along a combination of lines', () => { expect(compare('mix', 3, 12, 9000, 6000)).toBeGreaterThan(100) }, PATIENCE)
  // `wayAlong` turns a leg round itself before it asks, so the tests above do not see whether
  // the search does. It has to: `routeAlong` is asked directly, and the search without sharp
  // turns and two ways of one price give another way from the other end.
  it('in the search itself, with and without sharp turns', () => {
    let seed = 29, found = 0
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let round = 0; round < 25; round += 1) {
      const nodes = Array.from({ length: 16 }, () => [Math.floor(random() * 9000), Math.floor(random() * 6000)])
      const rail = new Network()
      nodes.forEach((_, a) => nodes.forEach((__, b) => { if (a < b && random() < 0.2) rail.add([edge(0, nodes[a][0], nodes[a][1], nodes[b][0], nodes[b][1])]) }))
      for (let a = 0; a < nodes.length; a += 1) {
        for (let b = a + 1; b < nodes.length; b += 1) {
          for (const limits of [{}, { maxTurnDeg: 120 }]) {
            const there = findWay(rail, 'rail', at(nodes[a][0], nodes[a][1]), at(nodes[b][0], nodes[b][1]), limits)
            const back = findWay(rail, 'rail', at(nodes[b][0], nodes[b][1]), at(nodes[a][0], nodes[a][1]), limits)
            expect(back && { ...back, points: [...back.points].reverse() }).toEqual(there)
            if (there) found += 1
          }
        }
      }
    }
    expect(found).toBeGreaterThan(600)
  }, PATIENCE)
})
