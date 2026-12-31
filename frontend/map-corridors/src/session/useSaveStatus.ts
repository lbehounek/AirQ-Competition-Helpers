import { useSyncExternalStore } from 'react'
import { getMapPicksSaveState, subscribeMapPicksSaveState } from '../handoff/mapPicksWriter'
import type { SaveStatus } from '../hooks/useCorridorSessionOPFS'

/**
 * An edit is saved once BOTH files are: session.json and map-picks.json, the
 * photo selection the editor opens with. The user sees one status for the two.
 */
export function useSaveStatus(session: { saveStatus: SaveStatus; saveFailed: boolean }): { saveStatus: SaveStatus; saveFailed: boolean } {
  const picksSaveState = useSyncExternalStore(subscribeMapPicksSaveState, getMapPicksSaveState, getMapPicksSaveState)
  const saveFailed = session.saveFailed || picksSaveState === 'failed' || picksSaveState === 'retrying'
  const saveStatus: SaveStatus =
    session.saveStatus === 'saving' || picksSaveState === 'retrying' ? 'saving'
      : session.saveStatus === 'failed' || picksSaveState === 'failed' ? 'failed'
        // Not while `idle`: opening a competition rewrites the selection too, which
        // is no edit of the user and worth showing only when it fails.
        : session.saveStatus === 'saved' && picksSaveState === 'pending' ? 'saving'
          : session.saveStatus
  return { saveStatus, saveFailed }
}
