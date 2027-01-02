import { heldLabel, photoMarkerDisplayName, type CourseChanges, type GroundMarker, type LegName, type PhotoMarker, type Placed } from '@airq/shared-route-core'
import type { ShellLocale } from '@airq/shared-shell/texts'
import type { CourseQuestion } from './courseQuestion'

type Translate = (key: string, params?: Record<string, string | number>) => string

/** What a line is about; decides its icon. */
export type ChangeKind = 'work' | 'file' | 'corridor' | 'points' | 'leg' | 'outside' | 'distance' | 'set' | 'name' | 'title' | 'split'
export interface ChangeLine { kind: ChangeKind; text: string }

/** More legs than this are written together in one line. */
const MAX_LEG_LINES = 3
/** So many photos are named; the rest is counted. */
const MAX_NAMES = 12

/** `text` under `key` in the form for `count`: Czech has one for 1, one for 2 to 4, and one for the rest. */
function counted(t: Translate, locale: ShellLocale, key: string, count: number, params: Record<string, string> = {}): string {
  const form = new Intl.PluralRules(locale === 'cz' ? 'cs' : 'en').select(count)
  return t(`course.change.${key}.${form}`, { ...params, count })
}

/** Names in a row, a long list cut short. */
export function listed(t: Translate, names: readonly string[]): string {
  const rest = names.length - MAX_NAMES
  return [...names.slice(0, MAX_NAMES), ...(rest > 0 ? [t('course.question.more', { count: rest })] : [])].join(', ')
}

/** Shows a stored name of a point as the competition reads it (VBT, OB 2 for the ultralights in Czech). */
type PointName = (stored: string) => string

/** A leg as the drawing and the list of legs write it. */
const legNameWith = (pointName: PointName) => ({ from, to }: LegName) => `${pointName(from)} → ${pointName(to)}`

/** Lines about the corridors of legs that nobody touched. */
function corridorLines(t: Translate, { gained, lost, moved }: CourseChanges['corridors'], legName: (leg: LegName) => string): string[] {
  const about = (legs: readonly LegName[], one: string, many: string) => (legs.length > MAX_LEG_LINES
    ? [t(`course.change.${many}`, { legs: listed(t, legs.map(legName)) })]
    : legs.map(leg => t(`course.change.${one}`, { leg: legName(leg) })))
  return [
    ...about(lost, 'corridorLost', 'corridorsLost'),
    ...about(gained, 'corridorGained', 'corridorsGained'),
    ...about(moved, 'corridorMoved', 'corridorsMoved'),
  ]
}

/** The number at the end of a point name, null for a name without one ("FP"). */
const numberOf = (name: string): number | null => {
  const digits = /\d+$/.exec(name.trim())
  return digits ? Number(digits[0]) : null
}

/** "TP 4 to TP 8 are now TP 5 to TP 9": points in a row that all shifted alike go into one line. */
function renumberedLines(t: Translate, renumbered: CourseChanges['renumbered'], pointName: PointName): string[] {
  const runs: CourseChanges['renumbered'][] = []
  for (const point of renumbered) {
    const last = runs.at(-1)?.at(-1)
    const follows = last !== undefined && ([['from', last.from, point.from], ['to', last.to, point.to]] as const).every(([, a, b]) => {
      const [x, y] = [numberOf(a), numberOf(b)]
      return x !== null && y === x + 1
    })
    if (follows) runs.at(-1)!.push(point)
    else runs.push([point])
  }
  return runs.map(run => (run.length === 1
    ? t('course.change.renamedPoint', { from: pointName(run[0].from), to: pointName(run[0].to) })
    : t('course.change.renamedPoints', { from: pointName(run[0].from), last: pointName(run.at(-1)!.from), to: pointName(run[0].to), lastTo: pointName(run.at(-1)!.to) })))
}

/** How often each text is there, in the order of the first one: "TP 6 → TP 7 (2)". */
function tallied(texts: readonly string[]): string[] {
  const counts = new Map<string, number>()
  for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1)
  return [...counts].map(([text, count]) => (count > 1 ? `${text} (${count})` : text))
}

/**
 * The question as the lines the user reads, all of them about what WILL be: nothing has
 * happened yet, and he may still say no. `photos` and `signs` are those on the map, for their
 * letters and names. `otherSet` is given apart because it depends on whether they are renamed.
 */
