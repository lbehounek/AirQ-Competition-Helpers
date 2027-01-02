import { saveKey } from '../utils/saveKey'

/** What a key does to the drawing. */
export type DrawingKey =
  | 'undo' | 'redo'
  /** Save into the open variant, or as a new one. */
  | 'save' | 'saveAs'
  /** Delete the selected point. */
  | 'delete'
  /** One step out: first of what is open or selected, then of adding points. */
  | 'escape'
  /** The course is whole: no more points are to be added. */
  | 'finish'

/** What is needed of a key press. */
type KeyPress = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'target'>

/** Where a window or a menu lies over the drawing. */
const WINDOW = '[role="dialog"], [role="menu"], [role="listbox"]'
/** Whether a key was pressed in a window that covers everything else, and not only in one beside the map. */
export const isInWindow = (target: EventTarget | null): boolean => target instanceof Element && target.closest('.MuiModal-root') !== null
/** In a field the keys belong to its text, and an open window or menu hides the drawing. */
const ELSEWHERE = 'input:not([type=checkbox]), textarea, select, [contenteditable="true"], ' + WINDOW
/** What has an undo of its own, or hides what would be taken back. A panel beside the map does neither, and a slider has no text. */
const OWN_UNDO = 'input:not([type=checkbox], [type=range]), textarea, select, [contenteditable="true"], [role="menu"], [role="listbox"]'
/** Enter presses these. */
const PRESSED_BY_ENTER = 'button, a[href], input, [role="button"], [role="switch"]'

/** What a pressed key means for the drawing, null when it is meant for something else or already used. */
export function interpretDrawingKey(event: KeyPress): DrawingKey | null {
  // An Escape that has cancelled a drag must not clear the selection as well (map/useEdgePanDrag.ts).
  if (event.defaultPrevented || event.altKey) return null
  const save = saveKey(event)
  // Also in a field or a window, where the browser would save the page instead. What it does there is up to the screen.
  if (save) return save
  const target = event.target instanceof Element ? event.target : null
  if (event.ctrlKey || event.metaKey) {
    if (target?.closest(OWN_UNDO) || isInWindow(target)) return null
    const key = event.key.toLowerCase()
    return key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' ? 'redo' : null
  }
  if (target?.closest(ELSEWHERE)) return null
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
