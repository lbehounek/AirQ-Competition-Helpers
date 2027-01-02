// What a course for ultralights breaks in the rules of LAA ČR. Advice only: nothing here ever
// keeps a course from being used, saved or printed.

import { DEFAULT_UL_CLASS, type UlClass } from '@airq/shared-discipline'
import { distanceM } from '../distance.ts'
import { flownTwice, type FlownTwice, type TwiceLeg } from './flownTwice.ts'
import { asMeasured, LAA_B } from './limits.ts'

/**
 * What is wrong: with leg `at` (from 0), with two legs, or with the whole course. `article` is
 * the place in the rules, to be shown beside it. Lengths in metres, rounded as the rules say.
 */
export type LaaCourseBreach =
  | { readonly rule: 'otherPointsMax'; readonly article: '2.8.7(f)(1)'; readonly value: number; readonly limit: number }
  | { readonly rule: 'totalMax'; readonly article: '2.8.7(f)(3)'; readonly valueM: number; readonly limitM: number }
  | { readonly rule: 'legMin' | 'legMax'; readonly article: '2.8.7(f)(4)'; readonly at: number; readonly valueM: number; readonly limitM: number }
  | ({ readonly rule: 'flownTwice'; readonly article: '2.10.3(c)' } & FlownTwice)

/** Number and lengths of the legs, which only class B (and C) limits: art. 2.8.7(f)(1), (3), (4). */
function sizeBreaches(lengthsM: readonly number[]): LaaCourseBreach[] {
  const { legMinM, legMaxM, totalMaxM, otherPointsMax } = LAA_B
  const ofLegs = lengthsM.flatMap((lengthM, at): LaaCourseBreach[] => {
    const valueM = asMeasured(lengthM)
    return [
      ...(valueM < legMinM ? [{ rule: 'legMin', article: '2.8.7(f)(4)', at, valueM, limitM: legMinM } as const] : []),
      ...(valueM > legMaxM ? [{ rule: 'legMax', article: '2.8.7(f)(4)', at, valueM, limitM: legMaxM } as const] : []),
    ]
  })
  const totalM = asMeasured(lengthsM.reduce((sum, lengthM) => sum + lengthM, 0))
  // The points between the start and the finish: one fewer than the legs.
  const otherPoints = Math.max(0, lengthsM.length - 1)
  return [
    ...ofLegs,
    ...(otherPoints > otherPointsMax ? [{ rule: 'otherPointsMax', article: '2.8.7(f)(1)', value: otherPoints, limit: otherPointsMax } as const] : []),
    ...(totalM > totalMaxM ? [{ rule: 'totalMax', article: '2.8.7(f)(3)', valueM: totalM, limitM: totalMaxM } as const] : []),
  ]
}

/** Everything in which a course does not keep the rules of a class, the legs in their order first. */
export const laaCourseBreaches = (legs: readonly TwiceLeg[], ulClass: UlClass = DEFAULT_UL_CLASS): LaaCourseBreach[] => [
  ...(ulClass === 'B' ? sizeBreaches(legs.map(({ points }) => distanceM(points))) : []),
  ...flownTwice(legs).map((twice) => ({ rule: 'flownTwice', article: '2.10.3(c)', ...twice } as const)),
]
