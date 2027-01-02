import { describe, expect, it } from 'vitest'
import { DISCIPLINE_CONFIGS } from '@airq/shared-route-core'
import { insertPoint, movePoint, removePoint, type Airspace, type CourseDrawing, type LngLat } from '@airq/shared-route-network'
import { through } from '../../__tests__/support/screen'
import { A, airspaceOf, B, C, D } from '../../__tests__/support/smallNetwork'
import { differingLegs, factsOf, onlyIn, otherPoints, shortName } from '../facts'
import type { CompetitionKind } from '../../../contexts/competitionKind'
import { photosOutside } from '../outsidePhotos'

const ROUTE = through([A, B, C, D])
const RALLY: CompetitionKind = { discipline: 'rally', ulClass: 'B' }
const AREAS = airspaceOf('2027-01-01').areas as readonly Airspace[]

describe('the numbers of a drawing', () => {
  it('counts the length, the legs and the areas, each area once', () => {
    const facts = factsOf(ROUTE, AREAS, RALLY)
    expect(facts).toMatchObject({ legs: 3, isWhole: true, hasRules: false, breaches: null })
    expect(facts.lengthM).toBeGreaterThan(20_000)
    expect(facts.areas!.map(({ name }) => name)).toEqual(['LKR99 TEST', 'DROP TEST'])
    // There and back through the same one.
    expect(factsOf(through([A, B, A]), AREAS, RALLY).areas).toHaveLength(2)
    expect(factsOf(ROUTE, null, RALLY).areas).toBeNull()
  })
  it('checks the rules the drawing has, but not before every leg has a way', () => {
    const ruled = { ...ROUTE, rules: { kind: 'fai', discipline: 'rally' } } as CourseDrawing
    expect(factsOf(ruled, null, RALLY)).toMatchObject({ hasRules: true })
    expect(factsOf(ruled, null, RALLY).breaches).not.toBeNull()
    const searching = { ...ruled, legs: ruled.legs.map((leg, i) => (i ? leg : { ...leg, along: 'water', state: 'searching' })) } as CourseDrawing
    expect(factsOf(searching, null, RALLY)).toMatchObject({ isWhole: false, hasRules: true, breaches: null })
  })
  // 2027-01-02: the rules of LAA have no limits of the FAI kind, so a check by `limitsOf` alone found nothing.
  it('checks the rules of LAA for the class, and two legs beside each other for both', () => {
    const LAA = { kind: 'laa' } as const, ul = (ulClass: 'A' | 'B') => ({ discipline: 'ul', ulClass }) as const
    /** 1.1 km to the north, which is short, and 11 km on. */
    const short = { ...through([[15, 50], [15, 50.01], [15.05, 50.11]]), rules: LAA } as CourseDrawing
    expect(factsOf(short, null, ul('B')).breaches).toMatchObject([{ rule: 'legMin', at: 0, limitM: 5000 }])
    expect(factsOf(short, null, ul('A'))).toMatchObject({ hasRules: true, breaches: [] })
    /** The last leg goes back over the first one. */
    const twice = { ...through([[15, 50], [15, 50.1], [15.1, 50.1], [14.95, 50.05]]), rules: LAA } as CourseDrawing
    for (const ulClass of ['A', 'B'] as const) expect(factsOf(twice, null, ul(ulClass)).breaches).toMatchObject([{ rule: 'flownTwice', legs: [0, 2] }])
  })
  it('names the areas only one of two goes through', () => {
    expect(onlyIn(AREAS, [])).toEqual(['LKR99 TEST', 'DROP TEST'])
    expect(onlyIn(AREAS, [AREAS[0]])).toEqual(['DROP TEST'])
    expect(onlyIn([{ ...AREAS[0], to: 'FL 95' }], [AREAS[0]])).toEqual(['LKR99 TEST'])
  })
})

