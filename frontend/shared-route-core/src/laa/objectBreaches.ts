// What the photos and signs of a competition of ultralights break in the rules of LAA ČR.
// Advice only, as the checks of the course (shared-route-network/src/laa).
//
// The rules know three kinds of objects:
// - what is looked for along the track: track photos and the nine symbols. All of this file
//   is about them: where they lie, how many there are and how far apart;
// - what marks a turning point: the letters and the photos of turning points. They lie where
//   the point is, so the distances do not concern them (art. 2.8.7(a), (b));
// - false ones, further than 400 m from the course or not in the catalogue (art. 2.8.7(c),
//   (d)). Class A may have them, in class B there are none.

import { DEFAULT_UL_CLASS, type UlClass } from '@airq/shared-discipline'
import { asMeasured, LAA, LAA_B } from '@airq/shared-route-network'
import type { CourseMatcher } from '../corridors/courseMatcher'
import { matchedLegIndex, type RouteWaypoint } from '../corridors/matchPoints'
import { METRES_PER_DEGREE } from '../corridors/pointGrid'
import { nearestOnPiece } from '../corridors/polylineDistance'
import { calculateDistance } from '../corridors/segments'
import { heldLabel } from '../photoLabels/photoLabels'
import { isLaaLetter, isLaaSign } from '../signs/catalogue'
import type { GroundMarker, PhotoMarker } from '../types/markers'

type LonLat = [number, number]

/**
 * What is wrong, with the objects it is about and the article to show beside it. Lengths in
 * metres, rounded as the rules say. `from` is the stored name of the point before.
 */
export type LaaObjectBreach =
  /** Between 200 and 400 m from the axis: too far for a true object, too near for a false one. */
  | { readonly rule: 'farFromAxis'; readonly article: '2.8.7(a)(b)'; readonly id: string; readonly valueM: number; readonly limitM: number }
  | { readonly rule: 'soonAfterPoint'; readonly article: '2.8.7(a)(b)'; readonly id: string; readonly from: string; readonly valueM: number; readonly limitM: number }
  /** Before the start of the course or behind its finish. */
  | { readonly rule: 'outsideCourse'; readonly article: '2.10.2(a)'; readonly id: string; readonly valueM: number }
  /** Class B: too far from the course, or a sign that is not in the catalogue. */
  | { readonly rule: 'falseObject'; readonly article: '2.8.7(f)(8)'; readonly id: string; readonly why: 'far'; readonly valueM: number }
  | { readonly rule: 'falseObject'; readonly article: '2.8.7(f)(8)'; readonly id: string; readonly why: 'notInCatalogue' }
  | { readonly rule: 'letterAway'; readonly article: '2.8.7(e)'; readonly id: string; readonly valueM: number; readonly limitM: number }
  | { readonly rule: 'symbolAtPoint'; readonly article: '2.8.7(e)'; readonly id: string; readonly point: string }
  | { readonly rule: 'lettersZN'; readonly article: '2.8.7(e)'; readonly ids: readonly string[] }
  | { readonly rule: 'objectsMax' | 'signsMax'; readonly article: '2.8.7(f)(6)'; readonly value: number; readonly limit: number }
  | { readonly rule: 'apartMin'; readonly article: '2.8.7(f)(7)'; readonly ids: readonly [string, string]; readonly valueM: number; readonly limitM: number }

/** Something that is looked for along the track. */
interface Sought { readonly id: string; readonly at: LonLat; readonly sign: GroundMarker['type'] | null }

/**
 * Whether the photo is one the crew looks for along the track: chosen for it, or a place with
 * no photo file that somebody put on the map by hand, or one that holds a number of the answer
 * sheet. Not one nobody has decided about yet: of a hundred imported photos twelve are chosen.
 */
const isSought = (photo: PhotoMarker): boolean =>
  photo.flag === 'pick-track' || (!photo.flag && (!photo.photoId || heldLabel(photo) !== undefined))

const between = (a: LonLat, b: LonLat): number => asMeasured(calculateDistance(a, b))

/** The turning point an object stands at, start and finish too, or null. */
const pointAt = (at: LonLat, waypoints: readonly RouteWaypoint[]): RouteWaypoint | null =>
  waypoints.find(({ coord }) => between(at, coord) <= LAA.besideMaxM) ?? null

/** How far an object is from the line of a leg, and how far along it its nearest place is. */
function besideLine(at: LonLat, line: readonly LonLat[]): { besideM: number; alongM: number } {
  let best = { besideM: Infinity, alongM: 0 }, passedM = 0
  for (let i = 1; i < line.length; i += 1) {
    const { distanceM, t } = nearestOnPiece(at, line[i - 1], line[i]), lengthM = calculateDistance(line[i - 1], line[i])
    if (distanceM < best.besideM) best = { besideM: distanceM, alongM: passedM + t * lengthM }
    passedM += lengthM
  }
  return best
}

/** How far an object lies behind `end`, for somebody who comes to it from `before`; negative in front of it. */
function beyondM(at: LonLat, before: LonLat, end: LonLat): number {
  const kx = Math.cos((end[1] * Math.PI) / 180)
  const [dx, dy] = [(end[0] - before[0]) * kx, end[1] - before[1]], length = Math.hypot(dx, dy)
  return length ? (((at[0] - end[0]) * kx * dx + (at[1] - end[1]) * dy) / length) * METRES_PER_DEGREE : 0
}

/**
 * What is wrong with the place of one object: the first thing only, because "400 m beside the
 * track" and "1 km after the turning point" are repaired by one move. The leg is the one the
 * answer sheet prints, so the two never speak of different turning points.
 */
