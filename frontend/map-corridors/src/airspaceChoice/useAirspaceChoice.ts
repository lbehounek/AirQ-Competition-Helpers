import { useCallback, useState } from 'react'
import { FIRST_GROUPS, GROUPS, isAlwaysShown, type AirspaceGroup } from '../drawing/airspace'
import { readAirspaceChoice, storeAirspaceChoice } from './airspaceChoice'

/** The kinds of these names that exist, and always the prohibited ones: a choice stored before 2027-01-01 could hide them. */
const withProhibited = (names: readonly string[]): readonly AirspaceGroup[] =>
  (Object.keys(GROUPS) as AirspaceGroup[]).filter((group) => isAlwaysShown(group) || names.includes(group))

/**
 * The remembered choice of airspace, never without the prohibited areas. The first time it
 * is the usual kinds, and that is remembered, too. With `waitsForChoice` nothing is
 * remembered until somebody chooses, and only the prohibited areas are shown until then.
 */
export function useAirspaceChoice({ waitsForChoice = false }: { waitsForChoice?: boolean } = {}): [readonly AirspaceGroup[], (groups: readonly AirspaceGroup[]) => void] {
  const [groups, setGroups] = useState<readonly AirspaceGroup[]>(() => {
    const stored = readAirspaceChoice()
    if (stored || waitsForChoice) return withProhibited(stored ?? [])
    storeAirspaceChoice(FIRST_GROUPS)
    return FIRST_GROUPS
  })
  const choose = useCallback((next: readonly AirspaceGroup[]) => {
    const chosen = withProhibited(next)
    storeAirspaceChoice(chosen)
    setGroups(chosen)
  }, [])
  return [groups, choose]
}
