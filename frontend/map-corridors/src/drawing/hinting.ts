import type { FocusEvent, PointerEvent } from 'react'

/** Whether the focus came by the keyboard; a click focuses the button as well, but the mouse says by itself where it is. */
function isFocusVisible(element: Element): boolean {
  try {
    return element.matches(':focus-visible')
  } catch {
    return false // a browser that does not know it
  }
}

/** The props of a button that shows on the map what it would do, while it is pointed at or reached by the keyboard. */
export const hinting = (show: () => void, hide: () => void) => ({
  // Not for a finger, which leaves only when it touches something else.
  onPointerEnter: (event: PointerEvent) => { if (event.pointerType !== 'touch') show() },
  onPointerLeave: hide,
  onFocus: (event: FocusEvent) => { if (isFocusVisible(event.currentTarget)) show() },
  onBlur: hide,
})