export function courseChangeLines(
  t: Translate, locale: ShellLocale, { replaces, fileLoss, changes }: CourseQuestion,
  otherSet: CourseChanges['otherSet'], photos: readonly PhotoMarker[], signs: readonly GroundMarker[],
  pointName: PointName = (stored) => stored,
): ChangeLine[] {
  const legName = legNameWith(pointName)
  const lines = (kind: ChangeKind, texts: readonly string[]): ChangeLine[] => texts.map(text => ({ kind, text }))
  const letterOf = (id: string) => {
    const photo = photos.find(m => m.id === id)
    return photo && heldLabel(photo)
  }
  const nameOf = (id: string): string => {
    const photo = photos.find(m => m.id === id)
    return letterOf(id) ?? (photo ? photoMarkerDisplayName(photo) : '')
  }
  const sorted = (names: readonly string[]) => [...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const signNames = (all: readonly Placed[]) => sorted(all.map(({ id }) => {
    const sign = signs.find(one => one.id === id)
    return sign ? t(`groundTypes.${sign.type}`) : ''
  }))
  /** Photos and signs apart, each with a list of which they are. */
  const placed = <T extends Placed>(kind: ChangeKind, key: string, all: readonly T[], listPhotos = (some: readonly T[]) => listed(t, sorted(some.map(({ id }) => nameOf(id))))): ChangeLine[] => {
    const [ofPhotos, ofSigns] = (['photo', 'sign'] as const).map(what => all.filter(one => one.kind === what))
    return lines(kind, [
      ...(ofPhotos.length > 0 ? [counted(t, locale, `${key}Photos`, ofPhotos.length, { list: listPhotos(ofPhotos) })] : []),
      ...(ofSigns.length > 0 ? [counted(t, locale, `${key}Signs`, ofSigns.length, { list: listed(t, tallied(signNames(ofSigns))) })] : []),
    ])
  }
  /**
   * Photos that will be outside the corridor: by their letters, those without one by the leg
   * where the user finds them. Their file names say nothing on the map.
   */
  const outsidePhotos = (all: Readonly<CourseChanges['outside']>): string => {
    const letters = sorted(all.flatMap(({ id }) => letterOf(id) ?? [])), others = all.filter(({ id }) => !letterOf(id))
    const legs = tallied(others.flatMap(({ leg }) => (leg ? [legName(leg)] : []))), isFar = others.some(({ leg }) => !leg)
    return [
      ...(letters.length > 0 ? [listed(t, letters)] : []),
      ...(legs.length > 0 ? [t(`course.change.${legs.length > 1 ? 'noLabelLegs' : 'noLabelLeg'}`, { legs: listed(t, legs) })] : []),
      ...(isFar ? [t('course.change.noLabelFar')] : []),
    ].join('; ')
  }
  const toSet = (key: string, to: string | null) => {
    const names = otherSet.filter(photo => photo.to === to).map(({ id }) => nameOf(id))
    return names.length > 0 ? [counted(t, locale, key, names.length, { list: listed(t, sorted(names)) })] : []
  }
  return [
    ...lines('work', [
      ...(replaces.drawing ? [t('course.change.drawingLost')] : []),
      ...(replaces.draft ? [t('course.change.draftLost')] : []),
    ]),
    ...lines('file', fileLoss ? [
      ...(fileLoss.lines > 0 ? [counted(t, locale, 'fileLines', fileLoss.lines)] : []),
      t('course.change.fileStyles'),
    ] : []),
    ...(changes ? [
      ...lines('split', changes.lostSetBreak !== null ? [t('course.change.splitLost', { name: pointName(changes.lostSetBreak) })] : []),
      ...placed('outside', 'outside', changes.outside, outsidePhotos),
      ...placed('leg', 'otherLeg', changes.otherLeg),
      ...placed('distance', 'distance', changes.distances),
      ...lines('set', [...toSet('toSet1', 'set1'), ...toSet('toSet2', 'set2'), ...toSet('toNoSet', null)]),
      ...lines('corridor', corridorLines(t, changes.corridors, legName)),
      ...lines('points', renumberedLines(t, changes.renumbered, pointName)),
      ...lines('name', changes.photoNames.map(({ from, now }) => t(now === null ? 'course.change.nameNone' : 'course.change.nameOther', { name: from }))),
      ...lines('title', changes.titles.map(({ mention, now }) => (now === null
        ? t('course.change.titleGone', { mention }) : t('course.change.title', { mention, now })))),
    ] : []),
  ]
}