function placeBreach({ id, at }: Sought, { waypoints, match }: CourseMatcher, ulClass: UlClass): LaaObjectBreach | null {
  const found = match([{ id, lng: at[0], lat: at[1] }])[id]
  const index = found ? matchedLegIndex(found, waypoints) : -1
  const [from, to] = [waypoints[index], waypoints[index + 1]]
  // No leg within 50 km, or a course nobody can measure: there is nothing to compare with.
  if (!from || !to) return null
  const line = from.trackToNext ?? [from.coord, to.coord]
  const { besideM, alongM } = besideLine(at, line)
  const valueM = asMeasured(besideM)
  if (valueM > LAA.falseBeyondM) return ulClass === 'B' ? { rule: 'falseObject', article: '2.8.7(f)(8)', id, why: 'far', valueM } : null
  const outsideM = asMeasured(Math.max(
    index === 0 ? beyondM(at, line[1], line[0]) : 0,
    index === waypoints.length - 2 ? beyondM(at, line[line.length - 2], line[line.length - 1]) : 0,
  ))
  // Only when the end is the nearest place of the leg: a winding leg can pass behind its own start.
  const isAtEnd = alongM === 0 || Math.abs(calculateDistance(at, line[line.length - 1]) - besideM) < 1
  if (outsideM > 0 && isAtEnd) return { rule: 'outsideCourse', article: '2.10.2(a)', id, valueM: outsideM }
  if (valueM > LAA.besideMaxM) return { rule: 'farFromAxis', article: '2.8.7(a)(b)', id, valueM, limitM: LAA.besideMaxM }
  const afterM = asMeasured(alongM)
  // The start is no turning point: an object may lie right behind it.
  return index > 0 && afterM < LAA.afterPointM
    ? { rule: 'soonAfterPoint', article: '2.8.7(a)(b)', id, from: from.name, valueM: afterM, limitM: LAA.afterPointM }
    : null
}

/** What is wrong with one object that is looked for. */
function soughtBreach(object: Sought, course: CourseMatcher, ulClass: UlClass): LaaObjectBreach | null {
  const { id, at, sign } = object
  // A sign of another catalogue is a false one wherever it stands; class A may have it.
  if (sign && !isLaaSign(sign)) return ulClass === 'B' ? { rule: 'falseObject', article: '2.8.7(f)(8)', id, why: 'notInCatalogue' } : null
  const point = sign && pointAt(at, course.waypoints)
  return point ? { rule: 'symbolAtPoint', article: '2.8.7(e)', id, point: point.name } : placeBreach(object, course, ulClass)
}

/** The letters: each marks a turning point, and Z never comes with N, which is a Z turned over. */
function letterBreaches(letters: readonly GroundMarker[], waypoints: readonly RouteWaypoint[]): LaaObjectBreach[] {
  const away = letters.flatMap(({ id, lng, lat }): LaaObjectBreach[] => {
    if (!waypoints.length || pointAt([lng, lat], waypoints)) return []
    const valueM = Math.min(...waypoints.map(({ coord }) => between([lng, lat], coord)))
    return [{ rule: 'letterAway', article: '2.8.7(e)', id, valueM, limitM: LAA.besideMaxM }]
  })
  const ofType = (type: GroundMarker['type']) => letters.filter((letter) => letter.type === type).map(({ id }) => id)
  const [z, n] = [ofType('LETTER_Z'), ofType('LETTER_N')]
  return z.length && n.length ? [...away, { rule: 'lettersZN', article: '2.8.7(e)', ids: [...z, ...n] }] : away
}

/** How many objects there are and how near to each other, which only class B (and C) limits. */
function numberBreaches(objects: readonly Sought[]): LaaObjectBreach[] {
  const { objectsMax, signsMax, apartMinM } = LAA_B, signs = objects.filter(({ sign }) => sign).length
  return [
    ...(objects.length > objectsMax ? [{ rule: 'objectsMax', article: '2.8.7(f)(6)', value: objects.length, limit: objectsMax } as const] : []),
    ...(signs > signsMax ? [{ rule: 'signsMax', article: '2.8.7(f)(6)', value: signs, limit: signsMax } as const] : []),
    ...objects.flatMap((one, i) => objects.slice(i + 1).flatMap((other): LaaObjectBreach[] => {
      const valueM = between(one.at, other.at)
      return valueM < apartMinM ? [{ rule: 'apartMin', article: '2.8.7(f)(7)', ids: [one.id, other.id], valueM, limitM: apartMinM }] : []
    })),
  ]
}

/**
 * Everything in which the photos and signs do not keep the rules of a class: first object by
 * object, then the letters, then the numbers of class B. `course` is the one the answer sheet
 * is made from (`buildCourseMatcher`). Without a course only what does not need it is checked.
 */
export function laaObjectBreaches(
  { course, photos, signs, ulClass = DEFAULT_UL_CLASS }:
  { course: CourseMatcher; photos: readonly PhotoMarker[]; signs: readonly GroundMarker[]; ulClass?: UlClass },
): LaaObjectBreach[] {
  const objects: Sought[] = [
    ...photos.filter(isSought).map(({ id, lng, lat }) => ({ id, at: [lng, lat] as LonLat, sign: null })),
    ...signs.filter(({ type }) => !isLaaLetter(type)).map(({ id, lng, lat, type }) => ({ id, at: [lng, lat] as LonLat, sign: type })),
  ]
  return [
    ...objects.flatMap((object) => soughtBreach(object, course, ulClass) ?? []),
    ...letterBreaches(signs.filter(({ type }) => isLaaLetter(type)), course.waypoints),
    ...(ulClass === 'B' ? numberBreaches(objects) : []),
  ]
}
