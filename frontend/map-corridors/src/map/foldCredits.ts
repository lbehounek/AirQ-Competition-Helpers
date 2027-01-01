/** The credits are open this long after the map has loaded. */
export const CREDITS_MS = 6000
/** Up to this width the open credits lie over the map and the logo of its maker. */
export const NARROW_MAP_PX = 640

interface CreditedMap {
  getContainer: () => HTMLElement
  on: (type: 'click', listener: () => void) => unknown
  off: (type: 'click', listener: () => void) => unknown
}

/** Fold the credits of a narrow map now. On a wide one they are one line that is in nobody's way. */
export function foldNow(box: HTMLElement): void {
  if (box.clientWidth > NARROW_MAP_PX) return
  for (const library of ['maplibregl', 'mapboxgl']) {
    box.querySelector(`.${library}-compact-show`)?.classList.remove(`${library}-compact-show`)
  }
}

/**
 * Fold the credits of a narrow map after a while or with the first tap. Both map libraries do
 * it only when the map is dragged, until then the credits covered the logo of Mapy.com, which
 * has to be seen all the time (2026-12-31). The "i" opens them again. Returns the way to stop.
 */
export function foldCredits(map: CreditedMap): () => void {
  const fold = () => foldNow(map.getContainer())
  const folding = setTimeout(fold, CREDITS_MS)
  map.on('click', fold)
  return () => { clearTimeout(folding); map.off('click', fold) }
}
