import { useCallback, useState } from 'react'
import { foundCompetition } from '@airq/shared-project-file'
import { isWindowsApp, openTool } from '@airq/shared-platform'
import type { Discipline } from '@airq/shared-discipline'
import type { SafeReadStorage } from '@airq/shared-storage'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'

/** Why no competition was made; each has its text in `founding.failed`. */
export type FoundingProblem = 'no-space' | 'busy' | 'failed'

interface Options extends Pick<CorridorSessionStore, 'getLiveSession' | 'loadOriginalKml'> {
  competitionId: string | null
  storage: SafeReadStorage | null
  discipline: Discipline
  /** The name of the new competition; a taken one gets a number. */
  name: string
  /** Waits for what is being done with the map, such as a course that is just being used. */
  finish: () => Promise<unknown>
  markGoingAway: () => void
  markStaying: () => void
  onProblem: (problem: FoundingProblem) => void
}

/**
 * "Založit z ní soutěž" for a map opened without a competition. `found` is missing where there is
 * a competition already, or where nothing is kept and so none can be made; the Windows app never
 * opens the map without one.
 *
 * The map is then loaded in the new competition. The one without a competition stays where it
 * was, so nothing can be lost by it.
 */
export function useFounding({ competitionId, storage, discipline, name, finish, getLiveSession, loadOriginalKml, markGoingAway, markStaying, onProblem }: Options) {
  const [isFounding, setFounding] = useState(false)
  const found = useCallback(async () => {
    if (!storage || isFounding) return
    setFounding(true)
    try {
      await finish()
      const originalKml = await loadOriginalKml(), session = getLiveSession()
      if (!session) throw new Error('No map is open')
      const result = await foundCompetition(storage, { session, originalKml, discipline }, { fallbackName: name })
      if (result.status === 'opened') {
        markGoingAway()
        // The button goes on showing that it works until the page is another one.
        await openTool('map-corridors', { competitionId: result.competition.id, discipline })
        return
      }
      console.error('[founding] no competition was made:', result)
      onProblem(result.status === 'not-enough-space' ? 'no-space' : 'busy' in result && result.busy ? 'busy' : 'failed')
    } catch (error) {
      console.error('[founding] no competition was made:', error)
      markStaying()
      onProblem('failed')
    }
    setFounding(false)
  }, [storage, isFounding, finish, loadOriginalKml, getLiveSession, discipline, name, markGoingAway, markStaying, onProblem])
  return { found: !competitionId && storage && !isWindowsApp() ? found : undefined, isFounding }
}
