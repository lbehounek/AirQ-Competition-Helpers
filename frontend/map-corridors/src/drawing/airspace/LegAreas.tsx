import type { Airspace } from '@airq/shared-route-network'
import { Line } from '../Line'
import { useTexts } from '../texts'
import { ALL_GROUPS, GROUPS, groupOf, limitsOf } from './groups'

/** So many areas of a group are named at a leg that is not selected; a long leg can lie on more than ten. */
const NAMED = 2

const textOf = (area: Airspace) => `${area.name} ${limitsOf(area)}`
/** Each area once: one can consist of two parts with the same name and limits, such as LKPN ATZ. */
const distinct = (areas: readonly Airspace[]) => [...new Map(areas.map((area) => [textOf(area), area])).values()]

/**
 * The airspace a leg lies on, one line for each group with its icon and colour. The selected
 * leg names all of it (`isWhole`). The others say how many more there are, so that the list
 * can still be read on a phone; only forbidden areas are never shortened.
 */
export function LegAreas({ areas, isWhole }: { areas: readonly Airspace[]; isWhole: boolean }) {
  const { t } = useTexts()
  return ALL_GROUPS.map((group) => {
    const all = distinct(areas.filter((area) => groupOf(area) === group))
    if (!all.length) return null
    // To hide a single one would take as much room as to name it.
    const named = isWhole || group === 'forbidden' || all.length <= NAMED + 1 ? all : all.slice(0, NAMED)
    const { icon, color } = GROUPS[group]
    return (
      <Line key={group} icon={icon} color={color}>
        {named.map((area, i) => <span key={textOf(area)}>{i > 0 && ', '}<b>{area.name}</b> {limitsOf(area)}</span>)}
        {named.length < all.length && ` ${t('airspace.more', { count: all.length - named.length })}`}
      </Line>
    )
  })
}
