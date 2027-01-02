// Which variant the drawing on screen belongs to, and whether it still is what was saved.
//
// Which one is stored in the drawing itself (`variant`), so it goes with it into the draft, into
// the course in use and through every step back. It used to be guessed from the variant opened
// last and from points in common. Then a course in use that was made of A, opened after a look
// at B, was called "B, upraveno", and "Uložit" wrote it over B (2027-01-02). Whether it was
// edited is still a comparison, so the list, the button and the file cannot say different things.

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

/** The variant on screen, and whether the drawing differs from what was saved in it. */
export interface VariantOnScreen { readonly variant: CourseVariant; readonly isEdited: boolean }

/**
 * The variant the drawing belongs to, null for none: the one it says itself, edited or not. Of a
 * drawing that says none, or one that is gone, only what can be seen is known: it is a variant
 * when it is exactly that one, of two equal ones the one opened last. Otherwise it is none, and
 * "Uložit" asks for a name. So are drafts from before 2027-01-02, which say nothing.
 */
export function variantOnScreen({ variants, open }: CourseVariants, drawing: CourseDrawing): VariantOnScreen | null {
  const own = variants.find(({ id }) => id === drawing.variant)
  if (own) return { variant: own, isEdited: !isSameVariant(own.drawing, drawing) }
  const same = variants.filter((one) => isSameVariant(one.drawing, drawing))
  const variant = same.find(({ id }) => id === open) ?? same[0]
  return variant ? { variant, isEdited: false } : null
}

/** `drawing` as one of the variant `id`. */
export const ofVariant = <D extends CourseDrawing>(drawing: D, id: string): D => (drawing.variant === id ? drawing : { ...drawing, variant: id })

/**
 * `change` for a drawing that is one of `all`, so that it says so from the first edit on: what the
 * screen called "A" must be "A, upraveno" afterwards. A change that names a variant itself, and one that
 * changes nothing, stay as they are.
 */
export const keepingVariant = (all: CourseVariants | null, change: (now: CourseDrawing) => CourseDrawing) => (now: CourseDrawing): CourseDrawing => {
  const next = change(now), on = all && next !== now && next.variant === now.variant ? variantOnScreen(all, now) : null
  return on ? ofVariant(next, on.variant.id) : next
}
