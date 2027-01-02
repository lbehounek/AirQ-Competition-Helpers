// What the names a person wrote (of photos, of printed sheets) mean after the points of
// the course were renumbered. Only names are read here, never where a photo was taken:
// for a turning-point photo that would give the answer away (docs/RALLY_TP_PHOTOS.md).

import { photoNameAsStored } from '@airq/shared-discipline'
import { filedWaypointIndex, waypointLabels } from '../setSplit/filedWaypoint'
import { noGpsPhotoDisplayName, photoMarkerDisplayName, type NoGpsPhoto, type PhotoMarker } from '../types/markers'

/**
 * The points of a course by name, in the order of flight. `keys` say which points of two
 * courses are the same one: equal keys mean the same point, whatever its name.
 */
export type NamedPoints = {
  readonly names: readonly string[]
  readonly keys: readonly string[]
  /** People may write VBT, OB 4 and KBT for these points, see `filedWaypointIndex`. */
  readonly laaWords?: boolean
}

/** A photo whose name said one point of the old course and does not say it in the new one. */
export type PhotoNameChange = {
  photoId: string
  /** The name of the photo as it is shown now. */
  from: string
  /** The point it was filed under, by its old name. */
  point: string
  /** The point the name would mean in the new course; null when it means none. */
  now: string | null
  /** The name that keeps the photo with its point; null when the point is gone or no such name can be made. */
  to: string | null
}

/** A printed title that names a point which is called otherwise now. */
export type TitleChange = {
  title: string
  /** The point as the title writes it, "TP5". */
  mention: string
  /** The name of that point in the new course; null when it is gone. */
  now: string | null
}

/** Where a point of the old course is in the new one, -1 when it is gone. */
const placeNow = (before: NamedPoints, after: NamedPoints, index: number) => after.keys.indexOf(before.keys[index])

/** The point at the beginning of a photo name: the space before it, the letters, what is between, the digits. */
const LEADING_POINT = /^(\s*)(?:(\p{L}+)([\s_-]*)(\p{N}+)|SP|FP)(?![\p{L}\p{N}])/iu
/** The same of a turning point, which always has a number. */
const NUMBERED = /^(\p{L}+[\s_-]*)(\p{N}+)/u

/**
 * `photoName` with the point at its beginning replaced by `pointName`. Only the number
 * changes where both have one, so "tp4.JPG" becomes "tp5.JPG" and "TP 04 - church" stays
 * as carefully written as it was.
 */
function withPoint(photoName: string, pointName: string): string {
  const numbered = NUMBERED.exec(pointName)
  return photoName.replace(LEADING_POINT, (_whole, space: string, letters?: string, between?: string, digits?: string) => {
    if (!numbered) return `${space}${pointName}`
    if (letters === undefined || digits === undefined) return `${space}${numbered[0]}`
    const width = digits.startsWith('0') ? digits.length : 0
    return `${space}${letters}${between}${numbered[2].replace(/^0+(?=\d)/, '').padStart(width, '0')}`
  })
}

/**
 * The photos whose names mean something else in the new course. Photos of the track and
 * rejected ones are left out: nothing is decided by their names. So are markers without a
 * photo, which nobody files.
 *
 * A new name is offered only when reading it gives that point again, so accepting all of
 * them keeps every photo with its point.
 */
export function photoNameChanges(
  photos: readonly PhotoMarker[], noGpsPhotos: readonly NoGpsPhoto[], before: NamedPoints, after: NamedPoints,
): PhotoNameChange[] {
  const named = [
    ...photos.flatMap(m => (m.photoId && m.flag !== 'pick-track' && m.flag !== 'reject' ? [{ photoId: m.photoId, from: photoMarkerDisplayName(m) }] : [])),
    ...noGpsPhotos.map(p => ({ photoId: p.photoId, from: noGpsPhotoDisplayName(p) })),
  ]
  return named.flatMap(({ photoId, from }): PhotoNameChange[] => {
    const was = filedWaypointIndex(from, before.names, before.laaWords)
    if (was === null) return []
    const now = filedWaypointIndex(from, after.names, after.laaWords)
    const wanted = placeNow(before, after, was)
    if (now === wanted) return []
    const offered = wanted < 0 ? null : withPoint(from, after.names[wanted])
    return [{
      photoId, from,
      point: before.names[was],
      now: now === null ? null : after.names[now],
      to: offered !== null && filedWaypointIndex(offered, after.names, after.laaWords) === wanted ? offered : null,
    }]
  })
}

/** The new names as a patch by photo, for `commitRoute`. They have to be applied at once: tp4 → tp5 and tp5 → tp6. */
export const renamePatch = (changes: readonly PhotoNameChange[]): Record<string, { from: string; to: string }> =>
  Object.fromEntries(changes.flatMap(({ photoId, from, to }) => (to === null ? [] : [[photoId, { from, to }]])))

/** Points named inside a title: "SP - TP3", "CP 5 – FP". SP and FP are left out, they always mean the ends. */
const MENTIONS = /(?<![\p{L}\p{N}])(?:TP|CP)[\s_-]*\d+(?![\p{L}\p{N}])/giu
/** The same where turning points are also called OB. */
const LAA_MENTIONS = /(?<![\p{L}\p{N}])(?:TP|CP|OB)[\s_-]*\d+(?![\p{L}\p{N}])/giu

/**
 * The point a title means, or null where that is not certain. By its name, or by the label
 * the editor prints for it: there the points of a course with CP names are TP1, TP2 as well.
 */
function mentionedPoint(written: string, { names, laaWords }: NamedPoints): number | null {
  const mention = laaWords ? photoNameAsStored(written) : written
  const byName = filedWaypointIndex(mention, names)
  if (byName !== null) return byName
  const label = `TP${Number(/\d+/.exec(mention)?.[0])}`
  const byLabel = /^tp/i.test(mention) ? waypointLabels(names).indexOf(label) : -1
  return byLabel < 0 ? null : byLabel
}

/** The titles that name a point which has another name now, or none; one entry for each such point in them. */
export function titleChanges(titles: readonly string[], before: NamedPoints, after: NamedPoints): TitleChange[] {
  return titles.flatMap(title => (title.match(before.laaWords ? LAA_MENTIONS : MENTIONS) ?? []).flatMap((mention): TitleChange[] => {
    const was = mentionedPoint(mention, before)
    if (was === null) return []
    const wanted = placeNow(before, after, was)
    if (wanted >= 0 && mentionedPoint(mention, after) === wanted) return []
    return [{ title, mention, now: wanted < 0 ? null : after.names[wanted] }]
  }))
}
