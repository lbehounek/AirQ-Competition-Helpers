import { describe, expect, it } from 'vitest'
import type { LngLat } from '../src/index.ts'
import { comesBackAt } from '../src/shape.ts'

// A unit is 1/100000 of a degree: 0.72 m to the east and 1.11 m to the north at 50 degrees.
const at = (x: number, y: number): LngLat => [15 + x / 100_000, 50 + y / 100_000]
const line = (...places: number[]) => Array.from({ length: places.length / 2 }, (_, i) => at(places[2 * i], places[2 * i + 1]))

describe('a line that comes back', () => {
  it('is one that runs back beside itself', () => {
    // Out for 2.9 km and back 33 m beside.
    expect(comesBackAt(line(0, 0, 4000, 0, 4000, 30, 0, 30), 40, 300)).not.toBeNull()
    expect(comesBackAt(line(0, 0, 4000, 0, 4000, 60, 0, 60), 40, 300)).toBeNull()
  })
  it('is one that crosses itself', () => {
    expect(comesBackAt(line(0, 0, 4000, 0, 4000, 2000, 2000, 2000, 2000, -2000), 40, 300)).not.toBeNull()
  })
  it('is not one that only bends, however sharply', () => {
    // The two arms are nearer than 40 m to each other only for less than 300 m of the way.
    expect(comesBackAt(line(0, 0, 4000, 0, 0, 1500), 40, 300)).toBeNull()
    expect(comesBackAt(line(0, 0, 4000, 0, 4100, 50, 4000, 100, 0, 100), 40, 300)).toBeNull()
  })
  it('depends on how long ago the place was left', () => {
    // A hairpin whose arms run 33 m apart for 360 m.
    const hairpin = line(0, 0, 4000, 0, 4000, 30, 3500, 30, 0, 3000)
    expect(comesBackAt(hairpin, 40, 300)).not.toBeNull()
    expect(comesBackAt(hairpin, 40, 1000)).toBeNull()
  })
})
