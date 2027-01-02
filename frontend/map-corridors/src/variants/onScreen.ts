// Which variant the drawing on screen belongs to, and whether it still is what was saved.
// Nothing of this is stored: both are comparisons, so the list, the button and the file can
// never say different things.

import type { CourseDrawing, DrawnLeg } from '@airq/shared-route-network'
import type { CourseVariant, CourseVariants } from '@airq/shared-project-file/variants'
import { isSameDrawing } from '../routeImport/currentCourse'

/** What a leg that is still without a way says about the work of the user: what it is to go along, and his decisions. */
const wishOf = ({ along, state, scenic, chosen }: DrawnLeg): string => JSON.stringify(state === 'lost' ? [along] : [along, scenic, chosen === true])

/**
 * Whether two drawings are the same work of the user. As `isSameDrawing`, but the answer of a
 * search is no work: a leg saved while its way was being searched is the same leg with the way
 * found, or without one. The course a drawing belongs to and the age of the map data do not count.
 */
export function isSameVariant(a: CourseDrawing, b: CourseDrawing): boolean {
  if (a === b) return true
  if (a.legs.length !== b.legs.length) return false
  const isSameWish = a.legs.map((leg, i) => {
    const other = b.legs[i]
    if (leg.state === 'done' && other.state === 'done') return false
    // A lost leg has forgotten the corridor and whose choice it was.
    return leg.state === 'lost' || other.state === 'lost' ? leg.along === other.along : wishOf(leg) === wishOf(other)
  })
  const legs = b.legs.map((leg, i) => (isSameWish[i] ? a.legs[i] : leg))
  return isSameDrawing(a, { ...b, legs })
}

/** Whether two drawings have a point in common, so that one can have been made of the other. Ids of points are never used twice. */
const isRelated = (a: CourseDrawing, b: CourseDrawing): boolean => {
  const ids = new Set(a.points.map(({ id }) => id))
  return b.points.some(({ id }) => ids.has(id))
}

/** The variant on screen, and whether the drawing differs from what was saved in it. */
export interface VariantOnScreen { readonly variant: CourseVariant; readonly isEdited: boolean }

/**
 * The variant the drawing belongs to, null for none. The open one goes first; but a drawing
 * that is exactly another variant belongs to that one, as when the used course is opened again
 * after somebody looked at variant B. The open one also does not count when the drawing has
 * nothing to do with it, such as a course from a file: Save must not write that over it.
 */
export function variantOnScreen({ variants, open }: CourseVariants, drawing: CourseDrawing): VariantOnScreen | null {
  const opened = variants.find(({ id }) => id === open)
  const same = opened && isSameVariant(opened.drawing, drawing) ? opened : variants.find((one) => isSameVariant(one.drawing, drawing))
  if (same) return { variant: same, isEdited: false }
  return opened && isRelated(opened.drawing, drawing) ? { variant: opened, isEdited: true } : null
}
