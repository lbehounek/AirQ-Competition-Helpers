// A leg may not hold photos right after SP and after every turning point. Where such
// a stretch crosses the corridor of another leg, the photos there belong to that
// corridor. The first version of the curved-leg fix gave them to the crossing leg:
// a photo of TP 3, 9.98 NM, was printed as SP, 2.05 NM (review, 2026-12-29).

import { describe, expect, it } from 'vitest'
import type { Feature, GeoJSON } from 'geojson'
import { buildCourse, type Course } from './helpers/courseMatcher'

type XY = [number, number]
const NM = 1852
/** A place `x` NM east and `y` NM north of the start, as [lng, lat] near 50° N. */
const at = ([x, y]: XY): XY => [15 + (x * NM) / (111_195 * Math.cos((50 * Math.PI) / 180)), 50 + (y * NM) / 111_195]
const line = (...points: XY[]): Feature =>
  ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(at) } })
const waypoint = (name: string, p: XY): Feature =>
  ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: at(p) } })
const file = (...features: Feature[]): GeoJSON => ({ type: 'FeatureCollection', features })
/** A leg drawn as dashes of 400 m with spaces of the same length. */
function dashed(from: XY, to: XY): Feature[] {
  const lengthNm = Math.hypot(to[0] - from[0], to[1] - from[1])
  const pieces = 2 * Math.round((lengthNm * NM) / 800) + 1
  const point = (k: number): XY => [from[0] + ((to[0] - from[0]) * k) / pieces, from[1] + ((to[1] - from[1]) * k) / pieces]
  return Array.from({ length: (pieces + 1) / 2 }, (_, i) => line(point(2 * i), point(2 * i + 1)))
}
/** The turning point a photo at `p` is printed with. */
const from = (course: Course, p: XY) => {
  const [lng, lat] = at(p)
  return course.match([{ id: 'p', lng, lat }]).p?.startName
}

// SP east 12 NM, north 6, west to x = 2, and the last leg south across the first
// one, 2 NM after SP.
const ROUTE: XY[] = [[0, 0], [12, 0], [12, 6], [2, 6], [2, -6]]
const NAMES = ['SP', 'TP 1', 'TP 2', 'TP 3', 'FP']
const crossing = (drawn: Feature[]) => file(...drawn, ...ROUTE.map((p, i) => waypoint(NAMES[i], p)))
/** Beside the crossing: nearer to the first leg, and inside the corridor of the last one. */
const BESIDE: XY[] = [[2.05, 0.02], [1.95, -0.03], [2.1, 0.05], [1.9, -0.08]]

describe('a leg takes no photo from a corridor where it may not hold photos (2026-12-29)', () => {
  it('in the first 5 NM after SP', () => {
    const course = buildCourse(crossing([line(...ROUTE)]))
    expect(course.corridors.map(c => c.startName)).toEqual(['SP', 'TP 1', 'TP 2', 'TP 3'])
    expect(BESIDE.map(p => from(course, p))).toEqual(BESIDE.map(() => 'TP 3'))
  })

  it('unless the option lets photos start 1 NM after SP: then the nearer corridor wins', () => {
    const course = buildCourse(crossing([line(...ROUTE)]), 'rally', true)
    expect(BESIDE.map(p => from(course, p))).toEqual(BESIDE.map(() => 'SP'))
  })

  it('in the first 5 NM of a dashed leg, which has no corridor at all', () => {
    const drawn = [...dashed(ROUTE[0], ROUTE[1]), line(...ROUTE.slice(1))]
    const course = buildCourse(crossing(drawn))
    expect(course.corridors.map(c => c.startName)).toEqual(['TP 1', 'TP 2', 'TP 3'])
    expect(BESIDE.map(p => from(course, p))).toEqual(BESIDE.map(() => 'TP 3'))
    // With the option the dashed leg may hold photos there, and it is nearer.
    const from1Nm = buildCourse(crossing(drawn), 'rally', true)
    expect(BESIDE.map(p => from(from1Nm, p))).toEqual(BESIDE.map(() => 'SP'))
  })

  it('in the first 1 NM after a turning point that is not a neighbour', () => {
    // TP 3 lies 0.5 NM north of the first leg, 8 NM after SP; its leg goes south.
    const route: XY[] = [[0, 0], [12, 0], [12, 6], [8, 0.5], [8, -8]]
    const course = buildCourse(file(line(...route), ...route.map((p, i) => waypoint(NAMES[i], p))))
    const beside: XY[] = [[8.02, 0.05], [7.98, -0.06], [8.03, 0.08]]
    expect(beside.map(p => from(course, p))).toEqual(beside.map(() => 'SP'))
  })

  it('a dashed leg keeps its photos where it crosses a corridor further on', () => {
    // The last leg is dashed and crosses the first one 7 NM after SP and 6 NM after TP 3.
    const route: XY[] = [[0, 0], [12, 0], [12, 6], [7, 6], [7, -6]]
    const course = buildCourse(file(
      line(...route.slice(0, 4)), ...dashed(route[3], route[4]), ...route.map((p, i) => waypoint(NAMES[i], p))))
    expect(course.corridors.map(c => c.startName)).toEqual(['SP', 'TP 1', 'TP 2'])
    expect(from(course, [7.02, 0.08])).toBe('TP 3')
    expect(from(course, [7.08, 0.02])).toBe('SP')
  })
})

