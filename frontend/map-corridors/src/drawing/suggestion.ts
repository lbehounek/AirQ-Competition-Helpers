// "Vést podél mapy": the ways the app suggests are first only shown. Until they are used they
// belong to no drawing, and they always say what they would change in the drawing as it is now.
import { distanceM, isKept, isSameCourse, suggest, suggestWay, type CourseDrawing, type LegOption, type LngLat } from '@airq/shared-route-network'
import type { LegOffers } from './legSearcher'
import type { Wanted } from './legWorker'
import { jumpsOf, liesOnSomething, linesAt, type Leads } from './ontoLine'

type Point = CourseDrawing['points'][number]

/** A way for the leg between two points, as they were when it was searched. */
export interface SuggestedWay { readonly from: Point; readonly to: Point; readonly way: LegOption; readonly dataVersion?: string }

/** What was found for a leg; undefined when the search failed or the leg is not to be changed. */
type Found = { readonly options: readonly LegOption[]; readonly dataVersion: string } | undefined

/**
 * Whether a suggestion leaves a leg alone: one the user decided about, and one an older version
 * led to its line over the fields. That one has a notice and a button of its own, and its points
 * are off the line, so a suggestion could only take its way.
 */
export const isLeft = (leg: CourseDrawing['legs'][number], offers: LegOffers | undefined): boolean =>
  isKept(leg) || (offers !== undefined && jumpsOf(leg, offers.near) !== null)

/** Whether a suggestion leaves a leg alone that nobody decided about. It says so, for nothing else tells why. */
export const isLeftAsOlder = (leg: CourseDrawing['legs'][number], offers: LegOffers | undefined): boolean => !isKept(leg) && isLeft(leg, offers)

/**
 * The most interesting ways for the legs of a drawing. `kept` says what the legs that stay go
 * along, null for the others. None makes a leg straight that goes along something: until
 * 2027-01-01 that was suggested without saying which leg would lose its way.
 */
export function suggestedWays({ points, legs }: CourseDrawing, found: readonly Found[], kept: readonly (CourseDrawing['legs'][number]['along'] | null)[]): SuggestedWay[] {
  return suggest(found.map((one) => one?.options ?? []), kept)
    .flatMap((way, i) => (way && !(way.along === 'straight' && legs[i].state === 'done' && legs[i].along !== 'straight') ? [{ from: points[i], to: points[i + 1], way, dataVersion: found[i]?.dataVersion }] : []))
}

const isAt = (a: Point | undefined, b: Point) => a?.id === b.id && a.at[0] === b.at[0] && a.at[1] === b.at[1]

/**
 * The drawing with the suggested ways. The user may have gone on drawing: only legs that
 * still go between the same places get theirs, and `suggestWay` leaves out those that the
 * user has decided about in the meantime.
 */
export const withSuggestion = (drawing: CourseDrawing, ways: readonly SuggestedWay[]): CourseDrawing =>
  ways.reduce((made, { from, to, way, dataVersion }) => {
    const leg = made.points.findIndex((point) => isAt(point, from))
    return leg >= 0 && isAt(made.points[leg + 1], to) ? suggestWay(made, leg, way, dataVersion) : made
  }, drawing)

/** What using a suggestion would do. */
export interface SuggestedChange {
  /** The legs that would go another way, as they would be. */
  readonly legs: readonly CourseDrawing['legs'][number][]
  /** How much longer the course would be, in metres. */
  readonly addedM: number
  /** So many of the changed legs would be without a corridor. */
  readonly scenic: number
}

/** What a suggestion would change in a drawing, null for nothing. */
export function changeBy(drawing: CourseDrawing, ways: readonly SuggestedWay[]): SuggestedChange | null {
  const made = withSuggestion(drawing, ways)
  if (isSameCourse(made, drawing)) return null
  // A leg that got the way it had already is another object, but no change.
  const legs = made.legs.filter((leg, i) => !isSameCourse({ ...drawing, legs: drawing.legs.map((old, k) => (k === i ? leg : old)) }, drawing))
  const length = ({ legs: all }: CourseDrawing) => all.reduce((sum, { line }) => sum + distanceM(line), 0)
  return { legs, addedM: length(made) - length(drawing), scenic: legs.filter(({ scenic }) => scenic).length }
}

/**
 * The points that lie on no line at all, so nothing can be suggested for the legs there.
 * `found` as for `suggestedWays`. A place abroad is not among them: nobody knows what lies there.
 */
export function pointsOff({ points }: CourseDrawing, found: readonly (LegOffers | undefined)[], isAbroad: (at: LngLat) => boolean): Point[] {
  const off = new Set<Point>()
  found.forEach((one, i) => {
    if (!one?.hasData) return
    if (!isAbroad(points[i].at) && !liesOnSomething(one.near.from)) off.add(points[i])
    if (!isAbroad(points[i + 1].at) && !liesOnSomething(one.near.to)) off.add(points[i + 1])
  })
  return [...off]
}

/** Those of some points that are still in a drawing, and where they were. */
export const stillThere = (some: readonly Point[], { points }: CourseDrawing): Point[] => some.filter((point) => points.some((now) => isAt(now, point)))

/**
 * The first leg that can only go straight and would go along something if its points moved, by
 * the point it starts in, and what has to be looked up before that is known. Arguments as for
 * `pointsOff`.
 */
export function legToMove(drawing: CourseDrawing, found: readonly (LegOffers | undefined)[], isAbroad: (at: LngLat) => boolean, leads: Leads): { leg?: string; wanted: readonly Wanted[] } {
  for (const [i, one] of found.entries()) {
    const from = drawing.points[i], to = drawing.points[i + 1], offered = one?.options.map(({ along }) => along)
    if (!one?.hasData || !offered || offered.some((along) => along !== 'straight') || isAbroad(from.at) || isAbroad(to.at)) continue
    const { moves, wanted } = linesAt(drawing, i, one.near, offered, leads)
    if (moves.length) return { leg: from.id, wanted: [] }
    if (wanted.length) return { wanted }
  }
  return { wanted: [] }
}
