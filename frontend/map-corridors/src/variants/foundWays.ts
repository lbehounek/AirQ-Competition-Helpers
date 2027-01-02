// The ways found after a variant was saved. Somebody who presses "Uložit" right after choosing
// "po silnici" saves a leg that is still being searched; without this the variant kept the
// straight line and was listed as unfinished for good (2027-01-02).

import type { CourseDrawing, DrawnLeg } from '@airq/shared-route-network'
import { MAX_VARIANTS_BYTES, variantsBytes, type CourseVariant, type CourseVariants } from '@airq/shared-project-file/variants'

type Place = CourseDrawing['points'][number]['at']
const isSamePlace = (a: Place, b: Place): boolean => a[0] === b[0] && a[1] === b[1]
const isWaiting = ({ state }: DrawnLeg): boolean => state === 'searching' || state === 'noData'

/** The leg of `drawing` between the same two points at the same places, along the same and with its search ended. */
function answeredLeg({ points, legs }: CourseDrawing, leg: number, drawing: CourseDrawing): DrawnLeg | null {
  const from = points[leg], to = points[leg + 1], at = drawing.points.findIndex(({ id }) => id === from.id)
  const first = drawing.points[at], second = drawing.points[at + 1], found = drawing.legs[at] as DrawnLeg | undefined
  const isIt = found && second?.id === to.id && isSamePlace(first.at, from.at) && isSamePlace(second.at, to.at)
    && found.along === legs[leg].along && !isWaiting(found)
  return isIt ? found : null
}

/** A waiting leg with the answer to its search. The corridor and whose choice it was stay as they were saved. */
const answered = (leg: DrawnLeg, { state, line }: DrawnLeg): DrawnLeg =>
  ({ ...leg, line, state, ...(state === 'lost' && { scenic: false }) }) as DrawnLeg

function withAnswers(variant: CourseVariant, drawing: CourseDrawing): CourseVariant {
  const kept = variant.drawing
  if (!kept.legs.some(isWaiting)) return variant
  let isAnyNew = false
  const legs = kept.legs.map((leg, i) => {
    const found = isWaiting(leg) ? answeredLeg(kept, i, drawing) : null
    if (found) isAnyNew = true
    return found ? answered(leg, found) : leg
  })
  return isAnyNew ? { ...variant, drawing: { ...kept, legs, dataVersion: drawing.dataVersion } } : variant
}

/**
 * `all` with the legs that wait for a way filled in from `drawing`, where it has found one; the
 * very same object when there is none. It is no change of the user: no step, and the time of
 * the last save stays. Ways that would not fit into the file are left out, they are found again
 * when the variant is opened.
 */
export function withFoundWays(all: CourseVariants, drawing: CourseDrawing): CourseVariants {
  const variants = all.variants.map((variant) => withAnswers(variant, drawing))
  if (variants.every((variant, i) => variant === all.variants[i])) return all
  const filled = { ...all, variants }
  return variantsBytes(filled) <= MAX_VARIANTS_BYTES ? filled : all
}
