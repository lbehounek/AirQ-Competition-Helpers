// Turning points are placed where their gate crosses the drawn track. Turf's
// `lineIntersect` over the whole track missed crossings: FP of RF_RED.kml and
// RF_2_RED.kml was reported as having no gate, and with the lines of RF_RED.kml stored
// in another order the finish moved by 308 m (2026-12-29).

import { describe, expect, it } from 'vitest'
import { lineString, point } from '@turf/helpers'
import { nearestPointOnLine } from '@turf/nearest-point-on-line'
import { minHeap } from '../src/corridors/minHeap'
import { gridOf } from '../src/corridors/pointGrid'
import { buildPreciseCorridorsAndGates } from '../src/corridors/preciseCorridor'
import { buildContinuousTrack, calculateDistance, type LonLatAlt } from '../src/corridors/segments'
import { crossingsOf, nearestOnTrack } from '../src/corridors/trackLookup'
import { courseFiles, fixture, readCourseFile } from './support/courseMatcher'
import { lineCount, withLines } from './support/courseSamples'

/** Numbers from 0 to 1 that are the same in every run. */
function randomFrom(seed: number) {
  let state = seed
  return () => (state = (state * 1_664_525 + 1_013_904_223) >>> 0) / 2 ** 32
}

describe('the place of a turning point on the track (2026-12-29)', () => {
  it('a gate that goes through a vertex of the track is found', () => {
    for (const name of ['RF_RED.kml', 'RF_2_RED.kml']) {
      const { warnings } = buildPreciseCorridorsAndGates(readCourseFile(fixture(name)))
      expect(warnings.filter(w => w.key === 'noGateLine' && w.name === 'FP'), name).toEqual([])
    }
  })

  it('does not depend on the order of the lines in the file', () => {
    const file = readCourseFile(fixture('RF_RED.kml'))
    const finish = (course: typeof file) =>
      buildPreciseCorridorsAndGates(course).exactPoints.find(p => p.properties?.name === 'FP')!.geometry.coordinates as LonLatAlt
    const expected = finish(file)
    const random = randomFrom(99)
    const original = Array.from({ length: lineCount(file) }, (_, i) => i)
    for (let round = 0; round < 60; round++) {
      const order = original.map(i => ({ i, key: random() })).sort((a, b) => a.key - b.key).map(({ i }) => i)
      const reversed = new Set(original.filter(() => random() < 0.5))
      expect(calculateDistance(finish(withLines(file, order, i => reversed.has(i))), expected), `round ${round}`).toBeLessThan(1)
    }
  })

  it('finds every crossing, also in a vertex, and none beside the gate', () => {
    const track: LonLatAlt[] = [[0, 0], [2, 0], [2, 2], [0, 2]]
    expect(crossingsOf(track, [[1, -1], [1, 3]])).toEqual([[1, 0], [1, 2]])
    // Through the corner, which belongs to two pieces.
    expect(crossingsOf(track, [[1, 1], [3, -1]])).toEqual([[2, 0], [2, 0]])
    expect(crossingsOf(track, [[1, 0.1], [1, 1.9]])).toEqual([])
    // Parallel to a piece.
    expect(crossingsOf(track, [[0, 1], [1, 1]])).toEqual([])
  })

  it('the nearest point is the one turf finds over the whole track', () => {
    const random = randomFrom(7)
    for (const file of courseFiles()) {
      const track = buildContinuousTrack(readCourseFile(file))
      const whole = lineString(track.map(c => [c[0], c[1]]))
      for (let i = 0; i < 60; i++) {
        const near = track[Math.floor(random() * track.length)]
        const reach = i % 3 === 0 ? 1 : 0.02
        const target: LonLatAlt = [near[0] + (random() - 0.5) * reach, near[1] + (random() - 0.5) * reach]
        const expected = nearestPointOnLine(whole, point([target[0], target[1]]))
        const found = nearestOnTrack(track, target)
        expect(found.coord).toEqual(expected.geometry.coordinates)
        expect(found.index).toBe(expected.properties.index)
      }
    }
  })
})

describe('gridOf', () => {
  it('visits every point within the radius, compared with looking at all of them', () => {
    const random = randomFrom(3)
    for (const middle of [[15, 50], [-70, -33], [179.9, 68], [0, 0]]) {
      const points = Array.from({ length: 400 }, (): [number, number] =>
        [middle[0] + (random() - 0.5) * 0.5, middle[1] + (random() - 0.5) * 0.5])
      const visitNear = gridOf(points)
      for (const radiusM of [0, 0.5, 60, 1000, 20_000]) {
        for (const at of points.slice(0, 20)) {
          const visited = new Set<number>()
          visitNear(at, radiusM, i => {
            expect(visited.has(i)).toBe(false)
            visited.add(i)
          })
          const near = points.flatMap((p, i) => (calculateDistance(p, at) <= radiusM ? [i] : []))
          expect(near.filter(i => !visited.has(i))).toEqual([])
        }
      }
    }
  })
})

describe('minHeap', () => {
  it('gives the values from the smallest, also when they are added in between', () => {
    const random = randomFrom(1)
    const heap = minHeap<number>((a, b) => a < b)
    expect(heap.pop()).toBeUndefined()
    const first = Array.from({ length: 200 }, () => Math.floor(random() * 50))
    first.forEach(heap.push)
    const out = Array.from({ length: 100 }, () => heap.pop()!)
    expect(out).toEqual([...first].sort((a, b) => a - b).slice(0, 100))
    heap.push(-1)
    expect(heap.pop()).toBe(-1)
  })
})
