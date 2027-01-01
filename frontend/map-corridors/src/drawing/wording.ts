// What the parts of the screen say or name in the same way.
import type { Discipline } from '@airq/shared-discipline'
import type { Breach, ChosenRules, Followed, OpenLeg } from '@airq/shared-route-network'
import type { LegNear } from './legSearcher'
import { endsOff, type End, type LegJumps, type LineMove } from './ontoLine'
import type { DrawingTexts, TextKey } from './texts'

/** The element of a row, for the focus and for scrolling to it. */
export const rowId = (kind: 'point' | 'leg', id: string) => `course-${kind}-${id}`
/** The list of what is left before the course can be used. */
export const OPEN_BOX = 'course-open-box'

/** The names of the two points of a leg. */
export interface LegNames { readonly from: string; readonly to: string }

/** "na silnici, na železnici ani na řece": kinds of lines one after another, in the case `as` asks for. */
function listOf(kinds: readonly Followed[], as: 'at' | 'of', t: DrawingTexts['t']): string {
  const words = kinds.map((along) => t(`line.${as}.${along}`))
  return words.length > 1 ? `${words.slice(0, -1).join(', ')}${t('line.or')}${words[words.length - 1]}` : words[0]
}

/** Which points of a leg do not lie on lines of these kinds, in words. */
export function offText(ends: readonly End[], kinds: readonly Followed[], names: LegNames, { t }: DrawingTexts): string {
  const where = listOf(kinds, 'at', t)
  return ends.length > 1 ? t('leg.offBoth', { ...names, where }) : t('leg.offOne', { name: names[ends[0]], where })
}

/** That both points lie on lines of these kinds and still no way was found along them. No more is known: it can also be much too long, or turn back. */
export const noWayText = (kinds: readonly Followed[], { t }: DrawingTexts): string => t('leg.noWay', { of: listOf(kinds, 'of', t) })

/** Why a leg has no way, in words. `near` is what lies near its ends, undefined while nobody knows. */
export function reasonOf(leg: OpenLeg, names: LegNames, near: LegNear | undefined, texts: DrawingTexts): string {
  const { t } = texts
  if (leg.state === 'searching') return t('leg.searching')
  if (leg.state === 'noData') return t('leg.noData')
  if (leg.along === 'own') return t('leg.lostOwn')
  if (!near) return t('leg.lost', { of: t(`line.of.${leg.along}`) })
  const off = endsOff(near, leg.along)
  return off.length ? offText(off, [leg.along], names, texts) : noWayText([leg.along], texts)
}

/** What a button that moves points onto a line does. */
export function moveText({ along, points: [first, second] }: LineMove, { t, away }: DrawingTexts): string {
  return second
    ? t('move.both', { onto: t(`line.onto.${along}`), first: away(first.distanceM), second: away(second.distanceM) })
    : t('move.one', { name: first.name, onto: t(`line.onto.${first.onto}`), distance: away(first.distanceM) })
}

/** What it has done. */
export function movedText({ along, points: [first, second] }: LineMove, { t, away }: DrawingTexts): string {
  return second
    ? t('move.doneBoth', { from: first.name, to: second.name, first: away(first.distanceM), second: away(second.distanceM), onto: t(`line.onto.${along}`) })
    : t('move.doneOne', { name: first.name, distance: away(first.distanceM), onto: t(`line.onto.${first.onto}`) })
}

/** What a neighbouring leg loses by it. */
export const lossText = ({ from, to, along, isSure }: LineMove['loses'][number], { t }: DrawingTexts): string =>
  (along === 'own' || along === 'straight' ? t('move.losesFile', { from, to }) : t(isSure ? 'move.loses' : 'move.mayLose', { from, to, of: t(`line.of.${along}`) }))

/** How far from its line a leg of an older version begins and ends. */
export function jumpText(jumps: LegJumps, along: Followed, { t, away }: DrawingTexts): string {
  const of = t(`line.of.${along}`), start = away(jumps.from ?? 0), end = away(jumps.to ?? 0)
  return jumps.from === null ? t('leg.endsOff', { end, of }) : jumps.to === null ? t('leg.startsOff', { start, of }) : t('leg.bothOff', { start, end, of })
}

/** What the user can choose from; `off` is how every course starts. */
export type RuleSet = 'off' | Discipline | 'own'

/** Which of them is chosen. */
export const setOf = (rules: ChosenRules | null): RuleSet => (!rules ? 'off' : rules.kind === 'own' ? 'own' : rules.discipline)

/** The name of the chosen rules, or that there are none. */
export const rulesName = (rules: ChosenRules | null, t: DrawingTexts['t']) => (rules ? t(`rules.${setOf(rules)}` satisfies TextKey) : t('rules.none'))

/** What is wrong, in words. */
export function tell(breach: Breach, { t, number, miles }: DrawingTexts): string {
  if (breach.rule === 'straightOnly') return t('breach.straightOnly')
  // A length as in the list beside it; a turn in whole degrees: nobody flies tenths of them.
  const value = breach.rule === 'turnMax' ? number(Math.round(breach.value)) : breach.rule.endsWith('Nm') ? miles(breach.value) : number(breach.value)
  return t(`breach.${breach.rule}`, { value, limit: number(breach.limit) })
}

/** Whether two choices say the same, so that opening and closing the window is no step. */
export const isSameRules = (a: ChosenRules | null, b: ChosenRules | null) => JSON.stringify(a) === JSON.stringify(b)
