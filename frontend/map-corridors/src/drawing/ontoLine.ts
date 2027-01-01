// A way along a road or a river begins and ends only on it. This says what of a leg does not
// lie there, and makes the one step that puts it there: the points onto the line, and the leg
// along it. Nothing here moves a point by itself.

import {
  distanceM, LAYERS, movePoint, NEAR_M, ON_LINE_M, pointNames, startsScenic,
  type CourseDrawing, type DrawnLeg, type Followed, type Layer, type LngLat, type NearLine,
} from '@airq/shared-route-network'
import type { LegEnds, LegNear } from './legSearcher'
import type { Wanted } from './legWorker'

/** An end of a leg. */
export type End = keyof LegNear
const ENDS = ['from', 'to'] as const satisfies readonly End[]

/** What a combination is made of; no lanes, see combine.ts. */
const MIXED: ReadonlySet<Layer> = new Set(['road', 'rail', 'water', 'power'])
/** A combination leaves out the streams, and `NearLine` does not tell them from rivers. So no point is sent to water for it. */
const MIXED_TARGETS: ReadonlySet<Layer> = new Set(['road', 'rail', 'power'])

/** The line an end of a leg along `along` would lie on, undefined when none is near. */
const lineOf = (near: readonly NearLine[], along: Followed) => near.find((line) => (along === 'mix' ? MIXED.has(line.along) : line.along === along))
/** The lines to move a point to for it, the nearest first. */
const targetsOf = (near: readonly NearLine[], along: Followed) => near.filter((line) => (along === 'mix' ? MIXED_TARGETS.has(line.along) : line.along === along))
const isOn = (line: NearLine | undefined): boolean => line !== undefined && line.distanceM <= ON_LINE_M

/** The ends that do not lie on a line of the kind; none when a way could begin and end there. */
export const endsOff = (near: LegNear, along: Followed): End[] => ENDS.filter((end) => !isOn(lineOf(near[end], along)))

/** Whether a place lies on any line at all. */
export const liesOnSomething = (near: readonly NearLine[]): boolean => near.some(isOn)

/** One point and where it would go. */
export interface PointMove {
  readonly id: string
  readonly name: string
  readonly from: LngLat
  readonly at: LngLat
  /** What lies there; for a combination it may be another thing at each end. */
  readonly onto: Layer
  readonly distanceM: number
}

/** A step that puts a leg on a line: the one or two points that are off it, in the order of flight. Where the line leads nobody has looked. */
export interface Step {
  /** The leg, by the point it starts in. */
  readonly leg: string
  readonly along: Followed
  readonly points: readonly PointMove[]
}

/** A step that gives the leg a way, and what it costs. */
export interface LineMove extends Step {
  /** The legs beside it that lose the way they have, because the point they share moves away from it. Not `isSure` when looking for another failed. */
  readonly loses: readonly { readonly from: string; readonly to: string; readonly along: DrawnLeg['along']; readonly isSure: boolean }[]
}

/**
 * The drawing with the points of a move on the line and the leg along it, as if the user had
 * chosen that for the leg. The way itself is then searched like any other. The neighbouring
 * legs go on as after every move of a point.
 */
export function moveOnto(drawing: CourseDrawing, { leg: id, along, points }: Step): CourseDrawing {
  const leg = drawing.points.findIndex((point) => point.id === id), old = drawing.legs[leg]
  if (!old) return drawing
  const moved = points.reduce((made, point) => movePoint(made, point.id, point.at), drawing)
  if (moved === drawing) return drawing
  // The same thing again keeps the corridor as the user has it; another one decides anew, as in `chooseWay`.
  const scenic = old.along === along && old.state !== 'lost' ? old.scenic : startsScenic(along)
  const now: DrawnLeg = { along, state: 'searching', scenic, line: [moved.points[leg].at, moved.points[leg + 1].at], chosen: true }
  return { ...moved, legs: moved.legs.map((one, i) => (i === leg ? now : one)) }
}

/**
 * At most so many steps of one kind are tried, each of them a search: every pair of the three
 * lines of a layer that are known at each end. A combination has more lines to choose from.
 */
const TRIED = 9

/**
 * The steps that would put a leg on the lines of one kind, the shortest first. Empty when one
 * of its ends has no such line near or nothing has to move.
 */
export function stepsFor(drawing: CourseDrawing, leg: number, near: LegNear, along: Followed): Step[] {
  const names = pointNames(drawing), off = endsOff(near, along)
  /** Where an end would go, none when it lies on such a line, and which parts of the map it is then connected with. */
  const placesOf = (end: End): { points: PointMove[]; parts: readonly number[] }[] => {
    if (!off.includes(end)) return [{ points: [], parts: near[end].flatMap((line) => (line.along === along && isOn(line) ? line.parts : [])) }]
    const i = end === 'from' ? leg : leg + 1
    return targetsOf(near[end], along).map(({ at, parts, along: onto, distanceM: metres }) =>
      ({ points: [{ id: drawing.points[i].id, name: names[i], from: drawing.points[i].at, at, onto, distanceM: metres }], parts }))
  }
  const to = placesOf('to')
  // Lines that are not connected need no search. A combination changes from one to another where they cross.
  return placesOf('from').flatMap((first) => to.filter(({ parts }) => along === 'mix' || parts.some((part) => first.parts.includes(part)))
    .map((second): Step => ({ leg: drawing.points[leg].id, along, points: [...first.points, ...second.points] })))
    .filter((step) => {
      if (!step.points.length) return false
      // Both points of a short leg can be nearest to one place, and there would be no leg left.
      const { from: start, to: end } = endsAfter(drawing, step)
      return distanceM([start, end]) > ON_LINE_M
    })
    .sort((a, b) => lengthOf(a) - lengthOf(b)).slice(0, TRIED)
}

