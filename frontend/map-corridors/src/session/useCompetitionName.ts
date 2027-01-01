import { useEffect, useState } from 'react'
import { findCompetition } from '@airq/competitions'
import { watchPageReturn } from '@airq/shared-shell'
import { initStorage } from '@airq/shared-storage'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'

/**
 * The name of the open competition: shown in the bar and used in the names of exported
 * files. Null until it is read, and when the competition is not in the list.
 */
export function useCompetitionName(
  competitionId: string | null, { storage, closeIfDeleted }: Pick<CorridorSessionStore, 'storage' | 'closeIfDeleted'>,
) {
  const [competitionName, setCompetitionName] = useState<string | null>(null)

  // Read the competition's name from the list. It used to be read through Electron
  // only, so on the web it was missing in the header, in the exported KML and in
  // the names of printed files (2026-12-28).
  useEffect(() => {
    if (!competitionId) return
    let cancelled = false
    const readName = async (): Promise<string | undefined> => {
      const desktop = window.electronAPI?.competitions
      if (desktop) return (await desktop.list())?.competitions?.find((c) => c.id === competitionId)?.name
      // Read only: repairing a damaged list is up to the start page.
      const opened = await initStorage()
      const { root } = await opened.init()
      return (await findCompetition(opened, root, competitionId))?.name
    }
    // Reads can overlap when the user switches windows quickly; the last one started wins.
    let latest = 0
    const refresh = () => {
      const run = ++latest
      readName()
        .then((name) => { if (name && !cancelled && run === latest) setCompetitionName(name) })
        .catch((err: unknown) => console.warn('[competition] name not available:', err))
    }
    refresh()
    // It can be renamed or deleted on the start page while the map stays open.
    const stopWatching = watchPageReturn(() => {
      refresh()
      void closeIfDeleted()
    })
    return () => { cancelled = true; stopWatching() }
    // `storage` is not used here, only waited for: when the storage did not open at
    // first and a retry has opened it, the name can be read as well.
  }, [competitionId, storage, closeIfDeleted])

  return [competitionName, setCompetitionName] as const
}
