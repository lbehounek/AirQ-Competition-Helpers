// A variant saved while a way was being searched (2027-01-02).
import { describe, expect, it } from 'vitest'
import { movePoint, type CourseDrawing, type DrawnLeg } from '@airq/shared-route-network'
import { readVariants, storedVariants, type CourseVariants } from '@airq/shared-project-file/variants'
import { through } from '../../drawing/__tests__/support/screen'
import { A, B, C, D } from '../../drawing/__tests__/support/smallNetwork'
import { withFoundWays } from '../foundWays'
import { isSameVariant } from '../onScreen'

const FOUND: CourseDrawing = { ...through([A, B, C]), dataVersion: 'v2' }
const withLeg = (drawing: CourseDrawing, leg: Partial<DrawnLeg>): CourseDrawing => ({ ...drawing, legs: [{ ...drawing.legs[0], ...leg } as DrawnLeg, ...drawing.legs.slice(1)] })
const WAITING = withLeg(through([A, B, C]), { along: 'road', state: 'searching', scenic: true, chosen: true, line: [A, B] })
const DONE = withLeg(FOUND, { along: 'road', state: 'done', scenic: true, chosen: true, line: [A, D, B] })
const all = (...drawings: CourseDrawing[]): CourseVariants => ({ open: 'v0', variants: drawings.map((drawing, i) => ({ id: `v${i}`, name: `V${i}`, savedAt: '2027-01-02T10:00:00.000Z', drawing })) })
const legs = (variants: CourseVariants) => variants.variants.map(({ drawing }) => drawing.legs[0])

describe('the ways found after saving', () => {
  it('get into every variant that waits for them, and the time of the save stays', () => {
    const before = all(WAITING, DONE, WAITING), after = withFoundWays(before, DONE)
    expect(legs(after)).toEqual([DONE.legs[0], DONE.legs[0], DONE.legs[0]])
    expect(after.variants[1]).toBe(before.variants[1])
    expect(after.variants[0]).toMatchObject({ savedAt: '2027-01-02T10:00:00.000Z', drawing: { dataVersion: 'v2' } })
    expect(isSameVariant(after.variants[0].drawing, DONE)).toBe(true)
    // What is stored can be read again.
    const notes = { tolerant: false, leftBehind: new Set<string>(), lost: [], dropped: [], renamed: new Map() }
    expect(readVariants(JSON.parse(JSON.stringify(storedVariants(after))), 'v', notes).lost.names).toEqual([])
  })
  it('keep the corridor as it was saved, also when it was switched since', () => {
    const [leg] = legs(withFoundWays(all(WAITING), withLeg(DONE, { scenic: false, chosen: true })))
    expect(leg).toMatchObject({ state: 'done', scenic: true, line: [A, D, B] })
  })
  it('say that nothing leads there, or that the data are missing', () => {
    expect(legs(withFoundWays(all(WAITING), withLeg(WAITING, { state: 'lost', scenic: false })))[0]).toMatchObject({ state: 'lost', scenic: false })
    const noData = withLeg(WAITING, { state: 'noData' }), searched = withFoundWays(all(WAITING), noData)
    // That is no answer yet: opened again it is searched anyway.
    expect(legs(searched)[0].state).toBe('searching')
    expect(legs(withFoundWays(all(noData), DONE))[0].state).toBe('done')
  })
  it.each([
    ['the same drawing that still waits', WAITING],
    ['a way along something else', withLeg(DONE, { along: 'rail' })],
    ['a point that is elsewhere now', movePoint(DONE, 'p0', C)],
    ['another course', through([D, C])],
  ])('change nothing for %s', (_what, drawing) => {
    const before = all(WAITING)
    expect(withFoundWays(before, drawing)).toBe(before)
  })
})
