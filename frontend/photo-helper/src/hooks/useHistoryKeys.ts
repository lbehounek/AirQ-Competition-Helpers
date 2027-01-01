import { useEffect } from 'react';

/** Inputs in which nothing is typed: Ctrl+Z has no meaning of its own there. */
const NOT_TYPED = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'image'];

/** Whether the key is pressed where text is written, and so belongs to that text. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const field = target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
  return field !== null && !(field instanceof HTMLInputElement && NOT_TYPED.includes(field.type));
}

/** Whether a menu is open: it covers the page, so nobody would see what was taken back. */
const isInMenu = (target: EventTarget | null): boolean => target instanceof Element && target.closest('[role="menu"]') !== null;

/**
 * What a key press asks for: Ctrl+Z back, Ctrl+Shift+Z or Ctrl+Y again, on a Mac with Cmd.
 *
 * By `key`, not `code`: on a Czech keyboard Z and Y have changed places, and the user goes
 * by what is printed on them.
 */
export function historyKey(event: KeyboardEvent): 'undo' | 'redo' | null {
  if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) || isTyping(event.target) || isInMenu(event.target)) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  return key === 'y' && !event.shiftKey ? 'redo' : null;
}

/** The keys of a step for its button, as they are called on this computer, and for a screen reader. */
export function historyShortcut(direction: 'undo' | 'redo'): { shown: string; aria: string } {
  const isUndo = direction === 'undo';
  // Deprecated, but the only way all browsers know; wrong at worst in a tooltip.
  if (/^(Mac|iP)/.test(navigator.platform)) return isUndo ? { shown: '⌘Z', aria: 'Meta+Z' } : { shown: '⇧⌘Z', aria: 'Meta+Shift+Z' };
  return isUndo ? { shown: 'Ctrl+Z', aria: 'Control+Z' } : { shown: 'Ctrl+Shift+Z', aria: 'Control+Shift+Z' };
}

/** Call `onKey` for undo and redo keys pressed anywhere on the page while `enabled`. */
export function useHistoryKeys(enabled: boolean, onKey: (direction: 'undo' | 'redo') => void): void {
  useEffect(() => {
    if (!enabled) return;
    const listener = (event: KeyboardEvent) => {
      const direction = historyKey(event);
      if (!direction) return;
      // Firefox would undo the last text field instead.
      event.preventDefault();
      onKey(direction);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [enabled, onKey]);
}
