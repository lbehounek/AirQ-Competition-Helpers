import { useEffect, useState } from 'react'
import { goToStart, isWindowsApp } from '@airq/shared-platform'
import { NewerVersionScreen } from '@airq/shared-shell'
import App from './App'
import { useI18n } from './contexts/I18nContext'
import { StartingScreen } from './components/StartingScreen'
import { readRecordedDiscipline, type Recorded } from './utils/recordedDiscipline'

/**
 * The map, once it is known which discipline the list of competitions records.
 *
 * It must not be mounted earlier: it computes the corridors by the discipline as soon
 * as the route is there, and saves them.
 *
 * A competition whose discipline this version does not know is not opened at all: the user
 * reads that the app has to be updated.
 *
 * Mounted only when this tab has the competition (OneTab), so a tab that takes it over
 * asks again. A map that is already open keeps what it started with.
 */
export function Boot() {
  const { locale } = useI18n()
  // null = still being read.
  const [recorded, setRecorded] = useState<Recorded | null>(null)
  useEffect(() => {
    let cancelled = false
    void readRecordedDiscipline(window.location.search).then((found) => { if (!cancelled) setRecorded(found) })
    return () => { cancelled = true }
  }, [])
  if (!recorded) return <StartingScreen />
  // Never as a rally in silence: the map would compute and save the corridors of a rally.
  if (recorded.isNewer) return <NewerVersionScreen locale={locale} isWindows={isWindowsApp()} onGoHome={goToStart} />
  return <App recordedDiscipline={recorded.discipline} recordedClass={recorded.ulClass} />
}
