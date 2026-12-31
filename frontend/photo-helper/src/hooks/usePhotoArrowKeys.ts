import { useEffect } from 'react';

/** Controls for which the arrow keys have their own meaning. */
const OWNS_ARROWS = 'input, textarea, select, [contenteditable="true"], [role="slider"], [role="listbox"], [role="menu"]';

/**
 * Whether an arrow key press may go to the previous / next photo.
 *
 * WHY it is asked (bug of 2026-12-31): the listener sits on the window, so it also got
 * the arrows pressed on a slider. "Brightness, right, right, right" then changed one
 * step on three photos in a row, and nobody noticed before printing. The focus is
 * checked as well as `defaultPrevented`, because a slider at the end of its range and a
 * text field do not prevent anything. With a modifier the key belongs to the browser
 * (Alt+Left is Back) or to the system.
 */
export function arrowMovesPhoto(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  return !(event.target instanceof Element && event.target.closest(OWNS_ARROWS));
}

/** While `enabled`, ArrowLeft / ArrowRight call `navigate` with -1 / 1. */
export function usePhotoArrowKeys(enabled: boolean, navigate: (dir: -1 | 1) => void): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      const dir = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : null;
      if (dir === null || !arrowMovesPhoto(event)) return;
      event.preventDefault();
      navigate(dir);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, navigate]);
}
