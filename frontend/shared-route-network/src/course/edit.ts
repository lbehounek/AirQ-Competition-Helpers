// Every edit of a drawing, as a pure function: the drawing before in, the drawing after out.
//
// Nothing to do gives back the very same object, so a caller knows without comparing that
// there is no step for Undo and nothing to save. That includes an id or a leg that is not
// there (any more): a click can arrive after an undo removed what it was meant for.

import { distanceM } from '../distance.ts'
import type { LngLat } from '../network.ts'
import { creditOf } from './credits.ts'
import { isStraight, lineThrough, nearestOnLine, samePlace } from './line.ts'
import { pointsWith, pointsWithout } from './names.ts'
import type { Along, CourseDrawing, DrawnLeg, Followed, Line } from './types.ts'

/**
 * Whether a leg along a road, a river, a railway or anything else on the map starts without
 * a corridor. By docs/DASHED_LEGS.md that is what a scenic leg is. A decision about the
 * product, kept in this one place; the user can switch every leg.
 */
export const FOLLOWED_LEGS_START_SCENIC = true

/**
 * Up to this far from the line of a leg, a new point is on it and the line is only cut in two.
 * Not `ON_LINE_M` of nearLines.ts: that one is about a line of the map, this one about the drawn line.
 */
const ON_LINE_M = 1

/** Whether a leg starts scenic when the user chooses what it goes along. */
export const startsScenic = (along: Along): boolean => along !== 'straight' && along !== 'own' && FOLLOWED_LEGS_START_SCENIC

const straightLegOf = (from: LngLat, to: LngLat, scenic = false): DrawnLeg => ({ along: 'straight', state: 'done', scenic, line: [from, to] })
const searchingLeg = (along: Followed, from: LngLat, to: LngLat, scenic: boolean): DrawnLeg => ({ along, state: 'searching', scenic, line: [from, to] })
const lostTrack = (from: LngLat, to: LngLat): DrawnLeg => ({ along: 'own', state: 'lost', scenic: false, line: [from, to] })

/** A leg chosen to be straight, or the track of a file that is. Not a road that happens to be: it is searched again. */
const isStraightLeg = (leg: DrawnLeg) => leg.along === 'straight' || (leg.along === 'own' && leg.state === 'done' && isStraight(leg.line))

/** `scenic` of a leg that is searched again: a lost one forgot what it was, so it starts anew. */
const scenicAgain = (leg: DrawnLeg) => (leg.state === 'lost' ? startsScenic(leg.along) : leg.scenic)

/** A leg with the mark that the user decided about it, or without one. */
function marked<T extends DrawnLeg>(leg: T, isChosen: boolean | undefined): T {
  const { chosen: _, ...plain } = leg
  return { ...plain, ...(isChosen && { chosen: true }) } as T
}

/**
 * Whether a suggestion has to leave a leg alone: the user chose what it goes along or switched
 * its corridor, or it is the track of the opened file. A lost leg has no way to keep.
 */
export const isKept = (leg: DrawnLeg): boolean => leg.state !== 'lost' && (leg.chosen === true || leg.along === 'own')

/**
 * A leg after one of its ends moved. A straight one follows, and one along something on the
 * map is searched again. The track of a file cannot be: a straight one becomes an ordinary
 * straight leg (still without a corridor when it had none), any other is lost. What the user
 * decided about the leg goes with it.
 */
function legBetween(leg: DrawnLeg, from: LngLat, to: LngLat): DrawnLeg {
  if (leg.along === 'straight' || isStraightLeg(leg)) return marked(straightLegOf(from, to, leg.scenic), isKept(leg))
  return marked(leg.along === 'own' ? lostTrack(from, to) : searchingLeg(leg.along, from, to, scenicAgain(leg)), leg.chosen)
}

/**
 * The two legs that a new point makes of one. A point on the followed line keeps the line,
 * and nothing is searched.
 *
 * Not so on the first and the last piece of the line. There the leg goes from its point to
 * the line, and in a drawing from before 2027-01-01 that piece may lead up to 4 km straight
 * across the fields: a point put on it got two "done" legs along a road that touched no road.
 * Whether such a piece follows anything only the search can tell, so both halves are searched.
 */
function cutLeg(leg: DrawnLeg, from: LngLat, at: LngLat, to: LngLat): [DrawnLeg, DrawnLeg] {
  const near = nearestOnLine(leg.line, at)
  const isOnJoint = near.after === 0 || near.after === leg.line.length - 2
  if (leg.state !== 'done' || leg.along === 'straight' || near.distanceM > ON_LINE_M || (isOnJoint && leg.along !== 'own')) return [legBetween(leg, from, at), legBetween(leg, at, to)]
  return [
    { ...leg, line: lineThrough(from, leg.line.slice(0, near.after + 1), at) },
    { ...leg, line: lineThrough(at, leg.line.slice(near.after + 1), to) },
  ]
}

