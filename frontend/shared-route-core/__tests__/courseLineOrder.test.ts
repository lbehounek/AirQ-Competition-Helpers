// A planner may draw a leg from its far end and store the lines as they come. The
// first version of the curved-leg fix gave such a line to the neighbouring leg:
// BLUE.kml with the line TP 1 → TP 2 reversed had 111 of 382 points with a wrong
// turning point, RED.kml with all lines reversed 306 of 346, where the older
// straight-line code had none (review, 2026-12-29).
//
// Every point on the course must keep its leg whatever is done to the lines. Zero
// wrong points also means that no file is worse than with straight lines.

import { describe, expect, it } from 'vitest'
import { basename } from 'path'
import { calculateDistance } from '../src/corridors/segments'
import { buildCourse, courseFiles, readCourseFile } from './support/courseMatcher'
import { lineCount, samplesAlongCourse, withLines, wrongLegs } from './support/courseSamples'

/** Repeatable numbers in 0..1, so that a failing order can be run again. */
function seededRandom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

/** The numbers 0..count-1 in an order given by `random`. */
const shuffled = (count: number, random: () => number): number[] =>
  Array.from({ length: count }, (_, i) => ({ i, key: random() })).sort((a, b) => a.key - b.key).map(({ i }) => i)

describe('the order and direction of the lines in a course file do not matter (2026-12-29)', () => {
  for (const file of courseFiles()) {
    describe(basename(file), () => {
      const source = readCourseFile(file)
      const count = lineCount(source)
      const inOrder = Array.from({ length: count }, (_, i) => i)
      const original = buildCourse(source)
      const samples = samplesAlongCourse(original, 500)

      /** What is wrong on the course with changed lines: points on a wrong leg and moved waypoints. */
      const problems = (order: readonly number[], reversed: (line: number) => boolean): string[] => {
        const course = buildCourse(withLines(source, order, reversed))
        // The printed distance is measured from the waypoint, so it must stay too.
        // 50 m: the space the track builder closes between two lines.
        const moved = course.waypoints.flatMap((w, i) => {
          const byM = calculateDistance(w.coord, original.waypoints[i].coord)
          return byM > 50 ? [`${w.name} moved by ${Math.round(byM)} m`] : []
        })
        return [...moved, ...wrongLegs(course, original, samples)]
      }

      it('one line reversed, each in turn', () => {
        expect(count).toBeGreaterThan(2)
        const wrong = inOrder.flatMap(k => problems(inOrder, line => line === k).map(p => `line ${k}: ${p}`))
        expect(wrong).toEqual([])
      })

      it('all lines reversed, the order reversed, and both', () => {
        const backwards = [...inOrder].reverse()
        expect(problems(inOrder, () => true)).toEqual([])
        expect(problems(backwards, () => false)).toEqual([])
        expect(problems(backwards, () => true)).toEqual([])
      })

      it('lines in any order, drawn in any direction', () => {
        for (let seed = 1; seed <= 6; seed++) {
          const random = seededRandom(seed)
          const order = shuffled(count, random)
          const turned = new Set(inOrder.filter(() => random() < 0.5))
          expect(problems(order, () => false), `order ${seed}`).toEqual([])
          expect(problems(order, line => turned.has(line)), `order and direction ${seed}`).toEqual([])
        }
      })
    })
  }
})
