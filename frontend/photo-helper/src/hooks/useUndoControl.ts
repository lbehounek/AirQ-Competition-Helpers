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
  'toTurning', 'toTrack', 'toTray', 'toSheet', 'swap', 'delete', 'deleteUnused', 'removeNoPhoto', 'returnRemoved', 'placeAll',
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
  /** The last thing done was an undo; the step it took back is the next one to be made again. */
  const [tookBack, setTookBack] = useState(false);
  const [closedId, setClosedId] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Presses waiting for the dialog. Every one counts: the second of two quick ones used to replace the first (2026-12-31). */
  const waiting = useRef<Array<{ direction: Direction; stepId?: number }>>([]);

  /** Do what waits, in the order it was asked for. */
  const perform = useStableCallback(() => {
    timer.current = undefined;
    for (const { direction, stepId } of waiting.current.splice(0)) {
      if (blocked || !(direction === 'undo' ? undo(stepId) : redo(stepId))) continue;
      setTookBack(direction === 'undo');
      onDone();
    }
  });

  const run = useStableCallback((direction: Direction, stepId?: number) => {
    waiting.current.push({ direction, stepId });
    if (!photoOpen) {
      clearTimeout(timer.current);
      perform();
    // From the first press on. Started anew by each one, a held key would do nothing until let go.
    } else timer.current ??= setTimeout(perform, DIALOG_SETTLE_MS);
  });

  useHistoryKeys(!blocked, run);

  // Steps the user came back to by undo were announced when they were made.
  const last = history.undo;
  const [newestId, setNewestId] = useState(0);
  if (last && last.id > newestId) setNewestId(last.id);

  let news: UndoNews | null = null;
  // Any other step ends the news about the one taken back.
  if (tookBack && history.redo) news = { what: 'takenBack', step: history.redo };
  else if (last && last.id >= newestId && last.id !== closedId && ANNOUNCED.has(last.kind)) news = { what: 'done', step: last };

  const closeNews = useCallback(() => {
    setTookBack(false);
    setClosedId(last?.id ?? null);
  }, [last?.id]);

  return { run, news, closeNews };
}
