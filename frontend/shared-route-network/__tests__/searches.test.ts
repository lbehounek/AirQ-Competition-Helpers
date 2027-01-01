import { describe, expect, it } from 'vitest'
import {
  answerSearch, applyProblems, breaches, creditOf, FAI_RULES, insertPoint, isSameCourse, limitsOf, measureLeg, movePoint, openSearches,
  OSM_CREDIT, retrySearches, setScenic, settled, type CourseDrawing, type LegOption, type LngLat,
} from '../src/index.ts'
import { along, bent, drawn, named } from './support/drawings.ts'

/** Leg 1 is followed along a river without the corridor switched off, and its end has just moved. */
const TO: LngLat = [14.8811, 49.9023]
const waiting = movePoint(setScenic(along(drawn(4), 1, 'water'), 1, false), 'c', TO)
const [search] = openSearches(waiting)
const way = (drawing: CourseDrawing, leg = 1): LegOption => ({ ...measureLeg(bent(drawing, leg)), points: bent(drawing, leg), along: 'water', gapM: 0 })
const found = { way: way(waiting), dataVersion: '2026-12' }

describe('a search', () => {
  it('asks for the legs that wait, by their points', () => {
    expect(openSearches(waiting)).toEqual([{ along: 'water', from: { id: 'b', at: waiting.points[1].at }, to: { id: 'c', at: TO } }])
    expect(openSearches(drawn(4))).toEqual([])
  })
  it('that found a way settles the leg and keeps the corridor the user wanted', () => {
    const now = answerSearch(waiting, search, found)
    expect(now.legs[1]).toEqual({ along: 'water', state: 'done', scenic: false, chosen: true, line: bent(waiting, 1) })
    expect(now.dataVersion).toBe('2026-12')
    expect(openSearches(now)).toEqual([])
  })
  it('that found nothing leaves a lost leg, with a corridor again', () => {
    const scenic = setScenic(waiting, 1, true)
    const now = answerSearch(scenic, search, { way: null, dataVersion: '2026-12' })
    expect(now.legs[1]).toEqual({ along: 'water', state: 'lost', scenic: false, chosen: true, line: waiting.legs[1].line })
  })
  it('without data can be asked again, and only when somebody wants it', () => {
    const now = answerSearch(waiting, search, 'noData')
    expect(now.legs[1].state).toBe('noData')
    expect(answerSearch(now, search, 'noData')).toBe(now)
    expect(openSearches(now)).toEqual([])
    expect(openSearches(retrySearches(now))).toEqual([search])
    expect(retrySearches(waiting)).toBe(waiting)
    // An answer that comes after all is as good as one to the next question.
    expect(answerSearch(now, search, found).legs[1].state).toBe('done')
  })
  it.each<[string, (drawing: CourseDrawing) => CourseDrawing]>([
    ['the point moved again', (drawing) => movePoint(drawing, 'c', [14.9, 49.9])],
    ['another point came in between', (drawing) => insertPoint(drawing, 2, { id: 'new', at: [15.3, 49.9] })],
    ['the user chose something else', (drawing) => along(drawing, 1, 'road')],
    ['it was answered already', (drawing) => answerSearch(drawing, search, found)],
  ])('is ignored when %s', (_name, edit) => {
    const now = edit(waiting)
    expect(answerSearch(now, search, { way: null, dataVersion: 'late' })).toBe(now)
    expect(answerSearch(now, search, 'noData')).toBe(now)
  })
  it('is ignored when the same two points wait for something else now', () => {
    const now = movePoint(movePoint(along(waiting, 1, 'road'), 'c', [14.9, 49.9]), 'c', TO)
    expect(openSearches(now)).toEqual([{ ...search, along: 'road' }])
    expect(answerSearch(now, search, found)).toBe(now)
  })
  it('still counts when a leg before it was cut and its number changed', () => {
    const now = insertPoint(waiting, 1, { id: 'new', at: [15.05, 50.1] })
    expect(answerSearch(now, search, found).legs[2].state).toBe('done')
  })
})

describe('a drawing that can be applied', () => {
  it('has three points and no open leg', () => {
    expect([drawn(0), drawn(2)].map((drawing) => applyProblems(drawing))).toEqual([[{ kind: 'tooFewPoints', missing: 3 }], [{ kind: 'tooFewPoints', missing: 1 }]])
    expect(applyProblems(waiting)).toEqual([{ kind: 'openLeg', leg: 1, from: 'TP 1', to: 'TP 2', state: 'searching' }])
    expect([drawn(2), waiting].map(settled)).toEqual([null, null])
    expect(applyProblems(drawn(3))).toEqual([])
    expect(settled(drawn(3))).toEqual(drawn(3))
  })
})

describe('the same course', () => {
  const file = named('SP', 'TP 1', 'TP 3', 'FP')
  it('does not depend on the rules, nor on who calls a straight leg what', () => {
    expect(isSameCourse(file, { ...file, rules: { kind: 'fai', discipline: 'rally' }, dataVersion: 'x' })).toBe(true)
    expect(isSameCourse(file, { ...file, legs: file.legs.map(({ line }) => ({ along: 'straight', state: 'done', scenic: false, line })) })).toBe(true)
  })
  it.each<[string, CourseDrawing]>([
    ['a corridor', setScenic(file, 1, true)], ['a line', along(file, 0, 'own')], ['a place', movePoint(file, 'f3', TO)],
    ['a name', { ...file, points: file.points.map((point, i) => (i === 2 ? { ...point, name: 'TP 2' } : point)) }],
    ['a credit', { ...file, legs: file.legs.map((leg) => (leg.along === 'own' && leg.state === 'done' ? { ...leg, source: OSM_CREDIT } : leg)) }],
  ])('differs by %s', (_name, other) => { expect(isSameCourse(file, other)).toBe(false) })
})

it('every leg along the map has a credit, others only their own', () => {
  const drawing = along(along(drawn(5), 0, 'lane'), 1, 'mix')
  expect(drawing.legs.map(creditOf)).toEqual([OSM_CREDIT, OSM_CREDIT, null, null])
  expect(creditOf({ along: 'own', state: 'done', scenic: false, line: drawing.legs[0].line, source: 'Archive' })).toBe('Archive')
})

it('the limits of a drawing are off, published or own', () => {
  const own = { ...FAI_RULES.rally, legMinNm: 9 }
  expect([limitsOf(null), limitsOf({ kind: 'fai', discipline: 'precision' }), limitsOf({ kind: 'own', limits: own })]).toEqual([null, FAI_RULES.precision, own])
  const legs = drawn(4).legs.map(({ line }) => measureLeg(line))
  expect(breaches(legs, own).map((breach) => [breach.rule, 'at' in breach ? breach.at : null])).toEqual([['legMinNm', 0], ['legMinNm', 1], ['legMinNm', 2], ['legsMin', null]])
})
