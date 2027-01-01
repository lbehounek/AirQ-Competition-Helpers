import { useMediaQuery } from '@mui/material'

/** A phone: narrow, or held sideways and so very low. A low window of a computer has the same lack of room. */
const SMALL_QUERY = '(max-width: 599.95px), (max-height: 500px)'
/** A phone held sideways: low, with room for something beside the map. From the same width as in the drawing (drawing/layout.ts). */
const LOW_QUERY = '(min-width: 560px) and (max-height: 500px)'
/** So low that windows over the map leave little of it: a small phone, one held sideways, a low browser. */
const SHORT_QUERY = '(max-height: 620px)'
/** The main pointer is a finger. */
const TOUCH_QUERY = '(pointer: coarse)'

/** The same three as keys of `sx`. */
export const SMALL_SCREEN = `@media ${SMALL_QUERY}`
export const LOW_SCREEN = `@media ${LOW_QUERY}`
export const TOUCH = `@media ${TOUCH_QUERY}`

/** The smallest side of something a finger has to hit. */
export const TOUCH_PX = 44

/** For the `sx` of an `Alert` that can be closed: the cross of the library is 30 px, too little for a finger (2026-12-31). */
export const FINGER_CROSS = {
  [TOUCH]: { '& .MuiAlert-action': { pt: 0 }, '& .MuiAlert-action .MuiIconButton-root': { width: TOUCH_PX, height: TOUCH_PX } },
}

/** Read at the first render already, so that nothing is drawn for a computer first. */
const useQuery = (query: string): boolean => useMediaQuery(query, { noSsr: true })

/** Whether windows have to open as sheets, because beside a pin there is no room for them. */
export const useSmallScreen = (): boolean => useQuery(SMALL_QUERY)
/** Whether the photo list stands beside the map as a column. */
export const useLowScreen = (): boolean => useQuery(LOW_QUERY)
/** Whether the list beside the map belongs to a phone, which has no room for anything else over the map. */
export const useLowPhone = (): boolean => useQuery(`${LOW_QUERY} and ${TOUCH_QUERY}`)
/** Whether what is unfolded over the map should begin folded. */
export const useShortScreen = (): boolean => useQuery(SHORT_QUERY)
/** Whether the user points with a finger: no dragging from the toolbar, no double click, no keys. */
export { useIsTouch as useTouch } from './useIsTouch'

/**
 * Whether a click came from a mouse. The chips and the thumbnails are dragged with it, so its
 * click does nothing, as always; a finger and the keyboard cannot drag them.
 */
export const isMouseClick = (event: { nativeEvent: Event }): boolean =>
  (event.nativeEvent as Partial<PointerEvent>).pointerType === 'mouse'
