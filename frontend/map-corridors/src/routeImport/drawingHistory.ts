// The steps of the drawing for as long as the page is open: closing the drawing, looking at
// the photos and coming back must not take "Zpět" away (2027-01-01).

import type { GeoJSON } from 'geojson'
import { retrySearches, type CourseDrawing } from '@airq/shared-route-network'
import type { CourseVariants } from '@airq/shared-project-file/variants'
import { createDrawingStore, type DrawingStore, type VariantsStep } from '../drawing/drawingStore'
import { variantOnScreen } from '../variants/onScreen'
import { withOpen } from '../variants/variantEdits'
import { isSameDrawing } from './currentCourse'

/** A history with the courses it has gone through. Each is known by its object: a course from a file is a new one. */
export interface KeptHistory {
  readonly store: DrawingStore
  /** The folder of the competition; another one has nothing to do with these steps. */
  readonly competition: unknown
  readonly courses: ReadonlySet<GeoJSON | null>
}

/** What the drawing is being opened with. */
interface Opening {
  readonly drawing: CourseDrawing
  readonly course: GeoJSON | null
  readonly competition: unknown
}

/** `kept` once the drawing has become this course, so that the steps go on over it. */
export const overCourse = (kept: KeptHistory, course: GeoJSON | null): KeptHistory => ({ ...kept, courses: new Set([...kept.courses, course]) })

/**
 * The history to go on with: the kept one in the same competition over a course it knows,
 * otherwise a new one. A drawing that was changed meanwhile, such as one thrown away on the
 * photo map, comes as one more step, so that can be taken back as well.
 *
 * `variants` are those of now, null while they are not loaded. `onVariants` stores others, when
 * what is opened belongs to another variant than the one open so far.
 */
export function historyFor(
  kept: KeptHistory | null, { drawing, course, competition }: Opening,
  variants: CourseVariants | null, onVariants: (variants: CourseVariants) => void,
): KeptHistory {
  const opened = retrySearches(drawing)
  if (!kept || kept.competition !== competition || !kept.courses.has(course)) {
    return { store: createDrawingStore(opened), competition, courses: new Set([course]) }
  }
  const { store } = kept
  store.hold(false)
  // Every drawing of the history now belongs to the course that is there; an older one would be
  // stored as the draft of a course that is gone, and never be found again.
  store.settle((one) => retrySearches(one.course === drawing.course ? one : { ...one, course: drawing.course }))
  if (!isSameDrawing(store.get().present, opened)) {
    const on = variants && variantOnScreen(variants, opened)
    const after = variants && on && withOpen(variants, on.variant.id)
    const step: VariantsStep | undefined = variants && after && after !== variants ? { before: variants, after } : undefined
    store.edit(() => opened, { what: 'elsewhere' }, step && { variants: step })
    if (step) onVariants(step.after)
  }
  return kept
}