// Outside every corridor only the distance to the legs decided, so the stretch without
// photos of the nearest leg still took photos of a crossing leg that has no corridor,
// or whose corridor is in the wrong place (second review, 2026-12-29).
describe('outside the corridors a leg takes no photo where it may not hold any (2026-12-29)', () => {
  it('when the crossing leg is dashed and has no corridor', () => {
    const course = buildCourse(crossing([line(...ROUTE.slice(0, 4)), ...dashed(ROUTE[3], ROUTE[4])]))
    expect(course.corridors.map(c => c.startName)).toEqual(['SP', 'TP 1', 'TP 2'])
    expect(BESIDE.map(p => from(course, p))).toEqual(BESIDE.map(() => 'TP 3'))
  })

  it('when the whole line is drawn from FP to SP', () => {
    const course = buildCourse(crossing([line(...[...ROUTE].reverse())]))
    expect(BESIDE.map(p => from(course, p))).toEqual(BESIDE.map(() => 'TP 3'))
  })

  it('keeps the nearest leg when no other one is within reach', () => {
    const course = buildCourse(crossing([line(...ROUTE.slice(0, 4)), ...dashed(ROUTE[3], ROUTE[4])]))
    // 1 NM after SP and 1 NM from the crossing leg; the corridor reaches 300 m.
    expect(from(course, [1, 0.02])).toBe('SP')
    // 0.2 NM = 370 m from the crossing leg.
    expect(from(course, [1.8, 0.02])).toBe('SP')
    expect(from(course, [2.2, 0.02])).toBe('SP')
  })

  it('keeps a photo on the outer side of a turn', () => {
    // Beyond TP 1, where the first leg ends: the next one holds no photos so early, and
    // the first one is not beside the photo any more. Both are equally far.
    const course = buildCourse(crossing([line(...ROUTE)]))
    expect(from(course, [12.05, -0.05])).toBe('SP')
  })

  it('looks only at the side where the discipline has its corridor', () => {
    // In precision photos are up to 100 m left of the track. The last leg goes south,
    // so its left side is in the east.
    const course = buildCourse(crossing([line(...ROUTE.slice(0, 4)), ...dashed(ROUTE[3], ROUTE[4])]), 'precision')
    const route = [[0, 0], [12, 0], [12, 6], [0.3, 6], [0.3, -6]] as XY[]
    const early = buildCourse(file(
      line(...route.slice(0, 4)), ...dashed(route[3], route[4]), ...route.map((p, i) => waypoint(NAMES[i], p))), 'precision')
    expect(from(early, [0.33, 0.01])).toBe('TP 3')
    expect(from(early, [0.27, 0.01])).toBe('SP')
    // 2 NM after SP photos are allowed in precision, and the first leg is nearer.
    expect(from(course, [2.05, 0.02])).toBe('SP')
  })
})
