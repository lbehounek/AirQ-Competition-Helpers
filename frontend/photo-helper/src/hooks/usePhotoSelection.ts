import { useMemo, useState } from 'react';
import type { ApiPhotoSession } from '../types/api';
import { sheetsOnScreen } from '../utils/movePhotos';
import { extendTo, NOTHING_SELECTED, onlyPresent, togglePhoto, type Selection } from '../utils/photoSelection';
import { useStableCallback } from './useStableCallback';

/** The keys held with a click, in a mouse event as well as in one of the keyboard. */
export interface HeldKeys { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }

/** What the photos need to know about the selection; all functions keep their identity. */
export interface PhotoSelection {
  ids: ReadonlySet<string>;
  /** A click selects instead of opening: something is selected, or "Select" was pressed. */
  isPicking: boolean;
  /** Takes a click on a photo when it is meant to select. False = it should open the photo. */
  click: (id: string, keys: HeldKeys) => boolean;
  toggle: (id: string) => void;
  /** Select up to `to`; `from` begins the range when nothing was picked yet. */
  extend: (from: string, to: string) => void;
  /** Photos a drag of this one takes along: all the selected ones when it is among them. */
  draggedWith: (id: string) => readonly string[];
  /** A photo was grabbed or a menu key pressed: go to the tools for the selection. */
  goToTools: () => void;
}

/** Id of the bar with the tools for the selection, see `SelectionBar`. */
export const SELECTION_TOOLS_ID = 'selection-tools';

/**
 * Photos selected on the sheets on screen and among the unplaced ones. A photo that is not
 * on screen any more (deleted, undone, the other kind of sheets) stops being selected.
 */
export function usePhotoSelection(session: ApiPhotoSession | null, isPrecision: boolean) {
  const [selection, setSelection] = useState<Selection>(NOTHING_SELECTED);
  const [isStarted, setIsStarted] = useState(false);

  const groups = useMemo(() => (session ? [
    sheetsOnScreen(isPrecision).flatMap(key => session.sets[key].photos.map(p => p.id)),
    (session.candidates?.photos ?? []).map(p => p.id),
  ] : []), [session, isPrecision]);
  const present = useMemo(() => new Set(groups.flat()), [groups]);
  const shown = onlyPresent(selection, present);
  if (shown !== selection) setSelection(shown);

  const isPicking = isStarted || shown.ids.size > 0;
  const toggle = useStableCallback((id: string) => setSelection(prev => togglePhoto(prev, id)));
  const extend = useStableCallback((from: string, to: string) => setSelection(prev => extendTo(prev, groups, to, from)));
  const click = useStableCallback((id: string, { ctrlKey, metaKey, shiftKey }: HeldKeys): boolean => {
    if (shiftKey) extend(id, id);
    else if (ctrlKey || metaKey || isPicking) toggle(id);
    else return false;
    return true;
  });
  const draggedWith = useStableCallback((id: string) => (shown.ids.has(id) ? groups.flat().filter(other => shown.ids.has(other)) : [id]));
  const goToTools = useStableCallback(() => {
    // The first one that takes the focus. The bar has a button only for narrow windows, which
    // comes first and is hidden elsewhere: Enter then did nothing (2027-01-01).
    for (const button of document.getElementById(SELECTION_TOOLS_ID)?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? []) {
      button.focus();
      if (document.activeElement === button) return;
    }
  });

  /** Select nothing but these; without any, selecting is over. */
  const keepOnly = useStableCallback((ids: readonly string[]) => {
    setSelection(ids.length === 0 ? NOTHING_SELECTED : { ids: new Set(ids), anchor: null, before: new Set(ids) });
    setIsStarted(false);
  });

  const forPhotos = useMemo<PhotoSelection>(() => ({
    ids: shown.ids,
    isPicking,
    click: (id, keys) => click(id, keys) ?? false,
    toggle,
    extend,
    draggedWith: id => draggedWith(id) ?? [id],
    goToTools,
  }), [shown.ids, isPicking, click, toggle, extend, draggedWith, goToTools]);

  return { forPhotos, start: () => setIsStarted(true), keepOnly, end: () => keepOnly([]) };
}
