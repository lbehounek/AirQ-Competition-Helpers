/** Marks what lies over a map and has to stay readable: `{...{ [OVER_MAP]: '' }}`. The names of the points keep away from it. */
export const OVER_MAP = 'data-over-map'

interface Rect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** The boxes of all that is marked and can be seen now, in pixels from the corner of the map. */
export function boxesOverMap(map: HTMLElement): Rect[] {
  const { left, top } = map.getBoundingClientRect()
  return [...document.querySelectorAll(`[${OVER_MAP}]`)]
    // A button that only appears to the keyboard is there with no opacity.
    .filter((one) => getComputedStyle(one).opacity !== '0')
    .map((one) => one.getBoundingClientRect()).filter(({ width }) => width > 0)
    .map((box) => ({ left: box.left - left, top: box.top - top, right: box.right - left, bottom: box.bottom - top }))
}
