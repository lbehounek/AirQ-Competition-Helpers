// What a changed or replaced course means for the work already done with the old one:
// corridors, placed photos and signs, the split into sets, names. The user reads it before
// the change applies. Pure, so it can be asked twice and the two answers compared.
//
// Photos never move here and none is dropped. Nothing is said about where a turning-point
// photo was taken, because some of them are false on purpose (docs/RALLY_TP_PHOTOS.md).

import { distancesIn } from '../answerSheet/answerSheet'
import { buildCourseMatcher, type CourseMatcher, type StoredCourse } from '../corridors/courseMatcher'
import { extractEndName, extractStartName } from '../corridors/extractStartName'
import { isMeasurablePhoto } from '../corridors/measurableMarkers'
import { isBesideLeg, legKey, matchedLegIndex, type CorridorMatch } from '../corridors/matchPoints'
import { distanceToPolylineM } from '../corridors/polylineDistance'
import type { DisciplineConfig } from '../corridors/preciseCorridor'
import { heldLabel } from '../photoLabels/photoLabels'
import { listRouteTpOptions, partitionPicksByRouteTP, type SetKey } from '../setSplit/partitionPicksBySet'
import type { GroundMarker, NoGpsPhoto, PhotoMarker } from '../types/markers'
import { photoNameChanges, renamePatch, titleChanges, type NamedPoints, type PhotoNameChange, type TitleChange } from './namedPoints'

/**
 * What is needed of the drawing a course was made from: a `CourseDrawing` of
 * shared-route-network fits as it is. Its points are the waypoints, one for one.
 */
export type DrawnCourse = {
  readonly points: readonly { readonly id: string }[]
  readonly legs: readonly { readonly scenic: boolean; readonly line: readonly (readonly [number, number])[] }[]
}

/** One of the two courses. `drawing` is null for a course from a file nobody has opened for drawing. */
export type ComparedCourse = { route: StoredCourse; drawing: DrawnCourse | null }

export type CourseComparison = {
  before: ComparedCourse
  after: ComparedCourse
  /** The rules of the competition; the same for both courses. */
  rules: DisciplineConfig
  photos: readonly PhotoMarker[]
  /** Photos without a position. Only their names matter. */
  noGpsPhotos?: readonly NoGpsPhoto[]
  signs?: readonly GroundMarker[]
  /** The stored name of the point set 2 starts at. Under precision nothing uses it, but it goes along with its point. */
  setBreak?: string | null
  /** The titles of the printed sheets, as the editor stores them. */
  sheetTitles?: readonly string[]
  /** Whether the names in `photoNames` will be changed together with the course; decides `otherSet`. */
  renamePhotos?: boolean
}

/** A leg by the names of its points in the NEW course. */
export type LegName = { from: string; to: string }
/** A photo (by the id of its marker) or a sign. */
export type Placed = { kind: 'photo' | 'sign'; id: string }

export type CourseChanges = {
  /** Corridors of legs the user did not touch. What he changed himself he knows about. */
  corridors: { gained: LegName[]; lost: LegName[]; moved: LegName[] }
  /** Points with another name, in the order of flight. */
  renumbered: { from: string; to: string }[]
  /** Belongs to a leg that starts in another point; `from` and `to` name it, each by its own course. Null for no leg. */
  otherLeg: (Placed & { from: string | null; to: string | null })[]
  /**
   * Was within the corridor width of its leg and is not any more. `leg` is the one it belongs to
   * then, by the names of the new course, null for none. Also photos nobody has chosen yet:
   * most photos have no letter while the course is being changed, and those that fell out of the
   * corridor were not mentioned at all (2026-12-31).
   */
  outside: (Placed & { leg: LegName | null })[]
  /** Another distance in the answer sheet, in the unit of the rules, as printed; null for an empty cell. */
  distances: (Placed & { from: number | null; to: number | null })[]
  /** Goes to another set; null when it is left to the editor. Empty while `lostSetBreak` is set. */
  otherSet: { id: string; photoId: string; from: SetKey | null; to: SetKey | null }[]
  photoNames: PhotoNameChange[]
  titles: TitleChange[]
  /**
   * The point set 2 starts at in the new course: the same point, under its new name. Null for no
   * split, and also for a name that said no point of the old course; that one has to be dropped,
   * or it may name a point of the new one.
   */
  setBreak: string | null
  /** The old name of the point set 2 started at, when a set can no longer start there; otherwise null. */
  lostSetBreak: string | null
}

/**
 * How far a corridor border may shift on a leg nobody touched before it counts as moved.
 * The first change of a course from a file makes its legs declared, and their corridors then
 * begin a mile from the point itself, no longer from the nearest vertex of the file. In
 * the course files of the repository that is up to 71 m (2026-12-30).
 */
