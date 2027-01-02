import type { UlClass } from '@airq/shared-discipline'
import { FAI_RULES, type CourseRules } from '../courseRules.ts'
import { laaCourseBreaches, type LaaCourseBreach } from '../laa/courseBreaches.ts'
import { creditOf } from './credits.ts'
import { samePlace } from './line.ts'
import { pointNames } from './names.ts'
import type { ChosenRules, CourseDrawing, DoneLeg, OpenLeg, SettledDrawing } from './types.ts'

/** Start, one turning point and finish. With fewer the computation builds no corridor at all. */
export const MIN_POINTS = 3

/** Why a drawing cannot become a course yet. `leg` is its number from 0; `from` and `to` name its points. */
export type ApplyProblem =
  | { readonly kind: 'tooFewPoints'; readonly missing: number }
  | { readonly kind: 'openLeg'; readonly leg: number; readonly from: string; readonly to: string; readonly state: OpenLeg['state'] }

/** Everything that keeps a drawing from being applied, empty when nothing does. */
export function applyProblems(drawing: CourseDrawing): ApplyProblem[] {
  const { points, legs } = drawing, names = pointNames(drawing)
  const missing = MIN_POINTS - points.length
  return [
    ...(missing > 0 ? [{ kind: 'tooFewPoints', missing } as const] : []),
    ...legs.flatMap(({ state }, leg) => (state === 'done' ? [] : [{ kind: 'openLeg', leg, from: names[leg], to: names[leg + 1], state } as const])),
  ]
}

const isDone = (leg: CourseDrawing['legs'][number]): leg is DoneLeg => leg.state === 'done'

/** The drawing as one that can become a course (`drawingToGeojson`), or null while `applyProblems` names something. */
export function settled(drawing: CourseDrawing): SettledDrawing | null {
  const legs = drawing.legs.filter(isDone)
  return drawing.points.length >= MIN_POINTS && legs.length === drawing.legs.length ? { ...drawing, legs } : null
}

/**
 * Whether two drawings give the same course: the same points, names, lines, corridors and
 * credits. The rules do not count, they only warn. Neither does a straight track from a file
 * against a straight leg. For the promise that applying without a change writes nothing.
 */
export function isSameCourse(a: CourseDrawing, b: CourseDrawing): boolean {
  const namesA = pointNames(a), namesB = pointNames(b)
  return a.points.length === b.points.length
    && a.points.every(({ id, at }, i) => id === b.points[i].id && samePlace(at, b.points[i].at) && namesA[i] === namesB[i])
    && a.legs.every((leg, i) => {
      const other = b.legs[i]
      return leg.state === other.state && leg.scenic === other.scenic && creditOf(leg) === creditOf(other)
        && leg.line.length === other.line.length && leg.line.every((place, k) => samePlace(place, other.line[k]))
    })
}

/**
 * The limits a drawing is checked against with `breaches`, null when the rules are off. Null
 * also for the rules of LAA: they have other limits and their own check, `laaBreachesOf`.
 */
export const limitsOf = (rules: ChosenRules | null): CourseRules | null =>
  !rules || rules.kind === 'laa' ? null : rules.kind === 'own' ? rules.limits : FAI_RULES[rules.discipline]

/** What a drawing breaks in the rules of LAA ČR, null when it is not checked against them. */
export const laaBreachesOf = ({ rules, legs }: CourseDrawing, ulClass?: UlClass): LaaCourseBreach[] | null =>
  rules?.kind !== 'laa' ? null : laaCourseBreaches(
    // A track from a file says nothing about what it goes along, so a loop in it is reported.
    legs.map(({ along, line }) => ({ points: line, followsFeature: along !== 'straight' && along !== 'own' })),
    ulClass,
  )
