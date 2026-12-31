/** What a key does to the drawing. */
export type DrawingKey =
  | 'undo' | 'redo'
  /** Delete the selected point. */
  | 'delete'
  /** One step out: first of what is open or selected, then of adding points. */
  | 'escape'
  /** The course is whole: no more points are to be added. */
  | 'finish'

/** What is needed of a key press. */
type KeyPress = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'target'>

/** In a field the keys belong to its text, and an open window or menu hides the drawing. */
const ELSEWHERE = 'input:not([type=checkbox]), textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]'
/** Enter presses these. */
const PRESSED_BY_ENTER = 'button, a[href], input, [role="button"], [role="switch"]'

/** What a pressed key means for the drawing, null when it is meant for something else or already used. */
export function interpretDrawingKey(event: KeyPress): DrawingKey | null {
  // An Escape that has cancelled a drag must not clear the selection as well (map/useEdgePanDrag.ts).
  if (event.defaultPrevented || event.altKey) return null
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest(ELSEWHERE)) return null
  if (event.ctrlKey || event.metaKey) {
    const key = event.key.toLowerCase()
    return key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' ? 'redo' : null
  }
  // A key held down would go through all the steps at once.
  if (event.shiftKey || event.repeat) return null
  switch (event.key) {
    case 'Delete':
    case 'Backspace': return 'delete'
    case 'Escape': return 'escape'
    case 'Enter': return target?.closest(PRESSED_BY_ENTER) ? null : 'finish'
    default: return null
  }
}
