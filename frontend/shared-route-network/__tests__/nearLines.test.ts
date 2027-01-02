import { describe, expect, it } from 'vitest'
import { distanceM, nearLines, Network, ON_LINE_M, routeAlong, type LngLat } from '../src/index.ts'

const lines = (...all: number[][]) => { const made = new Network(); made.add(all.map((points) => ({ kind: 0, points: Int32Array.from(points) }))); return made }
const line = (...points: number[]) => lines(points)

describe('the lines near a place', () => {
  const place: LngLat = [15.05, 50.001] // 111 m north of the road
  const road = line(1_500_000, 5_000_000, 1_510_000, 5_000_000), water = line(1_500_000, 5_000_050, 1_510_000, 5_000_050)
  it('are the nearest of each layer, the nearest first', () => {
    const near = nearLines({ road, water, rail: new Network() }, place)
    expect(near.map(({ along }) => along)).toEqual(['water', 'road'])
    expect(near[1]).toMatchObject({ at: [15.05, 50] })
    expect(near[1].distanceM).toBeCloseTo(111, 0)
  })
  it('are none when everything is over a kilometre away', () => {
    expect(nearLines({ road }, [15.05, 50.01])).toEqual([])
  })
  it('give a place that lies on the line', () => {
    const slanted = line(1_500_000, 5_000_000, 1_507_003, 5_003_001)
    const [{ at }] = nearLines({ road: slanted }, [15.03, 50.018])
    expect(nearLines({ road: slanted }, at)[0].distanceM).toBeLessThan(2)
    expect(distanceM([at, nearLines({ road: slanted }, at)[0].at])).toBeLessThan(ON_LINE_M)
  })

  // 2027-01-02: the distance was measured to the place rounded to the grid, the search measures to
  // the exact one. A point 25.02 m from a road lay on it for the screen (24.73 m) and not for the
  // search, so its leg got neither the way nor the step onto the road.
  it('are said to have the place on them only where the search can follow them', () => {
    const road = line(1_500_000, 5_000_000, 1_507_003, 5_003_001), end: LngLat = [15.07003, 50.03001]
    const around = Array.from({ length: 400 }, (_, i): LngLat => [15.02 + i * 1.37e-5, 50.00857 + i * 0.5871e-5 + 0.00024 + (i % 20) * 2e-6])
    const on = around.filter((at) => nearLines({ road }, at)[0].isOn)
    expect(on.length).toBeGreaterThan(50)
    expect(on.length).toBeLessThan(350)
    expect(on.filter((at) => !routeAlong(road, 'road', at, end))).toEqual([])
  })

  // 2027-01-01: only the nearest line of a layer was given, so a siding hid the railway behind it.
  describe('of one layer', () => {
    const at: LngLat = [15.05, 50], metres = (north: number) => Math.round(5_000_000 + north / 1.11195)
    /** A line from west to east, so many metres north of the place. */
    const beside = (north: number, west = 1_500_000, east = 1_510_000) => [west, metres(north), east, metres(north)]
    const distances = (network: Network) => nearLines({ rail: network }, at).map(({ distanceM: far }) => Math.round(far / 10) * 10)
    it('are also those behind the nearest one, three at most', () => {
      expect(distances(lines(beside(300), beside(100, 1_504_900, 1_505_100)))).toEqual([100, 300])
      expect(distances(lines(beside(500), beside(100), beside(900), beside(300)))).toEqual([100, 300, 500])
    })
    it('are one when they meet near the place, however many edges that is', () => {
      const north = metres(100)
      expect(distances(lines([1_500_000, north, 1_504_000, north], [1_504_000, north, 1_510_000, north], [1_504_000, north, 1_505_000, metres(400)]))).toEqual([100])
    })
    it('are one when a point on the first lies on the other as well, as on the two tracks of a railway', () => {
      expect(distances(lines(beside(100), beside(112), beside(300)))).toEqual([100, 300])
    })
    // 2027-01-01: a brook that joins the river behind the point hid the river.
    it('are two when they meet near the place and are not of one class, as a brook and its river', () => {
      const mixed = new Network(), river = beside(400), brook = [1_505_000, metres(100), 1_505_200, metres(100), 1_507_000, metres(400)]
      mixed.add([{ kind: 0, points: Int32Array.from([...river.slice(0, 2), 1_507_000, metres(400)]) }, { kind: 0, points: Int32Array.from([1_507_000, metres(400), ...river.slice(2)]) }, { kind: 2, points: Int32Array.from(brook) }])
      expect(distances(mixed)).toEqual([100, 400])
    })
    it('say which of them meet anywhere, and every line a point put there would lie on', () => {
      const parts = (network: Network, place: LngLat = at) => nearLines({ rail: network }, place).map(({ parts: of }) => of)
      const [[stub], [main]] = parts(lines(beside(100, 1_504_900, 1_505_100), beside(300)))
      expect(stub).not.toBe(main)
      const far = beside(300), [west, north] = far, joined = lines([west, north, 1_530_000, north], [1_530_000, north, 1_530_000, metres(-500)], beside(100, 1_504_900, 1_505_100))
      const [, [here]] = parts(joined), [[there]] = parts(joined, [15.299, 49.997])
      expect(there).toBe(here)
      expect(parts(lines(beside(100), beside(112)))[0]).toHaveLength(2)
    })
    it('are two when they meet only farther away', () => {
      const [west, north, east] = beside(100), south = metres(-200)
      expect(distances(lines([west, north, east, north], [east, north, 1_530_000, metres(0)], [1_530_000, metres(0), east, south], [east, south, west, south]))).toEqual([100, 200])
    })
  })
})