/**
 * The leg that is left when the point between two legs goes. Two that follow the same go on
 * following it; two different ones become a straight leg with a corridor. A point that only
 * lay on the line leaves the line as it was, so taking back an insertion searches nothing.
 * A choice of the user stays while the leg goes along what he chose, also when it was made
 * for one half only.
 */
function joinLegs(a: DrawnLeg, b: DrawnLeg, from: LngLat, via: LngLat, to: LngLat): DrawnLeg {
  const scenic = scenicAgain(a) && scenicAgain(b), isChosen = isKept(a) || isKept(b)
  if (a.state === 'done' && b.state === 'done' && a.along === b.along && a.along !== 'straight' && creditOf(a) === creditOf(b)) {
    const before = a.line[a.line.length - 2], after = b.line[1]
    if (nearestOnLine([before, after], via).distanceM <= ON_LINE_M) {
      return marked({ ...a, scenic, line: lineThrough(from, [...a.line.slice(0, -1), ...b.line.slice(1)], to) }, a.chosen || b.chosen)
    }
  }
  if (isStraightLeg(a) && isStraightLeg(b)) return marked(straightLegOf(from, to, scenic), isChosen)
  if (a.along !== b.along || a.along === 'straight') return straightLegOf(from, to)
  return marked(a.along === 'own' ? lostTrack(from, to) : searchingLeg(a.along, from, to, scenic), a.chosen || b.chosen)
}

/** An id for a new point. The only thing here that is not pure, so it is called by the user of the edits. */
export const newPointId = (): string =>
  // Not `crypto.randomUUID`: it is missing on insecure origins.
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, '0')).join('')

/**
 * The drawing with a new point before point `index`, or behind the last one when `index` is
 * the number of points. Inside the course it cuts a leg in two, which both go on along the
 * same thing. At either end it gets a straight leg. Later turning points are renumbered (names.ts).
 * An id that is already there is refused: it would tie two points together.
 */
export function insertPoint(drawing: CourseDrawing, index: number, point: { readonly id: string; readonly at: LngLat }): CourseDrawing {
  const { points, legs } = drawing, { id, at } = point
  if (!Number.isInteger(index) || index < 0 || index > points.length || points.some((other) => other.id === id)) return drawing
  const before = points[index - 1], after = points[index]
  const made = before && after ? cutLeg(legs[index - 1], before.at, at, after.at)
    : before ? [straightLegOf(before.at, at)]
      : after ? [straightLegOf(at, after.at)] : []
  const cut = before ? index - 1 : 0
  return {
    ...drawing,
    points: pointsWith(points, index, { id, at }),
    legs: [...legs.slice(0, cut), ...made, ...legs.slice(before && after ? cut + 1 : cut)],
  }
}

/** The drawing with a new point at its end. */
export const appendPoint = (drawing: CourseDrawing, point: { readonly id: string; readonly at: LngLat }): CourseDrawing =>
  insertPoint(drawing, drawing.points.length, point)

/** The drawing with a point elsewhere. Only the legs that end in it change, and no name does. */
export function movePoint(drawing: CourseDrawing, id: string, at: LngLat): CourseDrawing {
  const moved = drawing.points.findIndex((point) => point.id === id)
  if (moved < 0 || samePlace(drawing.points[moved].at, at)) return drawing
  const points = drawing.points.map((point, i) => (i === moved ? { ...point, at } : point))
  const legs = drawing.legs.map((leg, i) => (i === moved - 1 || i === moved ? legBetween(leg, points[i].at, points[i + 1].at) : leg))
  return { ...drawing, points, legs }
}

/** The drawing without a point. The legs around it become one, and later turning points are renumbered. */
export function removePoint(drawing: CourseDrawing, id: string): CourseDrawing {
  const { points, legs } = drawing
  const index = points.findIndex((point) => point.id === id)
  if (index < 0) return drawing
  const before = points[index - 1], after = points[index + 1]
  const joined = before && after ? [joinLegs(legs[index - 1], legs[index], before.at, points[index].at, after.at)] : []
  return { ...drawing, points: pointsWithout(points, index), legs: [...legs.slice(0, Math.max(index - 1, 0)), ...joined, ...legs.slice(index + 1)] }
}

/** The drawing with another leg `leg`. */
const withLeg = (drawing: CourseDrawing, leg: number, now: DrawnLeg): CourseDrawing =>
  ({ ...drawing, legs: drawing.legs.map((old, i) => (i === leg ? now : old)) })

