// What the parts of the screen say or name in the same way.
import type { Discipline } from '@airq/shared-discipline'
import type { Breach, ChosenRules, OpenLeg } from '@airq/shared-route-network'
import type { DrawingTexts, TextKey } from './texts'

/** The element of a row, for the focus and for scrolling to it. */
export const rowId = (kind: 'point' | 'leg', id: string) => `course-${kind}-${id}`
/** The list of what is left before the course can be used. */
export const OPEN_BOX = 'course-open-box'

/** Why a leg has no way, in words. */
export function reasonOf(leg: OpenLeg, { t }: DrawingTexts): string {
  if (leg.state === 'searching') return t('leg.searching')
  if (leg.state === 'noData') return t('leg.noData')
  return leg.along === 'own' ? t('leg.lostOwn') : t('leg.lost', { name: t(`along.${leg.along}`) })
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
