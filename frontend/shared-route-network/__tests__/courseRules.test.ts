import { describe, expect, it } from 'vitest'
import { breaches, distanceM, FAI_RULES, turnBetween, type CourseRules, type LngLat } from '../src/index.ts'

const NONE: CourseRules = { legMinNm: null, legMaxNm: null, legsMin: null, legsMax: null, totalMinNm: null, totalMaxNm: null, turnMax: null, straightOnly: false }
/** Legs through places in nautical miles east and north of 50 N 15 E. */
const course = (...places: Array<[east: number, north: number]>) => {
  const points = places.map(([x, y]): LngLat => [15 + x / 60 / Math.cos((50 * Math.PI) / 180), 50 + y / 60])
  return points.slice(1).map((to, i) => ({ points: [points[i], to], lengthM: distanceM([points[i], to]), detour: 1 }))
}
const rulesOf = (legs: ReturnType<typeof course>, rules: Partial<CourseRules>) =>
  breaches(legs, { ...NONE, ...rules }).map((breach) => [breach.rule, 'at' in breach ? breach.at : null])

describe('the rules of a course', () => {
  it('say nothing when none is set, whatever the course', () => {
    expect(breaches(course([0, 0], [0, 1], [0, 0], [90, 0]), NONE)).toEqual([])
    expect(breaches([], { ...NONE, turnMax: 90, legMinNm: 5 })).toEqual([])
  })
  it('name the leg that is too short or too long, not one just inside', () => {
    const legs = course([0, 0], [0, 4.9], [0, 10], [0, 25.2])
    expect(rulesOf(legs, { legMinNm: 5, legMaxNm: 15 })).toEqual([['legMinNm', 0], ['legMaxNm', 2]])
  })
  it('count the legs and the whole length', () => {
    const legs = course([0, 0], [0, 6], [6, 6])
    expect(rulesOf(legs, { legsMin: 3, totalMinNm: 13 })).toEqual([['legsMin', null], ['totalMinNm', null]])
    expect(rulesOf(legs, { legsMax: 1, totalMaxNm: 11 })).toEqual([['legsMax', null], ['totalMaxNm', null]])
    expect(rulesOf(legs, { legsMin: 2, legsMax: 2, totalMinNm: 11, totalMaxNm: 13 })).toEqual([])
  })
  it('name the turning point with a turn that is too sharp', () => {
    expect(rulesOf(course([0, 0], [0, 6], [6, 6], [1, 5]), { turnMax: 135 })).toEqual([['turnMax', 2]])
  })
  it('name a leg that is not straight, as in precision flying', () => {
    const [first, second] = course([0, 0], [0, 30], [0, 62])
    const legs = [first, { ...second, detour: 1.02 }]
    expect(breaches(legs, FAI_RULES.precision)).toEqual([{ rule: 'straightOnly', at: 1 }])
    expect(rulesOf(legs, {})).toEqual([])
  })
  it('fit the FAI disciplines: a turn is not limited in rally, the number of legs is in both', () => {
    const nine = course(...Array.from({ length: 10 }, (_, i): [number, number] => [i % 2 ? 7 : 0, i]))
    expect(breaches(nine, FAI_RULES.rally).map(({ rule }) => rule)).toEqual(['legsMin'])
    const precision = breaches(nine, FAI_RULES.precision).map(({ rule }) => rule)
    expect(precision.filter((rule) => rule !== 'turnMax')).toEqual(['legsMax'])
    expect(precision.filter((rule) => rule === 'turnMax')).toHaveLength(8)
  })
})

describe('a turn', () => {
  const turn = (...places: Array<[number, number]>) => { const [a, b] = course(...places); return turnBetween(a.points, b.points) }
  it.each<[number, [number, number][]]>([
    [0, [[0, 0], [0, 6], [0, 12]]], [90, [[0, 0], [0, 6], [6, 6]]], [90, [[0, 0], [0, 6], [-6, 6]]],
    [180, [[0, 0], [0, 6], [0, 0]]], [90, [[0, 0], [-6, -6], [-12, 0]]], // across south, where degrees jump
  ])('is about %i degrees', (degrees, places) => {
    expect(Math.abs(turn(...places) - degrees)).toBeLessThan(1)
  })
  it('of a winding leg is not measured on its last bend', () => {
    const [before] = course([0, 0], [0, 6])
    // 50 m to the side, then on to the north
    const after = course([0, 6], [0.027, 6], [0.027, 12]).flatMap((leg) => leg.points)
    expect(turnBetween(before.points, after)).toBeLessThan(10)
  })
})
