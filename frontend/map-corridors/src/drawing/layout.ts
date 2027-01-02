// How the drawing fits into the room it gets. It is asked of the room itself (a container
// query), not of the window: the bar of the app stands above it and is higher on a phone.

const room = (condition: string) => `@container drawing ${condition}`

/** What the container needs for the queries below. */
export const ROOM = { containerType: 'size', containerName: 'drawing' } as const

/** The panel stands next to the map, not under it: on a computer and on a phone held sideways. */
export const BESIDE = room('((min-width: 900px) or ((orientation: landscape) and (min-width: 560px)))')

/** A phone held upright: the tools need a row of their own. */
export const NARROW_PX = 559.95
export const NARROW = room(`(max-width: ${NARROW_PX}px)`)

/** A phone held either way: what lies over the list has so little height that nothing but its head may stay in place. */
export const CRAMPED = room(`((max-width: ${NARROW_PX}px) or (max-height: 420px))`)

/** The map alone, which is small on a phone held either way. */
export const MAP_ROOM = { containerType: 'size', containerName: 'course-map' } as const
/** Up to this width the tools of the map have to share its edges closely. */
export const SMALL_MAP_PX = 640
export const SMALL_MAP = `@container course-map (max-width: ${SMALL_MAP_PX}px)`
export const TINY_MAP_PX = 420
export const TINY_MAP = `@container course-map (max-width: ${TINY_MAP_PX}px)`

/** Room for the icons of the tools beside their names, not above them. */
export const WIDE = room('(min-width: 1180px)')

/** Only devices without a precise pointer: a finger hides what it touches, and has no hover. */
export const TOUCH = '@media (pointer: coarse)'
/** The least a finger hits surely, in pixels. */
export const FINGER_PX = 44
/** The credits of a map that is not small are a line along its bottom edge, and must never be covered. */
export const ABOVE_CREDITS_PX = 40
/** Every button inside gets big enough for a finger, whatever its look with a mouse. */
export const FINGER_BUTTONS = { [TOUCH]: { '& .MuiButton-root, & .MuiIconButton-root, & .MuiToggleButton-root': { minHeight: FINGER_PX, minWidth: FINGER_PX } } } as const

/** What has to be left of a map for the fitted course, in pixels each way, before the tools get their free edges. */
export const MIN_FIT_ROOM_PX = 120

/**
 * How far from the edges of a map of this size the course has to stay when it is fitted in,
 * so that no point ends under the zoom, the choice of the map, the scale or the logo. Its
 * name goes to whichever side has room for it (map/points/placeLabels.ts). On a low map less is left free, or
 * nothing would remain for the course. A map sheet `mayLieUnderTools` of a map too small for both:
 * it has to be readable, while a point of the course has to be in reach of a finger.
 */
export function fitPadding(width: number, height: number, { mayLieUnderTools = false } = {}): { top: number; bottom: number; left: number; right: number } {
  // A map too small to keep anything free (a phone on its side with a panel beside the map is
  // 300 × 160 px): with the usual edges 104 × 18 px were left, and a map sheet fitted into that
  // was a speck under its own handle (2027-01-02). Better partly under a tool than unreadable.
  if (mayLieUnderTools && (width < MIN_FIT_ROOM_PX + 196 || height < MIN_FIT_ROOM_PX + 142)) return { top: 28, bottom: 10, left: 10, right: 10 }
  if (width > SMALL_MAP_PX && height > 360) return { top: 72, bottom: 104, left: 84, right: 48 }
  const isLow = height <= 300
  // The search and the map sheet are at the right under the choice of the map. A phone held upright
  // has height to spare, so the course lies under them; elsewhere it lies beside them.
  if (width <= TINY_MAP_PX && !isLow) return { top: 112, bottom: 76, left: 84, right: 44 }
  return { top: 72, bottom: isLow ? 70 : 76, left: 84, right: 112 }
}
