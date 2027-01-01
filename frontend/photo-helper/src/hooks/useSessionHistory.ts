import { useCallback, useMemo, useRef, useState } from 'react';
import type { ApiPhotoSession } from '../types/api';
import {
  EMPTY_HISTORY, afterForeignChange, recordStep, rememberedSessions, takeStep,
  type HistoryEntry, type HistoryStep, type SessionHistory,
} from '../utils/sessionHistory';

/** A step as the screen needs it: its name, what its message says, and an id to tell it from the next one. */
export type ShownStep = Pick<HistoryEntry, 'id' | 'kind' | 'count' | 'mode' | 'sheet' | 'left' | 'already'>;

/** What the buttons and the message show. Null = there is nothing to take back or make again. */
export interface HistoryView {
  undo: ShownStep | null;
  redo: ShownStep | null;
}

const shown = (entry: HistoryEntry | undefined): ShownStep | null =>
  (entry
    ? { id: entry.id, kind: entry.kind, count: entry.count, mode: entry.mode, sheet: entry.sheet, left: entry.left, already: entry.already }
    : null);

/**
 * The undo history of the open competition. Returns `view` for the screen and `history`,
 * functions of a lasting identity that read and change it at once, without waiting for a
 * render: two quick edits, or an undo right after one, must see each other.
 *
 * It lives in the page only. After a reload there is nothing to undo, and the files of
 * removed photos go (`utils/removedPhotoFiles`).
 */
export function useSessionHistory() {
  const historyRef = useRef<SessionHistory>(EMPTY_HISTORY);
  const lastIdRef = useRef(0);
  const [view, setView] = useState<HistoryView>({ undo: null, redo: null });

  /** The only writer of the history. */
  const publish = useCallback((next: SessionHistory) => {
    if (next === historyRef.current) return;
    historyRef.current = next;
    const [undo, redo] = [shown(next.undo.at(-1)), shown(next.redo.at(-1))];
    setView(prev => (prev.undo?.id === undo?.id && prev.redo?.id === redo?.id ? prev : { undo, redo }));
  }, []);

  /** Note a step of the user that led from `before` to the present. */
  const record = useCallback((step: HistoryStep, before: ApiPhotoSession) => {
    publish(recordStep(historyRef.current, step, before, ++lastIdRef.current, Date.now()));
  }, [publish]);

  /** A change from the map or another bookkeeping of the app, see `afterForeignChange`. */
  const foreignChange = useCallback((before: ApiPhotoSession, after: ApiPhotoSession) => {
    publish(afterForeignChange(historyRef.current, before, after));
  }, [publish]);

  /**
   * Take one step back or make it again on `live`; returns the resulting session, or null
   * when there is nothing to do. With `stepId` only when that very step is the next one:
   * the button in a message must not take back something newer.
   */
  const take = useCallback((direction: 'undo' | 'redo', live: ApiPhotoSession, stepId?: number): ApiPhotoSession | null => {
    if (stepId !== undefined && historyRef.current[direction].at(-1)?.id !== stepId) return null;
    const taken = takeStep(historyRef.current, direction, live);
    if (!taken) return null;
    publish(taken.history);
    return taken.session;
  }, [publish]);

  const clear = useCallback(() => publish(EMPTY_HISTORY), [publish]);

  /** Sessions that can come back: their pictures and files have to stay. */
  const remembered = useCallback(() => rememberedSessions(historyRef.current), []);

  // Apart from `view`, so that a new step does not change the identity of every function
  // of the session built on these.
  const history = useMemo(() => ({ record, foreignChange, take, clear, remembered }),
    [record, foreignChange, take, clear, remembered]);
  return { view, history };
}
