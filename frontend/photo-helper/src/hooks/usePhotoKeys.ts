import type { KeyboardEvent, MouseEvent } from 'react';
import { useSelection } from '../contexts/SelectionContext';

interface PhotoKeysInput {
  id: string;
  /** Missing where there is nothing to open, a "no photo" cell. */
  onOpen?: () => void;
  onRemove: () => void;
}

/**
 * What a click and the keys do on a photo, the same on a sheet and among the unplaced ones.
 *
 * Normally a click, Enter or Space opens it and Delete removes it; with Ctrl (Cmd) a click
 * or Space selects it, with Shift up to it. While photos are being selected, a click and
 * Space select, and Enter goes to the tools for the selected ones, so that the way there
 * does not lead through every photo of the page.
 */
export function usePhotoKeys({ id, onOpen, onRemove }: PhotoKeysInput) {
  const { isPicking, click, toggle, extend, goToTools } = useSelection();
  return {
    onClick: (e: MouseEvent) => { if (!click(id, e)) onOpen?.(); },
    // Shift with a click selects text as well, across half of the page.
    onMouseDown: (e: MouseEvent) => { if (e.shiftKey) e.preventDefault(); },
    onKeyDown: (e: KeyboardEvent) => {
      const { key, altKey, shiftKey } = e;
      const hasCtrl = e.ctrlKey || e.metaKey;
      if (altKey) return;
      if (key === ' ') {
        e.preventDefault(); // It would scroll the page.
        if (shiftKey) extend(id, id);
        else if (hasCtrl || isPicking) toggle(id);
        else onOpen?.();
      } else if (key === 'Enter' && !hasCtrl) {
        e.preventDefault();
        if (isPicking) goToTools();
        else onOpen?.();
      } else if ((key === 'Delete' || key === 'Backspace') && !hasCtrl) {
        e.preventDefault();
        onRemove();
      }
    },
  };
}
