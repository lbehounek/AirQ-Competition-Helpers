// How the drawing fits into the room it gets. It is asked of the room itself (a container
// query), not of the window: the bar of the app stands above it and is higher on a phone.

const room = (condition: string) => `@container drawing ${condition}`

/** What the container needs for the queries below. */
export const ROOM = { containerType: 'size', containerName: 'drawing' } as const

/** The panel stands next to the map, not under it: on a computer and on a phone held sideways. */
export const BESIDE = room('((min-width: 900px) or ((orientation: landscape) and (min-width: 560px)))')

/** A phone held upright: the tools need a row of their own. */
export const NARROW = room('(max-width: 559.95px)')

/** The map alone, which is small on a phone held either way. */
export const MAP_ROOM = { containerType: 'size', containerName: 'course-map' } as const
/** Up to this width the tools of the map have to share its edges closely. */
export const SMALL_MAP_PX = 640
export const SMALL_MAP = `@container course-map (max-width: ${SMALL_MAP_PX}px)`
export const TINY_MAP = '@container course-map (max-width: 420px)'

/** Room for the icons of the tools beside their names, not above them. */
export const WIDE = room('(min-width: 1180px)')
