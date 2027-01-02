import type { GeoJSON } from 'geojson'
import { describe, expect, it, vi } from 'vitest'
import { movePoint, EMPTY_DRAWING, type CourseDrawing } from '@airq/shared-route-network'
import type { CourseVariants } from '@airq/shared-project-file/variants'
import { through } from '../../drawing/__tests__/support/screen'
import { A, B, C, D } from '../../drawing/__tests__/support/smallNetwork'
import { historyFor, overCourse, type KeptHistory } from '../drawingHistory'

const course = (): GeoJSON => ({ type: 'FeatureCollection', features: [] })
const identity = (name: string) => ({ name }) as unknown as CourseDrawing['course']
const ROUTE = through([A, B, C]), MOVED = movePoint(ROUTE, 'p1', D)
const open = (kept: KeptHistory | null, drawing: CourseDrawing, over: GeoJSON | null, competition = 'comp-1', variants: CourseVariants | null = null, onVariants = vi.fn()) =>
  historyFor(kept, { drawing, course: over, competition }, variants, onVariants)
/** A drawing with one step, closed over `over`. */
function begun(over: GeoJSON | null) {
  const kept = open(null, ROUTE, over)
  kept.store.edit((drawing) => movePoint(drawing, 'p1', D), { what: 'move', params: { name: 'TP 1' } })
  return kept
}

describe('the history of the page', () => {
  it('goes on when the drawing is opened again', () => {
    const over = course(), kept = begun(over), again = open(kept, MOVED, over)
    expect(again.store).toBe(kept.store)
    expect(again.store.undo()?.name.what).toBe('move')
    expect(again.store.get().present).toEqual(ROUTE)
  })

  it('goes on over the course the drawing has become, and every step belongs to that one', () => {
    const before = course(), used = course(), kept = overCourse(begun(before), used)
    const again = open(kept, { ...MOVED, course: identity('used') }, used)
    expect(again.store).toBe(kept.store)
    // Opening it was no step.
    expect(again.store.get().past).toHaveLength(1)
    again.store.undo()
    expect(again.store.get().present).toEqual({ ...ROUTE, course: identity('used') })
  })

  it('takes steps again after the drawing was held for using', () => {
    const over = course(), kept = begun(over)
    kept.store.hold(true)
    expect(open(kept, MOVED, over).store.undo()).not.toBeNull()
  })

  it('begins anew over a course from a file, and in another competition', () => {
    const over = course(), kept = begun(over)
    for (const other of [open(kept, ROUTE, course()), open(kept, ROUTE, over, 'comp-2')]) {
      expect(other.store).not.toBe(kept.store)
      expect(other.store.get()).toEqual({ past: [], present: ROUTE, future: [] })
    }
    // Two competitions without a course have the same null for it.
    expect(open(begun(null), EMPTY_DRAWING, null, 'comp-2').store.get().past).toEqual([])
  })

  // "Zahodit rozkreslenou trať" on the photo map: the draft is gone there, and here it can be taken back.
  it('has a drawing that was changed meanwhile as one more step', () => {
    const over = course(), kept = begun(over), { store } = open(kept, ROUTE, over)
    expect(store.get().past.map(({ name }) => name.what)).toEqual(['move', 'elsewhere'])
    store.undo()
    expect(store.get().present).toEqual(MOVED)
  })

  it('stores the other variant with that step, and only then', () => {
    const over = course(), onVariants = vi.fn(), variant = (id: string, drawing: CourseDrawing) => ({ id, name: id, savedAt: null, drawing })
    const variants: CourseVariants = { open: 'b', variants: [variant('a', ROUTE), variant('b', MOVED)] }
    const { store } = open(begun(over), ROUTE, over, 'comp-1', variants, onVariants)
    expect(onVariants).toHaveBeenCalledExactlyOnceWith({ ...variants, open: 'a' })
    expect(store.undo()?.variants).toEqual({ before: variants, after: { ...variants, open: 'a' } })

    onVariants.mockClear()
    open(begun(over), ROUTE, over, 'comp-1', { ...variants, open: 'a' }, onVariants)
    expect(onVariants).not.toHaveBeenCalled()
  })
})
