import { useSyncExternalStore } from 'react'
import { getMapPicksSaveState, subscribeMapPicksSaveState } from '../handoff/mapPicksWriter'
import type { SaveStatus } from '../hooks/useCorridorSessionOPFS'

interface Saving { saveStatus: SaveStatus; saveFailed: boolean }

/** The status of two files together: the one the user has to know about more. */
const busier = (a: SaveStatus, b: SaveStatus): SaveStatus =>
  (['saving', 'failed', 'saved'] as const).find((status) => a === status || b === status) ?? 'idle'

/**
 * An edit is saved once ALL files are: session.json, variants.json with the variants of the
 * course, and map-picks.json, the photo selection the editor opens with. The user sees one
 * status for the three.
 */
export function useSaveStatus(session: Saving, variants: Saving): Saving {
  const picksSaveState = useSyncExternalStore(subscribeMapPicksSaveState, getMapPicksSaveState, getMapPicksSaveState)
  const saveFailed = session.saveFailed || variants.saveFailed || picksSaveState === 'failed' || picksSaveState === 'retrying'
  const work = busier(session.saveStatus, variants.saveStatus)
  const saveStatus: SaveStatus =
    work === 'saving' || picksSaveState === 'retrying' ? 'saving'
      : work === 'failed' || picksSaveState === 'failed' ? 'failed'
        // Not while `idle`: opening a competition rewrites the selection too, which
        // is no edit of the user and worth showing only when it fails.
        : work === 'saved' && picksSaveState === 'pending' ? 'saving'
          : work
  return { saveStatus, saveFailed }
}
