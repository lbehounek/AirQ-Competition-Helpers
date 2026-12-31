import type { Airspace } from '@airq/shared-route-network'
import { Line } from '../Line'
import { useTexts } from '../texts'
import { ALL_GROUPS, distinct, GROUPS, groupOf, inOrder, isProhibited, limitsOf, textOf } from './groups'
import { readableName } from './inactive'

/**
 * The airspace a leg lies on. In one line how much of it there is, with the icon of the most
 * serious kind: a list of names under every leg hid the course itself (2026-12-31). Only the
 * prohibited areas are always named. The selected leg names all of it (`isWhole`), one line
 * for each group, with the limits.
 */
export function LegAreas({ areas, isWhole }: { areas: readonly Airspace[]; isWhole: boolean }) {
  const texts = useTexts(), { t, count } = texts
  const all = inOrder(distinct(areas))
  if (!all.length) return null
  const nameOf = ({ name }: Airspace) => readableName(name, texts)
  if (!isWhole) {
    const { icon, color } = GROUPS[groupOf(all[0])], prohibited = all.filter(isProhibited)
    return (
      <Line icon={icon} color={color}>
        {count('areas', all.length)}{prohibited.length > 0 && <>, {t('airspace.prohibited')}: <b>{prohibited.map(nameOf).join(', ')}</b></>}
      </Line>
    )
  }
  return ALL_GROUPS.map((group) => {
    const named = all.filter((area) => groupOf(area) === group), { icon, color } = GROUPS[group]
    return named.length > 0 && (
      <Line key={group} icon={icon} color={color}>
        {named.map((area, i) => <span key={textOf(area)}>{i > 0 && ', '}<b>{nameOf(area)}</b> {limitsOf(area)}</span>)}
      </Line>
    )
  })
}
