// A way along a road or a river begins and ends only on it. This says what of a leg does not
// lie there, and makes the one step that puts it there: the points onto the line, and the leg
// along it. Nothing here moves a point by itself.

import {
  distanceM, LAYERS, movePoint, NEAR_M, ON_LINE_M, pointNames, startsScenic,
  type CourseDrawing, type DrawnLeg, type Followed, type Layer, type LngLat, type NearLine,
} from '@airq/shared-route-network'
import type { LegEnds, LegNear } from './legSearcher'

/** An end of a leg. */
export type End = keyof LegNear
const ENDS = ['from', 'to'] as const satisfies readonly End[]

/** What a combination is made of; no lanes, see combine.ts. */
const MIXED: ReadonlySet<Layer> = new Set(['road', 'rail', 'water', 'power'])
/** A combination leaves out the streams, and `NearLine` does not tell them from rivers. So no point is sent to water for it. */
const MIXED_TARGETS: ReadonlySet<Layer> = new Set(['road', 'rail', 'power'])

/** The line an end of a leg along `along` would lie on, undefined when none is near. */
const lineOf = (near: readonly NearLine[], along: Followed) => near.find((line) => (along === 'mix' ? MIXED.has(line.along) : line.along === along))
/** The line to move a point to for it. */
const targetOf = (near: readonly NearLine[], along: Followed) => near.find((line) => (along === 'mix' ? MIXED_TARGETS.has(line.along) : line.along === along))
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

/** A step that lets a leg go along something: the one or two points that are off the line, in the order of flight. */
export interface LineMove {
  /** The leg, by the point it starts in. */
  readonly leg: string
  readonly along: Followed
  readonly points: readonly PointMove[]
  /** The legs beside it that lose the way they have, because the point they share moves away from it. */
  readonly loses: readonly { readonly from: string; readonly to: string; readonly along: DrawnLeg['along'] }[]
}

/**
 * The drawing with the points of a move on the line and the leg along it, as if the user had
 * chosen that for the leg. The way itself is then searched like any other. The neighbouring
 * legs go on as after every move of a point.
 */
export function moveOnto(drawing: CourseDrawing, { leg: id, along, points }: Pick<LineMove, 'leg' | 'along' | 'points'>): CourseDrawing {
  const leg = drawing.points.findIndex((point) => point.id === id), old = drawing.legs[leg]
  if (!old) return drawing
  const moved = points.reduce((made, point) => movePoint(made, point.id, point.at), drawing)
  if (moved === drawing) return drawing
  // The same thing again keeps the corridor as the user has it; another one decides anew, as in `chooseWay`.
  const scenic = old.along === along && old.state !== 'lost' ? old.scenic : startsScenic(along)
  const now: DrawnLeg = { along, state: 'searching', scenic, line: [moved.points[leg].at, moved.points[leg + 1].at], chosen: true }
  return { ...moved, legs: moved.legs.map((one, i) => (i === leg ? now : one)) }
}

/** The legs beside `leg` whose way a move takes away. One that is to go along the same thing will find it again. */
function losesBy(drawing: CourseDrawing, leg: number, move: Pick<LineMove, 'leg' | 'along' | 'points'>): LineMove['loses'] {
  const after = moveOnto(drawing, move), names = pointNames(drawing)
  return [leg - 1, leg + 1].flatMap((i) => {
    const old = drawing.legs[i], now = after.legs[i]
    if (!old || old.state === 'lost' || now === old || now.state === 'done') return []
    const goesOn = now.state !== 'lost' && (now.along === move.along || (now.along === 'mix' && move.points.every(({ onto }) => MIXED_TARGETS.has(onto))))
    return goesOn ? [] : [{ from: names[i], to: names[i + 1], along: old.along }]
  })
}

/** The step that puts a leg on the lines of one kind, null when one of its ends has none near or nothing has to move. */
export function moveFor(drawing: CourseDrawing, leg: number, near: LegNear, along: Followed): LineMove | null {
  const names = pointNames(drawing), off = endsOff(near, along)
  const points = off.flatMap((end): PointMove[] => {
    const i = end === 'from' ? leg : leg + 1, target = targetOf(near[end], along)
    return target ? [{ id: drawing.points[i].id, name: names[i], from: drawing.points[i].at, at: target.at, onto: target.along, distanceM: target.distanceM }] : []
  })
  if (!points.length || points.length < off.length) return null
  const move = { leg: drawing.points[leg].id, along, points }, { line } = moveOnto(drawing, move).legs[leg]
  // Both points of a short leg can be nearest to one place, and there would be no leg left.
  if (distanceM([line[0], line[line.length - 1]]) <= ON_LINE_M) return null
  return { ...move, loses: losesBy(drawing, leg, move) }
}

/** Between which places the leg would go after a step. */
export function endsAfter(drawing: CourseDrawing, move: LineMove): LegEnds {
  const leg = drawing.points.findIndex(({ id }) => id === move.leg), { line } = moveOnto(drawing, move).legs[leg]
  return { from: line[0], to: line[line.length - 1] }
}

const lengthOf = ({ points }: LineMove) => points.reduce((sum, point) => sum + point.distanceM, 0)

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
}

/** The lines near leg `leg` besides those it is offered already. */
export function linesAt(drawing: CourseDrawing, leg: number, near: LegNear, offered: readonly DrawnLeg['along'][]): LegLines {
  const others = LAYERS.filter((along) => !offered.includes(along))
  const moves = others.flatMap((along) => moveFor(drawing, leg, near, along) ?? [])
  /** A step that costs a neighbour its way is never the one to take without thinking, so no length brings it first. */
  const cost = (move: LineMove) => lengthOf(move) + (move.loses.length ? 1e6 : 0)
  const road = moves.find(({ along }) => along === 'road')
  // A lane is nearly always nearer, and hardly ever what was meant.
  const rank = (move: LineMove) => (move.along === 'lane' && road ? Math.max(cost(move), cost(road) + 1) : cost(move))
  return {
    moves: moves.sort((a, b) => rank(a) - rank(b)),
    noWay: others.filter((along) => !endsOff(near, along).length),
    nothingAt: ENDS.filter((end) => !near[end].length),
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
