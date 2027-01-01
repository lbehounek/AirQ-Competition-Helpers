// Faults and gaps found by the review of the search on 2027-01-01, each with its test.
// (The long lines are in cut.test.ts, the way back in bothDirections.test.ts.)

import { describe, expect, it } from 'vitest'
import { distanceM, Network, routeAlong, SEARCH_MARGIN_KM, searchMarginKm, wayAlong, type LngLat } from '../src/index.ts'

// A unit is 1/100000 of a degree: 0.72 m to the east and 1.11 m to the north.
const edge = (kind: number, numbers: string, ...points: number[]) =>
  ({ kind, ...(numbers && { numbers }), points: Int32Array.from(points.map((value, i) => (i % 2 ? 5_000_000 : 1_500_000) + value)) })
const at = (x: number, y: number): LngLat => [(1_500_000 + x) / 100_000, (5_000_000 + y) / 100_000]
const network = (...edges: ReturnType<typeof edge>[]) => { const made = new Network(); made.add(edges); return made }
/** A line in zigzag from 0, 0 to the east: `halves` strokes of `step` units each, 3000 units (3.3 km) up and down. */
const zigzag = (halves: number, step: number) => Array.from({ length: halves + 1 }, (_, i) => [i * step, i % 2 ? 3000 : 0]).flat()

describe('the room around a leg grows with the leg (2027-01-01)', () => {
  // Road 6 from Cheb towards Prague, 58 km straight: with 8 km of room for every leg it was followed for 45 %.
  it('is half of its length, at least 8 and at most 20 km, whichever point comes first', () => {
    const east = (km: number): LngLat => [15 + km / 71.77, 50]
    expect([10, 24, 60, 300].map((km) => Math.round(searchMarginKm([15, 50], east(km))))).toEqual([SEARCH_MARGIN_KM, 12, 20, 20])
    expect(searchMarginKm(east(60), [15, 50])).toBe(searchMarginKm([15, 50], east(60)))
  })
  it('so a road that swings 12 km out on a leg of 60 km is followed', () => {
    const road = network(edge(2, '6', 0, 0, 41_800, 10_790, 83_600, 0))
    const way = wayAlong({ road }, 'road', at(0, 0), at(83_600, 0))
    expect(way!.detour).toBeLessThan(1.1)
    // On a leg of 20 km the same swing is outside the room of 10 km.
    const short = network(edge(2, '6', 0, 0, 13_950, 10_790, 27_900, 0))
    expect(wayAlong({ road: short }, 'road', at(0, 0), at(27_900, 0))).toBeNull()
  })
  it('and a line that leaves the room is not used, not even between two points that lie on it', () => {
    // One piece of river of 3.9 km; with 1 km of room its western end is 77 m outside.
    const water = network(edge(0, '', 0, 0, 5400, 0))
    expect(routeAlong(water, 'water', at(1500, 0), at(4000, 0), 1)).toBeNull()
    expect(routeAlong(water, 'water', at(1500, 0), at(4000, 0), 1.2)).not.toBeNull()
  })
})

describe('how long a way may be against the straight line (2027-01-01)', () => {
  // The Dyje from Vranov to Znojmo is 2.30 times the straight line, and the only line in its valley.
  it('a river that only winds is followed up to three times the straight line', () => {
    const river = (step: number, halves: number) => wayAlong({ water: network(edge(0, '', ...zigzag(halves, step))) }, 'water', at(0, 0), at(halves * step, 0))
    expect(river(2029, 10)!.detour).toBeGreaterThan(2.4)
    expect(river(1400, 14)).toBeNull() // 3.5 times
  })
  it('but not a way down one river and up another, which turns by more than 100 degrees where they meet', () => {
    // Nine strokes up a winding river, then 110 degrees at the confluence and down the other one.
    const one = zigzag(9, 2029), meet = [18_261, 3000], end = [23_139, 0]
    const apart = network(edge(0, '', ...one), edge(0, '', ...meet, ...end), edge(0, '', ...meet, 18_261, 6000))
    expect(wayAlong({ water: apart }, 'water', at(0, 0), at(end[0], end[1]))).toBeNull()
    // Without the third river there is no fork, and the same line is one river.
    const same = wayAlong({ water: network(edge(0, '', ...one), edge(0, '', ...meet, ...end)) }, 'water', at(0, 0), at(end[0], end[1]))
    expect(same!.detour).toBeGreaterThan(2.2)
  })
  // 49.83946,12.83721 -> 49.85681,12.73157: 2.84 times, 64 % of it brook, down one and up another.
  it('nor a way along streams, which is followed up to 2.2 times as other lines are', () => {
    const along = (...kinds: number[]) => {
      const places = zigzag(10, 2029), half = 10
      const water = network(edge(kinds[0], '', ...places.slice(0, half + 2)), edge(kinds[1], '', ...places.slice(half)))
      return wayAlong({ water }, 'water', at(0, 0), at(10 * 2029, 0))
    }
    // The same winding line of 2.5 times: a river and a canal are followed, a stream for a part of it is not.
    expect(along(0, 1)).not.toBeNull()
    expect(along(0, 2)).toBeNull()
    expect(along(2, 2)).toBeNull()
  })
  it('a railway and a road up to 2.2 times', () => {
    const rail = (step: number, halves: number) => wayAlong({ rail: network(edge(0, '', ...zigzag(halves, step))) }, 'rail', at(0, 0), at(halves * step, 0))
    expect(rail(2600, 8)!.detour).toBeGreaterThan(2) // 2.05 times
    expect(rail(2029, 10)).toBeNull()
  })
  // Of the ways along power lines longer than 1.5 times, 10 of 22 ran past an end or backwards.
  it('a power line up to 1.5 times', () => {
    const power = (step: number, halves: number) => wayAlong({ power: network(edge(1, '', ...zigzag(halves, step))) }, 'power', at(0, 0), at(halves * step, 0))
    expect(power(4744, 4)!.detour).toBeGreaterThan(1.3) // 1.4 times
    expect(power(3106, 6)).toBeNull() // 1.8 times
  })
})

describe('the other carriageway of the road a point lies on (2027-01-01)', () => {
  // 40 m and not 25: that far apart are the carriageways in 1 of 100 places of a motorway.
  it('is a place to begin up to 40 m from the point', () => {
    const motorway = (apart: number) => network(
      edge(0, '1', 0, apart, 30_000, apart), edge(0, '1', 0, 0, 30_000, 0), edge(7, '', 0, apart, 0, 0), edge(7, '', 30_000, apart, 30_000, 0),
    )
    const from = (apart: number) => at(5000, apart), to = at(20_000, 0)
    // 30 m apart: straight along the other carriageway, no hook through the junction at the end.
    expect(wayAlong({ road: motorway(27) }, 'road', from(27), to)!.lengthM).toBeLessThan(distanceM([from(27), to]) + 300)
    // 45 m apart it is another road to the search: around through the junction.
    expect(wayAlong({ road: motorway(41) }, 'road', from(41), to)!.lengthM).toBeGreaterThan(distanceM([from(41), to]) + 5000)
  })
})
