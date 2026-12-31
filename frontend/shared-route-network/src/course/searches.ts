import type { LegOption } from '../legOptions.ts'
import type { LngLat } from '../network.ts'
import { foundWay } from './edit.ts'
import { samePlace } from './line.ts'
import type { CourseDrawing, DrawnLeg, Followed } from './types.ts'

/** A question to the search: the best way along one thing between two points of a drawing. */
export interface LegSearch {
  readonly along: Followed
  readonly from: { readonly id: string; readonly at: LngLat }
  readonly to: { readonly id: string; readonly at: LngLat }
}

/**
 * What came of a search: the result of `wayAlong`, null when nothing leads there, or
 * `noData` when the map data could not be read. The two must not be mixed up: only the
 * first one is a fact about the leg.
 */
export type SearchAnswer = { readonly way: LegOption | null; readonly dataVersion: string } | 'noData'

/** The searches a drawing waits for, in the order of its legs. A leg with `noData` is not among them, see `retrySearches`. */
export function openSearches({ points, legs }: CourseDrawing): LegSearch[] {
  return legs.flatMap((leg, i) => (leg.state === 'searching'
    ? [{ along: leg.along, from: { id: points[i].id, at: points[i].at }, to: { id: points[i + 1].id, at: points[i + 1].at } }]
    : []))
}

/**
 * The drawing with every leg that had no map data searched once more. For the button that
 * tries again and for a draft that is opened; not done by itself, or it would never end.
 */
export function retrySearches(drawing: CourseDrawing): CourseDrawing {
  if (!drawing.legs.some(({ state }) => state === 'noData')) return drawing
  return { ...drawing, legs: drawing.legs.map((leg): DrawnLeg => (leg.state === 'noData' ? { ...leg, state: 'searching' } : leg)) }
}

/**
 * The drawing with the answer to a search. It counts only while the question still stands:
 * the same two points at the same places, next to each other, and a leg that still waits for
 * the same thing. Otherwise the user has gone on in the meantime, and the late answer gives
 * back the same drawing. `scenic` stays as it was before the search, except on a lost leg.
 */
export function answerSearch(drawing: CourseDrawing, { along, from, to }: LegSearch, answer: SearchAnswer): CourseDrawing {
  const { points, legs } = drawing
  const isAsked = (leg: DrawnLeg, i: number) => (leg.state === 'searching' || leg.state === 'noData') && leg.along === along
    && points[i].id === from.id && samePlace(points[i].at, from.at) && points[i + 1].id === to.id && samePlace(points[i + 1].at, to.at)
  const at = legs.findIndex(isAsked)
  if (at < 0) return drawing
  const withState = (now: DrawnLeg): CourseDrawing => ({ ...drawing, legs: legs.map((leg, i) => (i === at ? now : leg)) })
  const { line, scenic, state, chosen } = legs[at], decided = chosen && { chosen }
  if (answer === 'noData') return state === 'noData' ? drawing : withState({ along, state: 'noData', scenic, line, ...decided })
  if (!answer.way) return { ...withState({ along, state: 'lost', scenic: false, line, ...decided }), dataVersion: answer.dataVersion }
  // Named again: an answer about another way must not change what the user chose.
  return foundWay(drawing, at, { along, points: answer.way.points }, answer.dataVersion)
}