const CORRIDOR_MOVED_M = 100

type Side = NamedPoints & { matcher: CourseMatcher; drawing: DrawnCourse | null }

/** Both courses with their points paired: by the ids of the drawings when they have any in common, else by name. */
function sidesOf({ before, after, rules }: CourseComparison): [Side, Side] {
  const [old, now] = [before, after].map(({ route, drawing }) => {
    const matcher = buildCourseMatcher(route, rules)
    const names = matcher.waypoints.map(w => w.name)
    // A drawing of another course than this one says nothing about its points.
    return { matcher, names, laaWords: rules.laaWords, drawing: drawing?.points.length === names.length ? drawing : null }
  })
  const ids = ({ drawing }: { drawing: DrawnCourse | null }) => drawing?.points.map(({ id }) => id) ?? []
  if (ids(old).some(id => ids(now).includes(id))) return [{ ...old, keys: ids(old) }, { ...now, keys: ids(now) }]
  // Two courses that share no point, such as a file corrected in another program: the
  // points of the same name are meant to be the same. A repeated name counts in its order.
  const byName = (names: string[]) => names.map((name, i) => `${name} ${names.slice(0, i).filter(other => other === name).length}`)
  return [{ ...old, drawing: null, keys: byName(old.names) }, { ...now, drawing: null, keys: byName(now.names) }]
}

/** The outline of the corridor of leg `index`, or null when it has none. */
function corridorOf({ matcher, names }: Side, index: number): [number, number][] | null {
  const key = legKey(names[index], names[index + 1])
  return matcher.corridors.find(({ name }) => legKey(extractStartName(name), extractEndName(name)) === key)?.ring ?? null
}

/** Whether two outlines lie on each other up to `CORRIDOR_MOVED_M`. */
function isSameOutline(a: [number, number][], b: [number, number][]): boolean {
  const liesOn = (places: [number, number][], line: [number, number][]) =>
    places.every(place => distanceToPolylineM(place, line) <= CORRIDOR_MOVED_M)
  return JSON.stringify(a) === JSON.stringify(b) || (liesOn(a, b) && liesOn(b, a))
}

/** Whether the user drew the leg otherwise: another line, or the corridor switched on or off. */
function isRedrawn(old: Side, was: number, now: Side, index: number): boolean {
  if (!old.drawing || !now.drawing) return false
  const [a, b] = [old.drawing.legs[was], now.drawing.legs[index]]
  return a.scenic !== b.scenic || JSON.stringify(a.line) !== JSON.stringify(b.line)
}

function corridorChanges(old: Side, now: Side): CourseChanges['corridors'] {
  const changes: CourseChanges['corridors'] = { gained: [], lost: [], moved: [] }
  now.names.slice(1).forEach((to, index) => {
    const was = old.keys.indexOf(now.keys[index])
    // A leg between two points that were not neighbours is a new one.
    if (was < 0 || old.keys[was + 1] !== now.keys[index + 1] || isRedrawn(old, was, now, index)) return
    const [before, after] = [corridorOf(old, was), corridorOf(now, index)]
    const leg = { from: now.names[index], to }
    if (!before && after) changes.gained.push(leg)
    else if (before && !after) changes.lost.push(leg)
    else if (before && after && !isSameOutline(before, after)) changes.moved.push(leg)
  })
  return changes
}

/** `isChosen`: for the competition, not only a candidate. `isPrinted`: with a line in the answer sheet. */
type Point = Placed & { lng: number; lat: number; isChosen: boolean; isPrinted: boolean }

/** The leg, the corridor and the printed distance of every photo and sign of one kind, in both courses. */
function placedChanges(points: readonly Point[], old: Side, now: Side, { unit }: DisciplineConfig): Pick<CourseChanges, 'otherLeg' | 'outside' | 'distances'> {
  const [was, is] = [old, now].map(({ matcher: { match, waypoints }, names, keys }) => {
    const matches: Record<string, CorridorMatch | null> = match(points)
    const distances = distancesIn(points, matches, unit)
    return (point: Point) => {
      const found = matches[point.id]
      const leg = found ? matchedLegIndex(found, waypoints) : -1
      return {
        key: keys[leg] ?? null, name: names[leg] ?? null, next: names[leg + 1], distance: distances[point.id],
        isInside: leg >= 0 && isBesideLeg([point.lng, point.lat], waypoints, leg),
      }
    }
  })
  const changes: Pick<CourseChanges, 'otherLeg' | 'outside' | 'distances'> = { otherLeg: [], outside: [], distances: [] }
  for (const point of points) {
    const [before, after] = [was(point), is(point)]
    const { kind, id } = point
    if (point.isChosen && before.key !== after.key) changes.otherLeg.push({ kind, id, from: before.name, to: after.name })
    if (before.isInside && !after.isInside) changes.outside.push({ kind, id, leg: after.name === null ? null : { from: after.name, to: after.next } })
    if (point.isPrinted && before.distance !== after.distance) changes.distances.push({ kind, id, from: before.distance, to: after.distance })
  }
  return changes
}

