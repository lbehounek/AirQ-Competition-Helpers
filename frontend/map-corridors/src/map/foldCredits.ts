/** The credits are open this long after the map has loaded. */
export const CREDITS_MS = 6000
/** Up to this width the open credits lie over the map and the logo of its maker. */
export const NARROW_MAP_PX = 640
/** A map this low, as on a phone held sideways, has no place where open credits would not lie over a tool. */
export const LOW_MAP_PX = 300

interface CreditedMap {
  getContainer: () => HTMLElement
  on: (type: 'click', listener: () => void) => unknown
  off: (type: 'click', listener: () => void) => unknown
}

/** Fold the credits of a narrow map now; says whether they were open. On a wide one they are one line that is in nobody's way. */
export function foldNow(box: HTMLElement): boolean {
  if (box.clientWidth > NARROW_MAP_PX) return false
  return ['maplibregl', 'mapboxgl'].map((library) => {
    const open = box.querySelector(`.${library}-compact-show`)
    open?.classList.remove(`${library}-compact-show`)
    return open !== null
  }).includes(true)
}

/**
 * Fold the credits the moment the library opens them, which is when the first map data are
 * there. Only once: after that it is the user who opens them. Returns the way to stop.
 */
function foldAtOnce(box: HTMLElement): () => void {
  if (foldNow(box)) return () => {}
  const watch = new MutationObserver(() => { if (foldNow(box)) watch.disconnect() })
  watch.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
  return () => watch.disconnect()
}

/**
 * Fold the credits of a narrow map after a while or with the first tap. Both map libraries do
 * it only when the map is dragged, until then the credits covered the logo of Mapy.com, which
 * has to be seen all the time (2026-12-31). On a low map they begin folded: they lay over the tool
 * of the map sheet and took its tap (2027-01-02). The "i" opens them again. Returns the way to stop.
 */
export function foldCredits(map: CreditedMap): () => void {
  const box = map.getContainer(), fold = () => { foldNow(box) }
  const stopWatching = box.clientHeight > 0 && box.clientHeight <= LOW_MAP_PX ? foldAtOnce(box) : () => {}
  const folding = setTimeout(fold, CREDITS_MS)
  map.on('click', fold)
  return () => { stopWatching(); clearTimeout(folding); map.off('click', fold) }
}
