import { describe, expect, it } from 'vitest'
import { movePoint, retrySearches, type CourseDrawing } from '@airq/shared-route-network'
import type { CourseVariant, CourseVariants } from '@airq/shared-project-file/variants'
import { through } from '../../drawing/__tests__/support/screen'
import { A, B, C, D } from '../../drawing/__tests__/support/smallNetwork'
import { isSameVariant, keepingVariant, variantOnScreen } from '../onScreen'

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

  const of = (id: string, drawing: CourseDrawing): CourseDrawing => ({ ...drawing, variant: id })

  it('is the one the drawing says, edited or not, whatever was opened last', () => {
    for (const open of ['a', 'b', null]) {
      expect(shown(all(open), of('a', ROUTE))).toEqual(['a', false])
      expect(shown(all(open), of('a', movePoint(ROUTE, 'p1', D)))).toEqual(['a', true])
      // Also when it was edited into what another one is: the user edits A, and "Uložit" must not turn to B under his hands.
      expect(shown(all(open), of('a', OTHER))).toEqual(['a', true])
    }
  })
  it('is found by its content when the drawing says none, or one that is gone', () => {
    expect(shown(all('b'), ROUTE)).toEqual(['a', false])
    expect(shown(all(null), OTHER)).toEqual(['b', false])
    expect(shown(all('a'), of('deleted', OTHER))).toEqual(['b', false])
  })
  it('of two the same is the one opened last', () => {
    expect(shown({ open: 'b', variants: [variant('a', ROUTE), variant('b', ROUTE)] }, ROUTE)).toEqual(['b', false])
  })
  // Drafts of older versions, and of the preview before 2027-01-02. The open one shares its points, and that proved nothing.
  it('is none for an edited drawing that does not say which: "Uložit" then asks for a name', () => {
    expect(shown(all('a'), movePoint(ROUTE, 'p1', D))).toBeNull()
    expect(shown(all('a'), of('deleted', movePoint(ROUTE, 'p1', D)))).toBeNull()
    expect(shown(all('a'), redrawn(movePoint(ROUTE, 'p1', D)))).toBeNull()
  })
  it('is said by the drawing from the first edit on', () => {
    const edit = (drawing: CourseDrawing, change = (now: CourseDrawing) => movePoint(now, 'p1', D)) => keepingVariant(all('b'), change)(drawing).variant
    expect(edit(ROUTE)).toBe('a')
    expect(edit(of('a', OTHER))).toBe('a')
    expect(edit(movePoint(ROUTE, 'p2', A))).toBeUndefined()
    // Opening B says B, and doing nothing changes nothing.
    expect(edit(ROUTE, () => of('b', OTHER))).toBe('b')
    expect(keepingVariant(all('a'), (now) => now)(ROUTE)).toBe(ROUTE)
    expect(keepingVariant(null, (now) => movePoint(now, 'p1', D))(ROUTE).variant).toBeUndefined()
  })
})
