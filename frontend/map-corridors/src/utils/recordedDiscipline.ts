import { findCompetition } from '@airq/competitions'
import { isDiscipline, isNewerDiscipline, isUlClass, type Discipline, type UlClass } from '@airq/shared-discipline'
import { initStorage } from '@airq/shared-storage'
import { isWindowsApp } from '@airq/shared-platform'

/**
 * How long the start may wait for the list. Reading it has no timeout of its own, and a
 * map that never appears is worse than one that trusts the address. The same limit as at
 * the start of the Photo Editor.
 */
const READ_TIMEOUT_MS = 1500

/** What the list of competitions records; null for what it does not say. */
export interface Recorded {
  readonly discipline: Discipline | null
  readonly ulClass: UlClass | null
  /** A later version of the app set a discipline this one does not know: the map must not open. */
  readonly isNewer: boolean
}

/**
 * Whether the address names a discipline this version does not know. The Windows app puts the
 * value of its list there as it is, so this is where its map learns of a newer competition.
 */
const isNewerInAddress = (search: string): boolean => isNewerDiscipline(new URLSearchParams(search).get('discipline'))

/** The class of an ultralight competition in an address. The Windows app puts it there; the web reads the list. */
export const ulClassFromSearch = (search: string): UlClass | null => {
  const value = new URLSearchParams(search).get('ulClass')
  return isUlClass(value) ? value : null
}

/**
 * The discipline and the class the list of competitions records for the competition in the address, or
 * nulls when it records none, cannot be read, or takes too long. `isNewer` when the list (or,
 * without it, the address) names a discipline of a later version. Never rejects, and never
 * writes.
 *
 * WHY: the address can be older than the last change on the start page, for example a
 * bookmark or the page behind the Back button. The map then computed and saved the
 * corridors of the other discipline (2026-12-30).
 *
 * Web only. In the Windows app the main process puts the discipline into the address from
 * the same list each time it opens the map.
 */
export async function readRecordedDiscipline(search: string): Promise<Recorded> {
  const id = new URLSearchParams(search).get('competitionId')
  // The list has the last word on the web, so an address of a newer version counts only without it.
  const NOT_RECORDED: Recorded = { discipline: null, ulClass: null, isNewer: isNewerInAddress(search) }
  if (!id || isWindowsApp()) return NOT_RECORDED
  const read = async () => {
    const storage = await initStorage()
    const { root } = await storage.init()
    // The list is read as it is on the disk, and an unknown value would stop the map.
    const entry: { discipline?: unknown; ulClass?: unknown } = (await findCompetition(storage, root, id)) ?? {}
    // No entry at all: only the address can say. A known discipline in the list outweighs it.
    if (entry.discipline === undefined) return { ...NOT_RECORDED, ulClass: isUlClass(entry.ulClass) ? entry.ulClass : null }
    return {
      discipline: isDiscipline(entry.discipline) ? entry.discipline : null,
      ulClass: isUlClass(entry.ulClass) ? entry.ulClass : null,
      isNewer: isNewerDiscipline(entry.discipline),
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      read(),
      new Promise<Recorded>((resolve) => { timer = setTimeout(() => resolve(NOT_RECORDED), READ_TIMEOUT_MS) }),
    ])
  } catch {
    return NOT_RECORDED // The map has its own screen for a storage that does not open.
  } finally {
    clearTimeout(timer)
  }
}
