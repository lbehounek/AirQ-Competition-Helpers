import { heldLabel, photoMarkerDisplayName, type CourseChanges, type LegName, type PhotoMarker, type Placed } from '@airq/shared-route-core'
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

/** Lines about the corridors of legs that nobody touched. */
function corridorLines(t: Translate, { gained, lost, moved }: CourseChanges['corridors']): string[] {
  const named = ({ from, to }: LegName) => `${from} – ${to}`
  const about = (legs: readonly LegName[], one: string, many: string) => (legs.length > MAX_LEG_LINES
    ? [t(`course.change.${many}`, { legs: listed(t, legs.map(named)) })]
    : legs.map(leg => t(`course.change.${one}`, { leg: named(leg) })))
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
function renumberedLines(t: Translate, renumbered: CourseChanges['renumbered']): string[] {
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
    ? t('course.change.renamedPoint', { from: run[0].from, to: run[0].to })
    : t('course.change.renamedPoints', { from: run[0].from, last: run.at(-1)!.from, to: run[0].to, lastTo: run.at(-1)!.to })))
}

/**
 * The question as the lines the user reads. `photos` are the photos on the map, for their
 * letters and names. `otherSet` is given apart because it depends on whether they are renamed.
 */
export function courseChangeLines(
  t: Translate, locale: ShellLocale, { replaces, fileLoss, changes }: CourseQuestion,
  otherSet: CourseChanges['otherSet'], photos: readonly PhotoMarker[],
): ChangeLine[] {
  const lines = (kind: ChangeKind, texts: readonly string[]): ChangeLine[] => texts.map(text => ({ kind, text }))
  const nameOf = (id: string): string => {
    const photo = photos.find(m => m.id === id)
    return photo ? heldLabel(photo) ?? photoMarkerDisplayName(photo) : ''
  }
  /** Photos by their names, signs only by their number: they have no names. */
  const placed = (kind: ChangeKind, key: string, all: readonly Placed[]): ChangeLine[] => {
    const names = all.filter(one => one.kind === 'photo').map(({ id }) => nameOf(id)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    const signs = all.length - names.length
    return lines(kind, [
      ...(names.length > 0 ? [counted(t, locale, `${key}Photos`, names.length, { list: listed(t, names) })] : []),
      ...(signs > 0 ? [counted(t, locale, `${key}Signs`, signs)] : []),
    ])
  }
  const toSet = (key: string, to: string | null) => {
    const count = otherSet.filter(photo => photo.to === to).length
    return count > 0 ? [counted(t, locale, key, count)] : []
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
      ...lines('split', changes.lostSetBreak !== null ? [t('course.change.splitLost', { name: changes.lostSetBreak })] : []),
      ...placed('outside', 'outside', changes.outside),
      ...placed('leg', 'otherLeg', changes.otherLeg),
      ...placed('distance', 'distance', changes.distances),
      ...lines('set', [...toSet('toSet1', 'set1'), ...toSet('toSet2', 'set2'), ...toSet('toNoSet', null)]),
      ...lines('corridor', corridorLines(t, changes.corridors)),
      ...lines('points', renumberedLines(t, changes.renumbered)),
      ...lines('name', changes.photoNames.map(({ from, now }) => t(now === null ? 'course.change.nameNone' : 'course.change.nameOther', { name: from }))),
      ...lines('title', changes.titles.map(({ mention, now }) => (now === null
        ? t('course.change.titleGone', { mention }) : t('course.change.title', { mention, now })))),
    ] : []),
  ]
}
