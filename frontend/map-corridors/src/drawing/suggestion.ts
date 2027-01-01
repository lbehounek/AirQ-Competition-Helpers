// "Vést podél mapy": the ways the app suggests are first only shown. Until they are used they
// belong to no drawing, and they always say what they would change in the drawing as it is now.
import { distanceM, isSameCourse, suggest, suggestWay, type CourseDrawing, type LegOption, type LngLat } from '@airq/shared-route-network'
import type { LegOffers } from './legSearcher'
import { liesOnSomething, linesAt } from './ontoLine'

type Point = CourseDrawing['points'][number]

/** A way for the leg between two points, as they were when it was searched. */
export interface SuggestedWay { readonly from: Point; readonly to: Point; readonly way: LegOption; readonly dataVersion?: string }

/** What was found for a leg; undefined when the search failed or the leg is not to be changed. */
type Found = { readonly options: readonly LegOption[]; readonly dataVersion: string } | undefined

/** The most interesting ways for the legs of a drawing. `kept` says what the legs that stay go along, null for the others. */
export function suggestedWays({ points }: CourseDrawing, found: readonly Found[], kept: readonly (CourseDrawing['legs'][number]['along'] | null)[]): SuggestedWay[] {
  return suggest(found.map((one) => one?.options ?? []), kept)
    .flatMap((way, i) => (way ? [{ from: points[i], to: points[i + 1], way, dataVersion: found[i]?.dataVersion }] : []))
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
 * So many points lie on no line at all, so nothing can be suggested for the legs there, and
 * the first leg, by the point it starts in, that could go along something if its points moved.
 * `found` as for `suggestedWays`. A place abroad is not counted: nobody knows what lies there.
 */
export function pointsOff(drawing: CourseDrawing, found: readonly (LegOffers | undefined)[], isAbroad: (at: LngLat) => boolean): { count: number; leg?: string } {
  const { points } = drawing, off = new Set<string>()
  let first: string | undefined
  found.forEach((one, i) => {
    const from = points[i], to = points[i + 1]
    if (!one?.hasData || !from || !to) return
    if (!isAbroad(from.at) && !liesOnSomething(one.near.from)) off.add(from.id)
    if (!isAbroad(to.at) && !liesOnSomething(one.near.to)) off.add(to.id)
    const offered = one.options.map(({ along }) => along)
    if (first === undefined && !offered.some((along) => along !== 'straight') && linesAt(drawing, i, one.near, offered).moves.length) first = from.id
  })
  return { count: off.size, leg: first }
}
