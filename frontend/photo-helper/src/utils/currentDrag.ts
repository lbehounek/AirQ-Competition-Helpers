/**
 * The photo being dragged right now.
 *
 * WHY: until a drop the browser tells only the TYPES of what is dragged, not the data. So
 * no cell could say whether it will replace a photo, take one, or make room between two;
 * all of them had the same green glow (2026-12-31).
 *
 * Only for what is shown. What a drop does is still decided by its own data
 * (`slotDropDispatch`), so a stale value here can never move a photo.
 */
import { useSyncExternalStore } from 'react';
import type { DragPayload } from './dragPayload';

let current: DragPayload | null = null;
const listeners = new Set<() => void>();

/** Note what is dragged; null when it ended. */
export function setCurrentDrag(next: DragPayload | null): void {
  if (next === current) return;
  current = next;
  // Any end counts, also one whose `dragend` never comes: the element of a photo that
  // moved is removed by the drop, and a removed element gets no event.
  for (const type of ['dragend', 'drop'] as const) {
    if (next) window.addEventListener(type, clear);
    else window.removeEventListener(type, clear);
  }
  listeners.forEach(listener => listener());
}
const clear = () => setCurrentDrag(null);

/** What is being dragged; the component renders again when it changes. */
export const useCurrentDrag = (): DragPayload | null => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  () => current,
);
