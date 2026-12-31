/**
 * Which kinds of airspace the user wants to see. One choice for the photo map and for the
 * drawing of the course, remembered between visits: the same button used to open a choice in
 * one and to switch everything on in the other, and what was seen while drawing was gone
 * after it (2026-12-31).
 */
const KEY = 'airq.airspaceGroups'

/** The remembered names, null when nobody has chosen yet. Which names there are knows only drawing/airspace. */
export function readAirspaceChoice(): readonly string[] | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return Array.isArray(stored) ? stored.filter((one) => typeof one === 'string') : null
  } catch {
    return null // unreadable or not available: as if nothing was chosen
  }
}

/** Remember the choice. An empty one too: that is somebody who does not want to see any. */
export function storeAirspaceChoice(groups: readonly string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(groups))
  } catch {
    // Then it holds until the page is closed.
  }
}
