/** What a key press asks to be saved, with Ctrl and on a Mac with Cmd; null for any other key. */
export function saveKey(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): 'save' | 'saveAs' | null {
  // Alt with Ctrl writes letters on some keyboards: on a Czech one AltGr+S is "đ".
  if (event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return null
  return event.shiftKey ? 'saveAs' : 'save'
}

/** Keys as they are called on this computer: "Ctrl+Shift+S" is ⇧⌘S on a Mac. `platform` is deprecated, but the only way all browsers know; wrong at worst in a hint. */
export const shownKeys = (keys: 'Ctrl+S' | 'Ctrl+Shift+S' | 'Ctrl+Z' | 'Ctrl+Shift+Z'): string =>
  /^(Mac|iP)/.test(navigator.platform) ? keys.replace('Ctrl+Shift+', '⇧⌘').replace('Ctrl+', '⌘') : keys
