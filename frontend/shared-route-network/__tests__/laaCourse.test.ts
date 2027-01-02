// The course against the rules of LAA ČR (Sportovní řád UL 2026). Each test names its article.
import { describe, expect, it } from 'vitest'
import { asMeasured, distanceM, EMPTY_DRAWING, exemptRadiusM, flownTwice, laaBreachesOf, laaCourseBreaches, limitsOf, type CourseDrawing, type LaaCourseBreach, type LngLat } from '../src/index.ts'

const START: LngLat = [15, 50]
/** The place `km` from another one under a compass heading. */
const go = ([lng, lat]: LngLat, heading: number, km: number): LngLat => {
  const rad = (heading * Math.PI) / 180, deg = (km * 1000) / 111_195.08
  return [lng + (deg * Math.sin(rad)) / Math.cos((lat * Math.PI) / 180), lat + deg * Math.cos(rad)]
}
/** Straight legs one after another, each by its heading and length in km. */
const course = (...moves: ReadonlyArray<readonly [number, number]>) => {
  let at = START
  return moves.map(([heading, km]) => { const from = at; at = go(at, heading, km); return { points: [from, at] as LngLat[] } })
}
const said = (found: readonly LaaCourseBreach[]) => found.map((breach) => ('at' in breach && typeof breach.at === 'number' ? [breach.rule, breach.at] : [breach.rule]))

describe('the size of a course of class B (LAA art. 2.8.7(f))', () => {
  it('2.8.7(f)(4): a leg has 5 to 30 km', () => {
    expect(said(laaCourseBreaches(course([0, 4.9], [0, 5.01], [0, 29.9], [0, 30.2]), 'B'))).toEqual([['legMin', 0], ['legMax', 3]])
    expect(laaCourseBreaches(course([0, 4.9]), 'B')[0]).toMatchObject({ article: '2.8.7(f)(4)', valueM: 4900, limitM: 5000 })
  })

  it('2.8.2(a): lengths are compared as they are printed, to 0.01 km', () => {
    expect([204, 205, 4994, 4996].map(asMeasured)).toEqual([200, 210, 4990, 5000])
    expect(laaCourseBreaches(course([0, 4.996]), 'B')).toEqual([])
    expect(said(laaCourseBreaches(course([0, 4.994]), 'B'))).toEqual([['legMin', 0]])
  })

  it('2.8.7(f)(1): at most eight turning points besides the start and the finish', () => {
    const legs = (count: number) => course(...Array.from({ length: count }, () => [0, 6] as const))
    expect(laaCourseBreaches(legs(9), 'B')).toEqual([])
    expect(laaCourseBreaches(legs(10), 'B')).toEqual([{ rule: 'otherPointsMax', article: '2.8.7(f)(1)', value: 9, limit: 8 }])
  })

  it('2.8.7(f)(3): at most 125 km together', () => {
    const legs = (last: number) => course([0, 25], [0, 25], [0, 25], [0, 25], [0, last])
    expect(laaCourseBreaches(legs(24.9), 'B')).toEqual([])
    expect(laaCourseBreaches(legs(25.1), 'B')).toMatchObject([{ rule: 'totalMax', article: '2.8.7(f)(3)', valueM: 125_100, limitM: 125_000 }])
  })

  it('1.2.2: class A has none of these limits; B is the class when nobody has said one', () => {
    const wrong = course([0, 1], [0, 60], [0, 90])
    expect(laaCourseBreaches(wrong, 'A')).toEqual([])
    expect(laaCourseBreaches(wrong)).toEqual(laaCourseBreaches(wrong, 'B'))
  })
})