/**
 * Whether two lines are one way: within ON_LINE_M of each other all along. Not only place by
 * place: the search starts a leg at the foot of its point on the line, so for one half of a
 * leg cut in two it gives a line a few centimetres beside the one the half already has.
 */
function isOneWay(a: Line, b: Line): boolean {
  if (a.length === b.length && a.every((place, i) => samePlace(place, b[i]))) return true
  // The same places there and back once more are another way.
  if (Math.abs(distanceM(a) - distanceM(b)) > 2 * ON_LINE_M) return false
  const isOn = (line: Line, places: Line) => places.every((place) => nearestOnLine(line, place).distanceM <= ON_LINE_M)
  return isOn(a, b) && isOn(b, a)
}

/**
 * A way offered for a leg: a `LegOption` of the search, or the track of a file with its
 * credit and with `scenic` as the file has it. Without `scenic`, `startsScenic` decides.
 */
export interface OfferedWay { readonly along: Along; readonly points: readonly LngLat[]; readonly source?: string; readonly scenic?: boolean }

/**
 * The drawing with an offered way for leg `leg`. Another thing to go along also decides anew
 * whether the leg is scenic; the same thing again leaves that as it is. `isChosen` says
 * whether the leg is then one the user decided about.
 */
function withWay(drawing: CourseDrawing, leg: number, way: OfferedWay, dataVersion: string | null, isChosen: boolean): CourseDrawing {
  const old = drawing.legs[leg]
  if (!old) return drawing
  const from = drawing.points[leg].at, to = drawing.points[leg + 1].at, { along, source } = way
  const line = along === 'straight' ? [from, to] as const : lineThrough(from, way.points, to)
  const isSame = old.along === along && old.state !== 'lost'
  if (isSame && old.state === 'done' && isOneWay(old.line, line)) {
    return (old.chosen === true) === isChosen ? drawing : withLeg(drawing, leg, marked(old, isChosen))
  }
  const scenic = isSame ? old.scenic : way.scenic ?? startsScenic(along)
  const now: DrawnLeg = along === 'own'
    ? { along, state: 'done', scenic, line, ...(source !== undefined && { source }) }
    : { along, state: 'done', scenic, line }
  return { ...withLeg(drawing, leg, marked(now, isChosen)), dataVersion: dataVersion ?? drawing.dataVersion }
}

/**
 * The drawing with the way the user chose for leg `leg`; a suggestion leaves it alone from
 * then on. `dataVersion` is the version of the map data the way was found in, null when it
 * needed none. Choosing the way the leg has already changes the course in nothing
 * (`isSameCourse`), but the leg may become a chosen one.
 */
export const chooseWay = (drawing: CourseDrawing, leg: number, way: OfferedWay, dataVersion: string | null = null): CourseDrawing =>
  withWay(drawing, leg, way, dataVersion, true)

/** The drawing with a way nobody chose for leg `leg`: a suggested one. A leg that `isKept` stays as it is. */
export const suggestWay = (drawing: CourseDrawing, leg: number, way: OfferedWay, dataVersion: string | null = null): CourseDrawing =>
  (drawing.legs[leg] && !isKept(drawing.legs[leg]) ? withWay(drawing, leg, way, dataVersion, false) : drawing)

/** The drawing with the way that was searched for leg `leg`. Finding it decides nothing about whose choice the leg is. */
export const foundWay = (drawing: CourseDrawing, leg: number, way: OfferedWay, dataVersion: string): CourseDrawing =>
  withWay(drawing, leg, way, dataVersion, drawing.legs[leg]?.chosen === true)

/** The drawing with leg `leg` without a corridor, or with one. A lost leg has no way to decide about. */
export function setScenic(drawing: CourseDrawing, leg: number, scenic: boolean): CourseDrawing {
  const old = drawing.legs[leg]
  if (!old || old.state === 'lost' || old.scenic === scenic) return drawing
  // Another way would decide about the corridor anew, so this is a choice as well.
  return withLeg(drawing, leg, marked({ ...old, scenic }, true))
}

/** The drawing with leg `leg` straight, with a corridor; the way out of a leg nothing was found for. */
export const keepStraight = (drawing: CourseDrawing, leg: number): CourseDrawing => chooseWay(drawing, leg, { along: 'straight', points: [] })

/** The drawing with every leg that has no way kept straight, for when the map data do not load at all. */
export const keepAllStraight = (drawing: CourseDrawing): CourseDrawing =>
  drawing.legs.reduce((result, { state }, leg) => (state === 'done' ? result : keepStraight(result, leg)), drawing)
