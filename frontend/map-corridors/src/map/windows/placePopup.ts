import type { Room } from '../mapRoom'

/** Between the pin and the tip of its window. */
export const PIN_GAP = 12
/** The least distance of a window from the edge of its room. */
const EDGE = 8

interface Placed {
  /** Which side of the window is at the pin: `top` means that the window is under it. */
  anchor: 'top' | 'bottom'
  /** By how much the map has to move, right and down. */
  shift: { x: number; y: number }
}

/** How far to move something from `start` to `end` for it to lie in the room. */
const into = (start: number, end: number, from: number, to: number): number =>
  start < from ? from - start : end > to ? Math.max(to - end, from - start) : 0

/**
 * Where the window of a pin goes, so that all of it is on the screen: under the pin, or above
 * it when there is no room below, and when there is none on either side, the map moves. The
 * window used to open always downwards, so the one of a low pin had its buttons under the
 * edge of the screen (2026-12-31).
 */
export function placePopup(pin: { x: number; y: number }, size: { width: number; height: number }, room: Room): Placed {
  // The pin itself can be under the photo list or off the screen.
  const x = pin.x + into(pin.x, pin.x, room.left + EDGE, room.right - EDGE)
  const y = pin.y + into(pin.y, pin.y, room.top + EDGE, room.bottom - EDGE)
  const missingBelow = y + PIN_GAP + size.height + EDGE - room.bottom
  const missingAbove = room.top + EDGE - (y - PIN_GAP - size.height)
  const isBelow = missingBelow <= 0 || (missingAbove > 0 && missingBelow <= missingAbove)
  const left = x - size.width / 2
  return {
    anchor: isBelow ? 'top' : 'bottom',
    shift: {
      x: x - pin.x + into(left, left + size.width, room.left + EDGE, room.right - EDGE),
      y: y - pin.y + (isBelow ? -Math.max(0, missingBelow) : Math.max(0, missingAbove)),
    },
  }
}
