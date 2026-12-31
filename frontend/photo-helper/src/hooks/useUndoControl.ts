import { useCallback, useEffect, useRef, useState } from 'react';
import type { StepKind } from '../utils/sessionHistory';
import type { HistoryView, ShownStep } from './useSessionHistory';
import { useHistoryKeys } from './useHistoryKeys';
import { useStableCallback } from './useStableCallback';

/** The dialog stores a change 150 ms after the last move (`useDebouncedCommit`); this is safely later. */
const DIALOG_SETTLE_MS = 250;

/**
 * Steps that announce themselves: a photo has left the place where it was, or many photos
 * have changed at once. A photo moved by hand is seen by the user, and undo is in the bar.
 */
const ANNOUNCED: ReadonlySet<StepKind> = new Set([
  'toTurning', 'toTrack', 'toTray', 'delete', 'deleteUnused', 'removeNoPhoto', 'returnRemoved', 'placeAll',
  'shuffle', 'layout', 'applyToAll',
]);

type Direction = 'undo' | 'redo';

/** What to tell the user: a step was made, or it was just taken back. */
export interface UndoNews {
  what: 'done' | 'takenBack';
  step: ShownStep;
}

interface UndoControlInput {
  history: HistoryView;
  /** Take a step back or make it again; false when there was nothing to do. */
  undo: (stepId?: number) => boolean;
  redo: (stepId?: number) => boolean;
  /** A question or the export is open: undo must not change the sheets behind it. */
  blocked: boolean;
  /** A photo is open in the dialog, whose newest change may not be stored yet. */
  photoOpen: boolean;
  /** Called right after the session has changed. */
  onDone: () => void;
}

/**
 * Undo and redo by the buttons, the keys and the message, and what the message says.
 *
 * Driven by the history alone, so it also covers "Apply to all" in the photo dialog, which
 * knows nothing about it. With a photo open it waits for the change that is just being
 * made: otherwise Ctrl+Z right after a slider took back the step before, and the change
 * came in after it.
 */
export function useUndoControl({ history, undo, redo, blocked, photoOpen, onDone }: UndoControlInput) {
  const [takenBack, setTakenBack] = useState<ShownStep | null>(null);
  const [closedId, setClosedId] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Do it now. The step is read before, it is on the other side afterwards. */
  const perform = useStableCallback((direction: Direction, stepId?: number) => {
    if (blocked) return;
    const step = history[direction];
    if (!(direction === 'undo' ? undo(stepId) : redo(stepId))) return;
    setTakenBack(direction === 'undo' ? step : null);
    onDone();
  });

  const run = useStableCallback((direction: Direction, stepId?: number) => {
    clearTimeout(timer.current);
    if (photoOpen) timer.current = setTimeout(() => perform(direction, stepId), DIALOG_SETTLE_MS);
    else perform(direction, stepId);
  });

  useHistoryKeys(!blocked, run);

  // Steps the user came back to by undo were announced when they were made.
  const last = history.undo;
  const [newestId, setNewestId] = useState(0);
  if (last && last.id > newestId) setNewestId(last.id);

  let news: UndoNews | null = null;
  // Any other step ends the news about the one taken back.
  if (takenBack && takenBack.id === history.redo?.id) news = { what: 'takenBack', step: takenBack };
  else if (last && last.id >= newestId && last.id !== closedId && ANNOUNCED.has(last.kind)) news = { what: 'done', step: last };

  const closeNews = useCallback(() => {
    setTakenBack(null);
    setClosedId(last?.id ?? null);
  }, [last?.id]);

  return { run, news, closeNews };
}
