// What a drawing breaks in the rules it is checked against, whichever those are. The list of
// the course and the comparison of variants ask here, so that they never say different things.

import { roundedIn, unitsOf } from '@airq/shared-discipline'
import {
  breaches, laaBreachesOf, limitsOf, measureLeg, METRES_PER_NM,
  type Breach, type CourseDrawing, type FlownTwice, type LaaCourseBreach,
} from '@airq/shared-route-network'
import type { CompetitionKind } from '../contexts/competitionKind'

/** One thing that breaks limits of the FAI kind, or the rules of LAA. */
export type CourseBreach = Breach | LaaCourseBreach

/** The legs a breach is about, by their numbers: one, the two that come near each other, or none for the whole course. */
export function legsOf(breach: CourseBreach): readonly number[] {
  if (breach.rule === 'flownTwice') return breach.legs
  return 'at' in breach ? [breach.at] : []
}

/** Where on the map two legs come near each other, null for a breach without such a place. */
export const placeOf = (breach: CourseBreach): FlownTwice | null => (breach.rule === 'flownTwice' ? breach : null)

/**
 * Whether the length and its limit are two numbers also as an ultralight user reads them, to
 * 0.01 km. The rules compare lengths rounded like that (LAA art. 2.8.2(a)), and "5,00 km,
 * nejméně 5 km" would be read as a fault of the app. Anything but a length always is.
 */
function differsInKm(breach: Breach): boolean {
  if (!('value' in breach) || !breach.rule.endsWith('Nm')) return true
  const km = (miles: number) => roundedIn(miles * METRES_PER_NM, 'km')
  return km(breach.value) !== km(breach.limit)
}

/**
 * Everything in which a drawing does not keep its rules, the legs in their order first. Null
 * when it has no rules, or while a leg has no way: its length is not known yet. The class
 * counts only for the rules of LAA.
 */
export function breachesOf(drawing: CourseDrawing, { discipline, ulClass }: CompetitionKind): CourseBreach[] | null {
  const { legs, rules } = drawing
  if (!rules || legs.some(({ state }) => state !== 'done')) return null
  const laa = laaBreachesOf(drawing, ulClass), limits = limitsOf(rules)
  if (laa || !limits) return laa
  const found = breaches(legs.map(({ line }) => measureLeg(line)), limits)
  return unitsOf(discipline).length === 'km' ? found.filter(differsInKm) : found
}