describe('what differs', () => {
  it('is nothing in a copy, also one with other ids', () => {
    const copy = { ...structuredClone(ROUTE), points: ROUTE.points.map((point, i) => ({ ...point, id: `n${i}` })) }
    expect([differingLegs(ROUTE, copy), otherPoints(ROUTE, copy)]).toEqual([[], []])
  })
  it('joins neighbours, with the names each drawing has', () => {
    const moved = movePoint(ROUTE, 'p1', [15.2, 50])
    expect(differingLegs(moved, ROUTE)).toEqual([{ from: 'SP', to: 'TP 2' }])
    expect(differingLegs(movePoint(ROUTE, 'p3', [15.2, 50.2]), ROUTE)).toEqual([{ from: 'TP 2', to: 'FP' }])
    // One point more: the legs around it are others, and behind it the names have moved.
    const longer = insertPoint(ROUTE, 1, { id: 'x', at: [15, 50.1] })
    expect(differingLegs(longer, ROUTE)).toEqual([{ from: 'SP', to: 'TP 2' }])
    expect(differingLegs(ROUTE, longer)).toEqual([{ from: 'SP', to: 'TP 1' }])
  })
  it('keeps two places apart', () => {
    const other = movePoint(movePoint(ROUTE, 'p0', [15, 50]), 'p3', [15, 50.2])
    expect(differingLegs(other, ROUTE)).toEqual([{ from: 'SP', to: 'TP 1' }, { from: 'TP 2', to: 'FP' }])
  })
  it('counts a corridor, too', () => {
    const scenic = { ...ROUTE, legs: ROUTE.legs.map((leg, i) => (i === 1 ? { ...leg, scenic: true } : leg)) } as CourseDrawing
    expect(differingLegs(ROUTE, scenic)).toEqual([{ from: 'TP 1', to: 'TP 2' }])
  })
  it('shows the points that are elsewhere by their names in the other one', () => {
    expect(otherPoints(removePoint(ROUTE, 'p1'), ROUTE)).toEqual([{ name: 'TP 1', at: B, isAbove: true }])
    expect(otherPoints(ROUTE, movePoint(ROUTE, 'p2', [15, 50.2]))).toEqual([{ name: 'TP 2', at: [15, 50.2], isAbove: true }])
    // The name goes away from the nearest point, whose own name would cover it.
    expect(otherPoints(ROUTE, movePoint(ROUTE, 'p0', [15, 50]))).toEqual([{ name: 'SP', at: [15, 50], isAbove: false }])
  })
})

describe('a name on the map', () => {
  it.each([
    ['A', 'A'], ['Varianta A', 'Varianta A'], ['A – po silnici', 'A'], ['B: delší', 'B'], ['Sever-jih', 'Sever-jih'],
    ['Dlouhá trať kolem Vltavy', 'Dlouhá trať…'], ['👩‍✈️ trať', '👩‍✈️ trať'],
  ])('%s is %s', (name, short) => expect(shortName(name)).toBe(short))
})

describe('the photos outside', () => {
  const at = (id: string, [lng, lat]: LngLat) => ({ id, lng, lat, label: '', isMeasured: true })
  // Long legs: the first miles after SP hold no photos.
  const LONG = through([[14, 50], [14.5, 50], [14.5, 50.3]])
  const PHOTOS = [at('1', [14.3, 50]), at('2', [14.5, 50.2]), at('3', [16, 49.5])]
  const outside = (drawing: CourseDrawing) => photosOutside(drawing, PHOTOS, DISCIPLINE_CONFIGS.rally)

  it('are counted for each course by itself', () => {
    expect(outside(LONG)).toBe(1)
    expect(outside(movePoint(LONG, 'p1', [14.2, 50.3]))).toBe(3)
  })
  it('a leg without a way counts as the straight line on the map', () => {
    const lost = { ...LONG, legs: LONG.legs.map((leg, i) => (i ? leg : { along: 'water', state: 'lost', reason: 'no-way', line: leg.line })) } as unknown as CourseDrawing
    expect(outside(lost)).toBe(1)
  })
  it('have no number in a drawing that is no course yet', () => {
    expect(outside(through([A]))).toBeNull()
    expect(outside(through([]))).toBeNull()
  })
})
