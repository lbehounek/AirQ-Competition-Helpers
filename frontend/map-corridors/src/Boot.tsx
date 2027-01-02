import { useEffect, useState } from 'react'
import App from './App'
import { StartingScreen } from './components/StartingScreen'
import { readRecordedDiscipline, type Recorded } from './utils/recordedDiscipline'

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
  // null = still being read.
  const [recorded, setRecorded] = useState<Recorded | null>(null)
  useEffect(() => {
    let cancelled = false
    void readRecordedDiscipline(window.location.search).then((found) => { if (!cancelled) setRecorded(found) })
    return () => { cancelled = true }
  }, [])
  if (!recorded) return <StartingScreen />
  return <App recordedDiscipline={recorded.discipline} recordedClass={recorded.ulClass} />
}