/** Where set 2 starts in the new course; `lost` is the old name when that point is gone, or is now the start or the finish. */
function setBreakNow(setBreak: string | null | undefined, old: Side, now: Side): { name: string | null; lost: string | null } {
  if (!setBreak || !listRouteTpOptions(old.matcher.waypoints).some(({ name }) => name === setBreak)) return { name: null, lost: null }
  const name = now.names[now.keys.indexOf(old.keys[old.names.indexOf(setBreak)])]
  const canStart = listRouteTpOptions(now.matcher.waypoints).some(option => option.name === name)
  return canStart ? { name, lost: null } : { name: null, lost: setBreak }
}

/** The photos that go to another set, turning-point ones by the name they will have. */
function setChanges(
  photos: readonly PhotoMarker[], old: Side, now: Side, before: string | null | undefined, after: string | null, names: ReturnType<typeof renamePatch>,
): CourseChanges['otherSet'] {
  if (!after) return []
  const measured = photos.filter(m => isMeasurablePhoto(m.flag))
  const setsOf = ({ matcher }: Side, markers: readonly PhotoMarker[], name: string | null | undefined) =>
    partitionPicksByRouteTP(markers, matcher.waypoints, name, matcher.match(measured))
  const was = setsOf(old, photos, before)
  const is = setsOf(now, photos.map(m => {
    const renamed = m.photoId ? names[m.photoId] : undefined
    return renamed ? { ...m, displayName: renamed.to } : m
  }), after)
  return photos.flatMap(({ id, photoId }) => {
    if (!photoId) return []
    const [from, to] = [was.get(photoId) ?? null, is.get(photoId) ?? null]
    return from === to ? [] : [{ id, photoId, from, to }]
  })
}

/**
 * Everything the user has to know before `after` takes the place of `before`.
 *
 * Track photos count once they are chosen for the track or hold a letter. The others are only
 * candidates: of them it is said when they fall out of the corridor, nothing else. The printed
 * distance concerns those with a letter, and all signs. A rejected photo counts for nothing.
 */
export function compareCourses(input: CourseComparison): CourseChanges {
  const { photos, noGpsPhotos = [], signs = [], setBreak, sheetTitles = [], renamePhotos = false } = input
  const [old, now] = sidesOf(input)
  const measured = photos.filter(({ flag }) => isMeasurablePhoto(flag) && flag !== 'reject').map((m): Point => {
    const isPrinted = heldLabel(m) !== undefined
    return { kind: 'photo', id: m.id, lng: m.lng, lat: m.lat, isPrinted, isChosen: isPrinted || m.flag === 'pick-track' }
  })
  // One after the other: a photo and a sign could have the same id.
  const placed = [
    placedChanges(measured, old, now, input.rules),
    placedChanges(signs.map(({ id, lng, lat }) => ({ kind: 'sign', id, lng, lat, isChosen: true, isPrinted: true })), old, now, input.rules),
  ]
  const photoNames = photoNameChanges(photos, noGpsPhotos, old, now)
  const start = setBreakNow(setBreak, old, now)
  return {
    corridors: corridorChanges(old, now),
    renumbered: old.names.flatMap((from, i) => {
      const to = now.names[now.keys.indexOf(old.keys[i])]
      return to === undefined || to === from ? [] : [{ from, to }]
    }),
    otherLeg: placed.flatMap(({ otherLeg }) => otherLeg),
    outside: placed.flatMap(({ outside }) => outside),
    distances: placed.flatMap(({ distances }) => distances),
    otherSet: setChanges(photos, old, now, setBreak, start.name, renamePhotos ? renamePatch(photoNames) : {}),
    photoNames,
    titles: titleChanges(sheetTitles, old, now),
    setBreak: start.name,
    lostSetBreak: start.lost,
  }
}

/** Whether there is anything to tell the user. */
export const hasCourseChanges = ({ corridors, setBreak: _name, lostSetBreak, ...lists }: CourseChanges): boolean =>
  lostSetBreak !== null || [...Object.values(corridors), ...Object.values(lists)].some(list => list.length > 0)
