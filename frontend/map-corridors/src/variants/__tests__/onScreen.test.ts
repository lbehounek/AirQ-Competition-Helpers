import { describe, expect, it } from 'vitest'
import { movePoint, retrySearches, type CourseDrawing } from '@airq/shared-route-network'
import type { CourseVariant, CourseVariants } from '@airq/shared-project-file/variants'
import { through } from '../../drawing/__tests__/support/screen'
import { A, B, C, D } from '../../drawing/__tests__/support/smallNetwork'
import { isSameVariant, variantOnScreen } from '../onScreen'

const ROUTE = through([A, B, C], { 1: { along: 'road', scenic: true } })
const variant = (id: string, drawing: CourseDrawing): CourseVariant => ({ id, name: id, savedAt: null, drawing })
/** The same course with other ids, as one that was read from a file again. */
const redrawn = (drawing: CourseDrawing): CourseDrawing => ({ ...drawing, points: drawing.points.map((point, i) => ({ ...point, id: `n${i}` })) })
const leg = (change: Partial<CourseDrawing['legs'][number]>): CourseDrawing => ({ ...ROUTE, legs: [ROUTE.legs[0], { ...ROUTE.legs[1], ...change } as CourseDrawing['legs'][number]] })

describe('the same work of the user', () => {
  it.each([
    ['a copy', structuredClone(ROUTE), true],
    // A course read from a file again is another one: nothing else tells whether an edit of it belongs to the variant.
    ['other ids of the points', redrawn(ROUTE), false],
    ['newer map data', { ...ROUTE, dataVersion: 'x' }, true],
    ['another course under it', { ...ROUTE, course: { points: [] } as unknown as CourseDrawing['course'] }, true],
    ['a moved point', movePoint(ROUTE, 'p1', D), false],
    ['a leg without its corridor', leg({ scenic: false }), false],
    ['a leg along something else', leg({ along: 'water', line: [B, D, C] }), false],
    ['other rules', { ...ROUTE, rules: { kind: 'fai', discipline: 'rally' } } as CourseDrawing, false],
    ['one point less', through([A, B]), false],
  ])('%s', (_what, other, isSame) => {
    expect([isSameVariant(ROUTE, other), isSameVariant(other, ROUTE)]).toEqual([isSame, isSame])
  })

  // What a search finds is no work of the user: a variant saved a moment too early must not say "upraveno" forever.
  it.each([
    ['still searching', leg({ state: 'searching' }), true],
    ['searching without the corridor', leg({ state: 'searching', scenic: false }), false],
    ['searching along something else', leg({ state: 'searching', along: 'rail' }), false],
    ['without a way', leg({ state: 'lost', reason: 'no-way' } as never), true],
  ])('a leg that is %s', (_what, other, isSame) => {
    expect([isSameVariant(ROUTE, other), isSameVariant(other, ROUTE), isSameVariant(ROUTE, retrySearches(other))]).toEqual([isSame, isSame, isSame])
  })
})

describe('the variant on screen', () => {
  const OTHER = movePoint(ROUTE, 'p2', D)
  const all = (open: string | null): CourseVariants => ({ open, variants: [variant('a', ROUTE), variant('b', OTHER)] })
  const shown = (variants: CourseVariants, drawing: CourseDrawing) => {
    const on = variantOnScreen(variants, drawing)
    return on && [on.variant.id, on.isEdited]
  }

  it('is the open one, edited or not', () => {
    expect(shown(all('a'), ROUTE)).toEqual(['a', false])
    expect(shown(all('a'), movePoint(ROUTE, 'p1', D))).toEqual(['a', true])
  })
  it('is another one when the drawing is exactly that one', () => {
    expect(shown(all('b'), ROUTE)).toEqual(['a', false])
    expect(shown(all(null), OTHER)).toEqual(['b', false])
  })
  it('of two the same is the open one', () => {
    expect(shown({ open: 'b', variants: [variant('a', ROUTE), variant('b', ROUTE)] }, ROUTE)).toEqual(['b', false])
  })
  it('is none for a course that has nothing to do with the open one: saving would write it over', () => {
    expect(shown(all('a'), redrawn(movePoint(ROUTE, 'p1', D)))).toBeNull()
    expect(shown(all(null), movePoint(ROUTE, 'p1', D))).toBeNull()
  })
})
