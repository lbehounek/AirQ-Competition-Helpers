import { useEffect, useState } from 'react'
import type { Discipline } from '@airq/shared-discipline'
import App from './App'
import { StartingScreen } from './components/StartingScreen'
import { readRecordedDiscipline } from './utils/recordedDiscipline'

/**
 * The map, once it is known which discipline the list of competitions records.
 *
 * It must not be mounted earlier: it computes the corridors by the discipline as soon
 * as the route is there, and saves them.
 *
 * Mounted only when this tab has the competition (OneTab), so a tab that takes it over
 * asks again. A map that is already open keeps what it started with.
 */
export function Boot() {
  // undefined = still being read; null = the list does not say.
  const [recorded, setRecorded] = useState<Discipline | null | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    void readRecordedDiscipline(window.location.search).then((found) => { if (!cancelled) setRecorded(found) })
    return () => { cancelled = true }
  }, [])
  if (recorded === undefined) return <StartingScreen />
  return <App recordedDiscipline={recorded} />
}
