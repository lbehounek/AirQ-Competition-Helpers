import { describe, expect, it } from 'vitest'
import { EMPTY_DRAWING, type CourseDrawing } from '@airq/shared-route-network'
import { createDrawingStore } from '../../drawing/drawingStore'
import { createSheetSteps } from '../sheetSteps'
import { readSheet } from '../stored'
import { SLANY_SHEET } from './support/slany'

/** A drawing that differs from the one before it, which is all the store asks of a step. */
const another = (now: CourseDrawing): CourseDrawing => ({ ...now, dataVersion: `${now.dataVersion ?? ''}x` })
const MOVED = { ...SLANY_SHEET, lng: 14.2 }

function both() {
  const drawing = createDrawingStore(EMPTY_DRAWING), steps = createSheetSteps(null, drawing)
  /** A step in the drawing, told to the sheet as the screen does. */
  const draw = () => { if (drawing.edit(another)) steps.drawingStepped() }
  return { drawing, steps, draw, versionOf: () => drawing.get().present.dataVersion, sheet: () => steps.get().present }
}

describe('the steps of the sheet and of the drawing in one line', () => {
  it('takes back whatever was done last, and makes it again in the same order', () => {
    const { steps, draw, versionOf, sheet } = both()
    draw()                      // x
    steps.change(SLANY_SHEET)   // the sheet is laid
    draw()                      // xx
    steps.change(MOVED)         // and moved

    expect(steps.undo()).toBe(true)
    expect([sheet(), versionOf()]).toEqual([SLANY_SHEET, 'xx'])
    expect(steps.undo()).toBe(true)
    expect([sheet(), versionOf()]).toEqual([SLANY_SHEET, 'x'])
    expect(steps.undo()).toBe(true)
    expect([sheet(), versionOf()]).toEqual([null, 'x'])
    expect(steps.undo()).toBe(true)
    expect([sheet(), versionOf()]).toEqual([null, null])
    expect(steps.canUndo()).toBe(false)
    expect(steps.undo()).toBe(false)

    for (let i = 0; i < 4; i += 1) expect(steps.redo()).toBe(true)
    expect([sheet(), versionOf()]).toEqual([MOVED, 'xx'])
    expect(steps.canRedo()).toBe(false)
    expect(steps.redo()).toBe(false)
  })

  it('forgets what was taken back as soon as either makes a new step', () => {
    const { steps, drawing, draw, sheet } = both()
    draw()
    steps.change(SLANY_SHEET)
    steps.undo()
    steps.undo()
    steps.change(MOVED)
    // Neither the sheet of before nor the step of the drawing comes back.
    expect(steps.canRedo()).toBe(false)
    expect(steps.redo()).toBe(false)
    expect(sheet()).toEqual(MOVED)
    expect(drawing.get().present).toBe(EMPTY_DRAWING)

    steps.undo()
    draw()
    expect(steps.get().future).toEqual([])
    expect(steps.redo()).toBe(false)
  })

  it('makes no step of a change that changes nothing', () => {
    const { steps } = both()
    expect(steps.change(null)).toBe(false)
    steps.change(SLANY_SHEET)
    expect(steps.change({ ...SLANY_SHEET })).toBe(false)
    expect(steps.get().past).toHaveLength(1)
  })

  it('does nothing while the drawing is held, and loses no step by it', () => {
    const { steps, drawing, draw, sheet, versionOf } = both()
    steps.change(SLANY_SHEET)
    draw()
    drawing.hold(true)
    expect(steps.undo()).toBe(false)
    expect([sheet(), versionOf()]).toEqual([SLANY_SHEET, 'x'])
    drawing.hold(false)
    expect(steps.undo()).toBe(true)
    expect(versionOf()).toBeNull()
    drawing.hold(true)
    expect(steps.redo()).toBe(false)
    drawing.hold(false)
    expect(steps.redo()).toBe(true)
    expect(versionOf()).toBe('x')
  })

  it('skips the steps the drawing no longer has: it keeps its last hundred', () => {
    const { steps, draw, sheet } = both()
    steps.change(SLANY_SHEET)
    for (let i = 0; i < 103; i += 1) draw()
    for (let i = 0; i < 100; i += 1) expect(steps.undo()).toBe(true)
    // The three oldest steps of the drawing are gone; the sheet is next.
    expect(steps.canUndo()).toBe(true)
    expect(steps.undo()).toBe(true)
    expect(sheet()).toBeNull()
    expect(steps.undo()).toBe(false)
  })
})

describe('a stored sheet', () => {
  it('is read as it was stored', () => expect(readSheet(JSON.parse(JSON.stringify(SLANY_SHEET)))).toEqual(SLANY_SHEET))

  it.each([
    ['nothing', undefined], ['null', null], ['a text', 'a4'], ['a list', [14, 50]],
    ['no place', { ...SLANY_SHEET, lng: undefined }], ['a place that is no number', { ...SLANY_SHEET, lat: '50' }],
    ['a place off the Earth', { ...SLANY_SHEET, lng: 190 }], ['the pole', { ...SLANY_SHEET, lat: 89 }], ['not a number at all', { ...SLANY_SHEET, lat: Number.NaN }],
    ['a paper of a later version', { ...SLANY_SHEET, paper: 'letter' }], ['an unknown turn', { ...SLANY_SHEET, orientation: 'diagonal' }],
    ['no scale', { ...SLANY_SHEET, scale: 0 }], ['a broken scale', { ...SLANY_SHEET, scale: 200000.5 }], ['a scale of a globe', { ...SLANY_SHEET, scale: 50_000_000 }],
  ])('is none for %s', (_, value) => expect(readSheet(value)).toBeNull())

  it('keeps a scale that is not on offer here, and only what it knows', () => {
    expect(readSheet({ ...SLANY_SHEET, scale: 500_000, rotation: 12 })).toEqual({ ...SLANY_SHEET, scale: 500_000 })
  })

  it('puts a nonsense band right and keeps the sheet', () => {
    expect(readSheet({ ...SLANY_SHEET, marginNm: -3 })?.marginNm).toBe(0)
    expect(readSheet({ ...SLANY_SHEET, marginNm: 99 })?.marginNm).toBe(10)
    expect(readSheet({ ...SLANY_SHEET, marginNm: 'wide' })?.marginNm).toBe(0)
  })
})
