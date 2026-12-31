import { findCompetition } from '@airq/competitions'
import { isDiscipline, type Discipline } from '@airq/shared-discipline'
import { initStorage } from '@airq/shared-storage'
import { isWindowsApp } from '@airq/shared-platform'

/**
 * How long the start may wait for the list. Reading it has no timeout of its own, and a
 * map that never appears is worse than one that trusts the address. The same limit as at
 * the start of the Photo Editor.
 */
const READ_TIMEOUT_MS = 1500

/**
 * The discipline the list of competitions records for the competition in the address, or
 * null when it records none, cannot be read, or takes too long. Never rejects, and never
 * writes.
 *
 * WHY: the address can be older than the last change on the start page, for example a
 * bookmark or the page behind the Back button. The map then computed and saved the
 * corridors of the other discipline (2026-12-30).
 *
 * Web only. In the Windows app the main process puts the discipline into the address from
 * the same list each time it opens the map.
 */
export async function readRecordedDiscipline(search: string): Promise<Discipline | null> {
  const id = new URLSearchParams(search).get('competitionId')
  if (!id || isWindowsApp()) return null
  const read = async () => {
    const storage = await initStorage()
    const { root } = await storage.init()
    // The list is read as it is on the disk, and an unknown value would stop the map.
    const recorded: unknown = (await findCompetition(storage, root, id))?.discipline
    return isDiscipline(recorded) ? recorded : null
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      read(),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), READ_TIMEOUT_MS) }),
    ])
  } catch {
    return null // The map has its own screen for a storage that does not open.
  } finally {
    clearTimeout(timer)
  }
}