/** Between which places the leg would go after a step. */
function endsAfter(drawing: CourseDrawing, step: Step): LegEnds {
  const leg = drawing.points.findIndex(({ id }) => id === step.leg), { points } = moveOnto(drawing, step)
  return { from: points[leg].at, to: points[leg + 1].at }
}

const lengthOf = ({ points }: Step) => points.reduce((sum, point) => sum + point.distanceM, 0)

/** Whether a way leads between two places along something, undefined while nobody has looked. */
export type Leads = (way: Wanted & { readonly along: Followed }) => boolean | 'failed' | undefined

/** What came of trying steps: the one to offer, if any, and what has to be looked up before it is known. */
interface Tried { readonly move: LineMove | null; readonly wanted: readonly Wanted[] }

/**
 * Tries steps one after another until one gives the leg a way. Two points can lie near two
 * power lines that never meet, and a step that only loses the leg its way must not be offered.
 *
 * The legs beside it are looked up just the same. Until 2027-01-01 it was guessed from what
 * such a leg goes along, and it was wrong both ways: a combination that ended on a power line
 * was lost without a word, and a river was said to be lost where the point moved along it.
 */
export function tryStep(drawing: CourseDrawing, steps: readonly Step[], leads: Leads): Tried {
  for (const step of steps) {
    const way = { ...endsAfter(drawing, step), along: step.along }, isWay = leads(way)
    if (isWay === undefined) return { move: null, wanted: [way] }
    if (isWay !== true) continue
    const leg = drawing.points.findIndex(({ id }) => id === step.leg), after = moveOnto(drawing, step), names = pointNames(drawing)
    const wanted: Wanted[] = []
    const loses = [leg - 1, leg + 1].flatMap((i) => {
      const old = drawing.legs[i], now = after.legs[i]
      // A leg without a way has none to lose, and a straight one stays straight.
      if (!old || now === old || old.state !== 'done' || now.state === 'done') return []
      if (now.state === 'searching') {
        const other = { from: after.points[i].at, to: after.points[i + 1].at, along: now.along }, goesOn = leads(other)
        if (goesOn === undefined) wanted.push(other)
        if (goesOn === undefined || goesOn === true) return []
        return [{ from: names[i], to: names[i + 1], along: old.along, isSure: goesOn === false }]
      }
      return [{ from: names[i], to: names[i + 1], along: old.along, isSure: true }]
    })
    return wanted.length ? { move: null, wanted } : { move: { ...step, loses }, wanted }
  }
  return { move: null, wanted: [] }
}

/** What can be said and done about the lines near a leg. */
export interface LegLines {
  /**
   * The steps that would give the leg another way: the shortest first, after them those that take
   * the way of a neighbouring leg, and a lane never before a road.
   */
  readonly moves: readonly LineMove[]
  /** What both ends lie on and the search found no way along. */
  readonly noWay: readonly Layer[]
  /** The ends with no line of any kind near. */
  readonly nothingAt: readonly End[]
  /** What has to be looked up before the steps are known; empty when they are. */
  readonly wanted: readonly Wanted[]
}

/** The lines near leg `leg` besides those it is offered already. */
export function linesAt(drawing: CourseDrawing, leg: number, near: LegNear, offered: readonly DrawnLeg['along'][], leads: Leads): LegLines {
  const others = LAYERS.filter((along) => !offered.includes(along))
  const tried = others.map((along) => tryStep(drawing, stepsFor(drawing, leg, near, along), leads))
  const moves = tried.flatMap(({ move }) => move ?? [])
  /** A step that costs a neighbour its way is never the one to take without thinking, so no length brings it first. */
  const cost = (move: LineMove) => lengthOf(move) + (move.loses.length ? 1e6 : 0)
  const road = moves.find(({ along }) => along === 'road')
  // A lane is nearly always nearer, and hardly ever what was meant.
  const rank = (move: LineMove) => (move.along === 'lane' && road ? Math.max(cost(move), cost(road) + 1) : cost(move))
  return {
    moves: moves.sort((a, b) => rank(a) - rank(b)),
    noWay: others.filter((along) => !endsOff(near, along).length),
    nothingAt: ENDS.filter((end) => !near[end].length),
    wanted: tried.flatMap(({ wanted }) => wanted),
  }
}

/** How far a finished leg goes straight before it comes to its line and after it leaves it, in metres; null where it begins or ends on it. */
export interface LegJumps { readonly from: number | null; readonly to: number | null }

/**
 * The straight pieces at the ends of a leg found by an older version (to 2.31.17), which went
 * up to 4 km to a line. Such a leg stays as it is: its corridors and photos were made for it.
 * Null for a leg without any. The second place of its line is the one where the line begins,
 * and that cannot be nearer than the nearest line is.
 */
export function jumpsOf(leg: DrawnLeg, near: LegNear): LegJumps | null {
  const { along, line, state } = leg
  if (state !== 'done' || along === 'straight' || along === 'own' || line.length < 3) return null
  const jump = (end: End): number | null => {
    const pieceM = distanceM(end === 'from' ? [line[0], line[1]] : [line[line.length - 2], line[line.length - 1]])
    const nearest = lineOf(near[end], along)
    return !isOn(nearest) && pieceM > Math.max(ON_LINE_M, (nearest?.distanceM ?? NEAR_M) - ON_LINE_M) ? pieceM : null
  }
  const jumps = { from: jump('from'), to: jump('to') }
  return jumps.from === null && jumps.to === null ? null : jumps
}
