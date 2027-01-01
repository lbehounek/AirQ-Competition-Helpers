import { describe, expect, it } from 'vitest'
import { distanceM, nearLines, Network, ON_LINE_M, type LngLat } from '../src/index.ts'

const line = (...points: number[]) => { const made = new Network(); made.add([{ kind: 0, points: Int32Array.from(points) }]); return made }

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
})
