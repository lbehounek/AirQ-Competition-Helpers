// What the parts of the screen say or name in the same way.
import type { Discipline, UlClass } from '@airq/shared-discipline'
import { asMeasured, LAA, type ChosenRules, type FaiDiscipline, type FlownTwice, type Followed, type OpenLeg } from '@airq/shared-route-network'
import type { CourseBreach } from './courseCheck'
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
export function moveText({ along, points: [first, second] }: LineMove, { t, away, pointName }: DrawingTexts): string {
  return second
    ? t('move.both', { onto: t(`line.onto.${along}`), first: away(first.distanceM), second: away(second.distanceM) })
    : t('move.one', { name: pointName(first.name), onto: t(`line.onto.${first.onto}`), distance: away(first.distanceM) })
}

/** What it has done. */
export function movedText({ along, points: [first, second] }: LineMove, { t, away, pointName }: DrawingTexts): string {
  return second
    ? t('move.doneBoth', { from: pointName(first.name), to: pointName(second.name), first: away(first.distanceM), second: away(second.distanceM), onto: t(`line.onto.${along}`) })
    : t('move.doneOne', { name: pointName(first.name), distance: away(first.distanceM), onto: t(`line.onto.${first.onto}`) })
}

/** What a neighbouring leg loses by it. */
export function lossText({ from, to, along, isSure }: LineMove['loses'][number], { t, pointName }: DrawingTexts): string {
  const names = { from: pointName(from), to: pointName(to) }
  return along === 'own' || along === 'straight' ? t('move.losesFile', names) : t(isSure ? 'move.loses' : 'move.mayLose', { ...names, of: t(`line.of.${along}`) })
}

/** How far from its line a leg of an older version begins and ends. */
export function jumpText(jumps: LegJumps, along: Followed, { t, away }: DrawingTexts): string {
  const of = t(`line.of.${along}`), start = away(jumps.from ?? 0), end = away(jumps.to ?? 0)
  return jumps.from === null ? t('leg.endsOff', { end, of }) : jumps.to === null ? t('leg.startsOff', { start, of }) : t('leg.bothOff', { start, end, of })
}

/** What the user can choose from; `off` is how every course starts. */
export type RuleSet = 'off' | FaiDiscipline | 'own' | 'laa'

/**
 * Those on offer in a discipline, and the chosen one whatever it is: a competition can have
 * been of another discipline when it was chosen, and the window must not show nothing.
 */
export function setsFor(discipline: Discipline, chosen: RuleSet): readonly RuleSet[] {
  const offered: readonly RuleSet[] = discipline === 'ul' ? ['off', 'laa', 'own'] : ['off', 'rally', 'precision', 'own']
  return offered.includes(chosen) ? offered : [...offered, chosen]
}

/** Class C has the limits of B and no value of its own, so the two are always named together. */
export const className = (ulClass: UlClass): string => (ulClass === 'A' ? 'A' : 'B, C')

/** Which of them is chosen. */
export const setOf = (rules: ChosenRules | null): RuleSet => (!rules ? 'off' : rules.kind === 'fai' ? rules.discipline : rules.kind)

/** The name of the chosen rules, or that there are none. */
export const rulesName = (rules: ChosenRules | null, t: DrawingTexts['t']) => (rules ? t(`rules.${setOf(rules)}` satisfies TextKey) : t('rules.none'))

/** Legs are compared in places 25 m apart, so two that cross are told to be as far from each other as this at most. */
const CROSSING_M = 25

/** That two legs come near each other, or one to itself. `names` are those of the points, as they are shown. */
function tellTwice({ legs: [one, other], apartM, alongFeatures }: FlownTwice, names: readonly string[], { t }: DrawingTexts): string {
  const nameOf = (leg: number) => t('leg.name', { from: names[leg], to: names[leg + 1] })
  const limit = `${LAA.twiceWithinM}\u00A0m`, both = { leg: nameOf(one), other: nameOf(other), limit }
  const what = apartM === null ? t('breach.twiceItself', { leg: nameOf(one), limit })
    : apartM <= CROSSING_M ? t('breach.twiceCrossing', both) : t('breach.twice', { ...both, apart: `${asMeasured(apartM)}\u00A0m` })
  return alongFeatures ? `${what}. ${t('breach.twiceAlong')}` : what
}

/** What is wrong, in words. `names` are those of the points of the course, as they are shown. */
export function tell(breach: CourseBreach, names: readonly string[], texts: DrawingTexts): string {
  const { t, number, fromNm, limitFromNm, exactKm, limitKm } = texts
  switch (breach.rule) {
    case 'straightOnly': return t('breach.straightOnly')
    // In whole degrees: nobody flies tenths of them.
    case 'turnMax': return t('breach.turnMax', { value: number(Math.round(breach.value)), limit: number(breach.limit) })
    case 'legsMin': case 'legsMax': case 'otherPointsMax': return t(`breach.${breach.rule}`, { value: number(breach.value), limit: number(breach.limit) })
    // A length as in the list beside it.
    case 'legMinNm': case 'legMaxNm': case 'totalMinNm': case 'totalMaxNm': return t(`breach.${breach.rule}`, { value: fromNm(breach.value), limit: limitFromNm(breach.limit) })
    // The same sentences; LAA has its limits in metres.
    case 'legMin': case 'legMax': case 'totalMax': return t(`breach.${breach.rule}Nm`, { value: exactKm(breach.valueM), limit: limitKm(breach.limitM) })
    case 'flownTwice': return tellTwice(breach, names, texts)
  }
}

/** The place in the rules of LAA a breach is about: "čl. 2.8.7(f)(4)". Null for limits without one. */
export const articleOf = (breach: CourseBreach, { t }: DrawingTexts): string | null => ('article' in breach ? t('breach.article', { article: breach.article }) : null)

/** Whether two choices say the same, so that opening and closing the window is no step. */
export const isSameRules = (a: ChosenRules | null, b: ChosenRules | null) => JSON.stringify(a) === JSON.stringify(b)
