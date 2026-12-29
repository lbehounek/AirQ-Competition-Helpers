import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiPhotoSession } from '../types/api';
import {
  NO_CHANGES, addChanges, dropSettled, listChanges,
  type MapChange, type PrintedSheets, type UnseenChanges,
} from '../utils/mapChanges';

type Mode = ApiPhotoSession['mode'];
/** The open competition, or null; only what is needed here. */
type Live = { id: string; session: ApiPhotoSession } | null;

interface State {
  competitionId: string | null;
  /** Per mode: a change on the sheets that are not on screen waits until they are. */
  unseen: Record<Mode, UnseenChanges>;
  /** Goes up with every change, so that a confirmation can say what it is about. */
  version: number;
  /** Before the end of the first sync of the opened editor. */
  opening: boolean;
}
const fresh = (competitionId: string | null): State =>
  ({ competitionId, unseen: { track: NO_CHANGES, turningpoint: NO_CHANGES }, version: 0, opening: true });

export interface MapChanges {
  /**
   * Wrap a function by which the sync writes into the session. Only those: what the
   * user does himself he has seen.
   */
  watch: <A extends unknown[], R>(write: (...args: A) => R) => (...args: A) => R;
  /** One sync is over. */
  syncDone: () => void;
  /** A PDF waits for the sync until the returned function is called. */
  waitForPdf: () => () => void;
  /** Whether the PDF of the live session has to wait for a confirmation. */
  isHeld: () => boolean;
  /** What to show now, for the mode on screen. */
  changes: MapChange[];
  version: number;
  /** The user has seen the changes of this version; an older one is ignored. */
  confirm: (version: number) => void;
}

/**
 * Collects what syncs from the map changed on the sheets and holds the PDF until the
 * user confirms it (2026-12-29). The rules are in `utils/mapChanges`.
 *
 * The first sync of an opened editor is not announced: the user has only just come to
 * the sheets and looks at its result. Unless a PDF was asked for meanwhile, because
 * that click was about the sheets from before it.
 *
 * `getLive` must return the session as it is at that moment, and a wrapped function
 * must change it before it first awaits, as `updateCurrentCompetition` does. That is
 * what tells the changes of the sync apart from edits the user makes while it runs.
 */
export function useMapChanges(
  getLive: () => Live,
  sheetsOf: (session: ApiPhotoSession, mode: Mode) => PrintedSheets,
  competitionId: string | null,
  session: ApiPhotoSession | null,
): MapChanges {
  const [state, setState] = useState<State>(() => fresh(null));
  // The sync and the PDF read it between renders.
  const stateRef = useRef(state);
  const pdfWaits = useRef(0);
  const publish = useCallback((next: State) => {
    stateRef.current = next;
    setState(next);
  }, []);
  /** The state for this competition; changes of another one are forgotten. */
  const stateFor = useCallback((id: string): State =>
    (stateRef.current.competitionId === id ? stateRef.current : fresh(id)), []);

  const watch = useCallback(<A extends unknown[], R>(write: (...args: A) => R) => (...args: A): R => {
    const before = getLive();
    const result = write(...args);
    const after = getLive();
    if (before && after && before.id === after.id && before.session !== after.session) {
      const current = stateFor(after.id);
      const add = (mode: Mode) =>
        addChanges(current.unseen[mode], sheetsOf(before.session, mode), sheetsOf(after.session, mode));
      const unseen = { track: add('track'), turningpoint: add('turningpoint') };
      // The version starts the reading time again, so it moves only for a real change.
      if (unseen.track !== current.unseen.track || unseen.turningpoint !== current.unseen.turningpoint) {
        publish({ ...current, unseen, version: current.version + 1 });
      }
    }
    return result;
  }, [getLive, sheetsOf, stateFor, publish]);

  const syncDone = useCallback(() => {
    const id = getLive()?.id;
    if (!id) return;
    const current = stateFor(id);
    if (!current.opening) return;
    publish(pdfWaits.current > 0
      ? { ...current, opening: false, version: current.version + 1 }
      : { ...fresh(id), opening: false });
  }, [getLive, stateFor, publish]);

  const waitForPdf = useCallback(() => {
    pdfWaits.current++;
    return () => { pdfWaits.current--; };
  }, []);

  const isHeld = useCallback(() => {
    const live = getLive();
    if (!live) return false;
    const { mode } = live.session;
    const current = stateFor(live.id);
    const held = listChanges(current.unseen[mode], sheetsOf(live.session, mode)).length > 0;
    // A PDF must never wait for a message that is not shown.
    if (held && current.opening) publish({ ...current, opening: false });
    return held;
  }, [getLive, stateFor, sheetsOf, publish]);

  const confirm = useCallback((version: number) => {
    const current = stateRef.current;
    const mode = getLive()?.session.mode;
    if (!mode || current.version !== version) return;
    publish({ ...current, unseen: { ...current.unseen, [mode]: NO_CHANGES }, version: version + 1 });
  }, [getLive, publish]);

  // After the user's own edits: see `dropSettled`. The version stays, because nothing
  // was added that the user has not read.
  useEffect(() => {
    const current = stateRef.current;
    if (!session || current.competitionId !== competitionId) return;
    const drop = (mode: Mode) =>
      (current.unseen[mode].size > 0 ? dropSettled(current.unseen[mode], sheetsOf(session, mode)) : current.unseen[mode]);
    const unseen = { track: drop('track'), turningpoint: drop('turningpoint') };
    if (unseen.track !== current.unseen.track || unseen.turningpoint !== current.unseen.turningpoint) publish({ ...current, unseen });
  }, [session, competitionId, sheetsOf, publish]);

  const changes = useMemo(
    () => (session && !state.opening && state.competitionId === competitionId
      ? listChanges(state.unseen[session.mode], sheetsOf(session, session.mode))
      : []),
    [state, session, competitionId, sheetsOf],
  );
  return { watch, syncDone, waitForPdf, isHeld, changes, version: state.version, confirm };
}
