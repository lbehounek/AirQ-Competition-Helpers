// Which turning point a turning-point photo is filed under, read from its name.
//
// WHY the name and not the position: some of these photos are false on purpose,
// so where they were taken says nothing about the point they are shown for (see
// docs/RALLY_TP_PHOTOS.md). The name ("tp4.JPG") is the claim the crew checks.
//
// WHY so strict: a wrong answer here puts a photo on the wrong printed sheet
// without a word. No answer is safe: the map then says that the photo has to be
// sorted by hand. So a name counts only when it says one point and nothing else
// that could be another.

import { photoNameAsStored } from '@airq/shared-discipline'

/** File endings of photos. "TP 4.5" must not lose its ".5", hence a list. */
const IMAGE_EXTENSION = /(\.(jpe?g|png|heic|heif|webp|tiff?|gif|bmp))+$/i
/** The number a system adds to a second file of the same name: "TP4 (2)". */
const COPY_NUMBER = /(\s*\(\d+\))+$/

/** Words that name a point of the route. After the first one they make the name ambiguous. */
const POINT_WORDS = new Set(['sp', 'fp', 'tp', 'cp'])

/** The name in lower case, split into words and numbers; "TP 04" and "tp4" give the same list. */
function tokens(name: string): string[] {
  return (name.normalize('NFC').toLowerCase().match(/\p{L}+|\p{N}+/gu) ?? [])
    .map(token => token.replace(/^0+(?=\p{N})/u, ''))
}

/**
 * The start of a name that identifies a point, and what follows it: "TP 4 church"
 * gives `tp 4` and " church". Letters with a number, or SP / FP alone. The rest
 * must be separated ("TP4a" and "SPojka" are other words), otherwise null.
 */
function splitPoint(name: string): { point: string; rest: string } | null {
  const match = name.normalize('NFC').match(/^\s*(?:(\p{L}+)[\s_-]*(\p{N}+)|(SP|FP))(?![\p{L}\p{N}])(.*)$/iu)
  if (!match) return null
  const [, letters, number, startOrFinish, rest] = match
  return { point: tokens(startOrFinish ?? `${letters} ${number}`).join(' '), rest }
}

/**
 * The label the editor should print for each waypoint, in the order of the route, or
 * undefined where nothing certain can be said. The waypoint's own number decides: `TP 4`
 * is TP4, and on a route that has no TP `CP 4` is too.
 *
 * Never the order: a start named otherwise or a mistyped point is not among the waypoints
 * at all, and counting then shifted every label behind it, so the question before the PDF
 * called a right sheet wrong (review of 2026-12-30). Two points of one number ("CP 1 A",
 * "CP 1 B") have no label either.
 *
 * On a CP route that also ends the numbering: behind CP 1 A and CP 1 B the right sheet
 * prints CP 2 as TP3, so its number says nothing about the label. On a TP route the numbers
 * behind keep their label, because a photo of TP 3 printed as TP4 is worth the question.
 */
export function waypointLabels(waypointNames: readonly string[]): (string | undefined)[] {
  const points = waypointNames.map(name => splitPoint(name)?.point ?? '')
  const numbered = points.some(point => /^tp \d+$/.test(point)) ? 'tp ' : 'cp '
  const labels = points.map(point => {
    if (point === 'sp' || point === 'fp') return point.toUpperCase()
    const number = point.startsWith(numbered) ? point.slice(numbered.length) : ''
    return /^\d+$/.test(number) ? `TP${number}` : undefined
  })
  const isShared = (label: string | undefined) => labels.filter(other => other === label).length > 1
  const numberOf = (label: string | undefined) => (label?.startsWith('TP') ? Number(label.slice(2)) : 0)
  // The lowest shared number of a CP route; Infinity when there is none, and on a TP route.
  const numbersEnd = numbered === 'cp '
    ? Math.min(...labels.filter(label => numberOf(label) > 0 && isShared(label)).map(numberOf))
    : Infinity
  return labels.map(label => (isShared(label) || numberOf(label) > numbersEnd ? undefined : label))
}

/**
 * Index in `waypointNames` of the point `photoName` is filed under, or null when
 * the name does not say it.
 *
 * Accepted, whatever the case, spaces, hyphens, underscores and leading zeros:
 * - the waypoint's whole name: `tp4.jpg` for "TP 4", `cp 1 a.jpg` for "CP 1 A";
 * - that name with the number of a copy, `TP4 (2).jpg`;
 * - that name with a separated description without digits, `TP 4 - church.jpg`.
 *
 * Not accepted: any other letters (`TP4` on a course that has only "CP 4"), a
 * second number, letter or point (`TP 4-5`, `TP4_2`, `TP4 b`, `SP and FP`), and a
 * name that two waypoints share.
 *
 * With `laaWords` (ultralight flying) also `ob4.jpg` for "TP 4", `vbt.jpg` for "SP" and
 * `kbt.jpg` for "FP". Never without: elsewhere such a name says nothing certain.
 */
export function filedWaypointIndex(photoName: string, waypointNames: readonly string[], laaWords = false): number | null {
  const name = (laaWords ? photoNameAsStored(photoName) : photoName).trim().replace(IMAGE_EXTENSION, '').replace(COPY_NUMBER, '')
  const only = (matches: number[]): number | null => (matches.length === 1 ? matches[0] : null)
  const indexesWhere = (test: (waypointName: string) => boolean): number[] =>
    waypointNames.flatMap((waypointName, i) => (test(waypointName) ? [i] : []))

  const whole = tokens(name).join(' ')
  if (!whole) return null
  const exact = indexesWhere(waypointName => tokens(waypointName).join(' ') === whole)
  if (exact.length > 0) return only(exact)

  const photo = splitPoint(name)
  if (!photo) return null
  // A single letter can be a point of its own ("CP 1 B"), not a description.
  const saysMore = (token: string) => token.length === 1 || /\p{N}/u.test(token) || POINT_WORDS.has(token)
  if (tokens(photo.rest).some(saysMore)) return null
  // The waypoint can carry a description too ("TP 6 (scenic)"), so only the
  // point itself is compared.
  return only(indexesWhere(waypointName => splitPoint(waypointName)?.point === photo.point))
}
