import { useCallback, useState } from 'react'
import { FIRST_GROUPS, GROUPS, type AirspaceGroup } from '../drawing/airspace'
import { readAirspaceChoice, storeAirspaceChoice } from './airspaceChoice'

/** The remembered choice of airspace. Whoever calls this shows some, so the first time it is the usual ones, and that is remembered, too. */
export function useAirspaceChoice(): [readonly AirspaceGroup[], (groups: readonly AirspaceGroup[]) => void] {
  const [groups, setGroups] = useState<readonly AirspaceGroup[]>(() => {
    const stored = readAirspaceChoice()
    if (stored) return (Object.keys(GROUPS) as AirspaceGroup[]).filter((group) => stored.includes(group))
    storeAirspaceChoice(FIRST_GROUPS)
    return FIRST_GROUPS
  })
  const choose = useCallback((next: readonly AirspaceGroup[]) => {
    storeAirspaceChoice(next)
    setGroups(next)
  }, [])
  return [groups, choose]
}