describe('no part of a course is flown twice (LAA art. 2.10.3)', () => {
  const twice = (legs: Parameters<typeof flownTwice>[0]) => flownTwice(legs).map(({ legs: pair }) => pair)

  it('2.10.3(c): a leg that enters the corridor of another one, 500 m on each side, in class A too', () => {
    // There, a short way to the side, and back beside it.
    const back = (sideKm: number) => course([0, 20], [90, sideKm], [180, 20])
    expect(twice(back(0.6))).toEqual([])
    expect(twice(back(0.4))).toContainEqual([0, 2])
    expect(laaCourseBreaches(back(0.4), 'A')).toContainEqual(expect.objectContaining({ rule: 'flownTwice', article: '2.10.3(c)', legs: [0, 2], alongFeatures: false }))
  })

  it('2.10.3(c): says how near the legs come and where', () => {
    const [first] = flownTwice(course([0, 20], [90, 0.3], [180, 20])).filter(({ legs }) => legs[0] === 0 && legs[1] === 2)
    expect(Math.abs(first.apartM! - 300)).toBeLessThan(5)
    expect(Math.abs(first.at[0] - go(START, 90, 0.3)[0])).toBeLessThan(0.0005)
  })

  it('2.10.3(c): legs that cross', () => {
    const [a, b, c, d] = [START, go(START, 90, 10), go(START, 0, 10), go(go(START, 90, 10), 0, 10)]
    expect(twice([{ points: [a, d] }, { points: [d, c] }, { points: [c, b] }])).toEqual([[0, 2]])
  })

  it('2.10.3(d): the corridors around a turning point overlap by themselves and are exempt', () => {
    for (const turn of [0, 45, 90, 135, 150, 165]) expect(twice(course([0, 20], [turn, 20])), `${turn}`).toEqual([])
    const radius = (turn: number) => { const [a, b] = course([0, 20], [turn, 20]); return Math.round(exemptRadiusM(a.points, b.points)) }
    expect([0, 45, 90, 135].map(radius).map((m, i) => Math.abs(m - [500, 541, 707, 1307][i]) < 3)).toEqual([true, true, true, true])
  })

  it('2.10.3(d): but not a course that turns back along itself', () => {
    expect(twice(course([0, 20], [180, 20]))).toEqual([[0, 1]])
    expect(twice(course([0, 20], [178, 20]))).toEqual([[0, 1]])
  })

  it('2.10.3(h): a winding road is not compared with itself, a track from a file is', () => {
    const loop = [START, go(START, 0, 3), go(go(START, 0, 3), 90, 0.2), go(START, 90, 0.2)]
    expect(twice([{ points: loop, followsFeature: true }])).toEqual([])
    expect(flownTwice([{ points: loop }])).toMatchObject([{ legs: [0, 0], apartM: null }])
  })

  it('2.10.3(h): two legs along features are compared, and the breach says what they are', () => {
    const [there, side, back] = course([0, 20], [90, 0.3], [180, 20])
    const found = flownTwice([{ ...there, followsFeature: true }, side, { ...back, followsFeature: true }])
    expect(found.find(({ legs }) => legs[0] === 0 && legs[1] === 2)).toMatchObject({ alongFeatures: true })
  })

  it('a long course is checked in a moment', () => {
    const legs = course(...Array.from({ length: 20 }, (_, i) => [(i * 47) % 360, 25] as const))
    const from = performance.now()
    flownTwice(legs)
    expect(performance.now() - from).toBeLessThan(5000)
  })
})

describe('a drawing checked against the rules of LAA', () => {
  const line = (from: LngLat, to: LngLat) => [from, to] as const
  const far = go(START, 0, 4)
  const drawing: CourseDrawing = {
    ...EMPTY_DRAWING, rules: { kind: 'laa' },
    points: [{ id: 'a', at: START }, { id: 'b', at: far }],
    legs: [{ along: 'straight', state: 'done', scenic: false, line: line(START, far) }],
  }
  it('has no limits of the FAI kind and its own check by the class', () => {
    expect(limitsOf(drawing.rules)).toBeNull()
    expect(said(laaBreachesOf(drawing, 'B')!)).toEqual([['legMin', 0]])
    expect(laaBreachesOf(drawing, 'A')).toEqual([])
  })
  it('is not checked with other rules or none', () => {
    expect(laaBreachesOf({ ...drawing, rules: null })).toBeNull()
    expect(laaBreachesOf({ ...drawing, rules: { kind: 'fai', discipline: 'rally' } })).toBeNull()
  })
  it('the legs of the helper have the lengths they are asked for', () => {
    expect(Math.abs(distanceM(course([73, 12])[0].points) - 12_000)).toBeLessThan(20)
  })
})
