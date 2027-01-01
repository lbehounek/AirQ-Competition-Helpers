import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiPhotoSession } from '../types/api';
import {
  NO_CHANGES, addChanges, dropSettled, listChanges,
  type MapChange, type PrintedSheets, type UnseenChanges,
} from '../utils/mapChanges';
import { isOrderToldByNames, pointsOnRoute } from '../utils/mapWaiting';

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
  /** How many turning points were on the pages before that sync; null until it writes. */
  turningAtOpening: number | null;
}
const fresh = (competitionId: string | null): State =>
  ({ competitionId, unseen: { track: NO_CHANGES, turningpoint: NO_CHANGES }, version: 0, opening: true, turningAtOpening: null });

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
  /**
   * Whether a PDF with the sheets of `mode` has to wait for a confirmation. They may be the
   * ones not on screen; the caller has to show them then, or nobody could confirm.
   */
  isHeld: (mode: Mode) => boolean;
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
 * the sheets and looks at its result. With two exceptions:
 * - a PDF was asked for meanwhile, and that click was about the sheets from before it;
 * - the sync changed pages that already had turning points, and their names do not say
 *   the order. The new photo was placed by a guess and may be printed as FP, which
 *   nobody sees on the page (2026-12-30: going to the map to pick one more photo opens
 *   the editor anew, so the change came without a word).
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
      if (current.opening && current.turningAtOpening === null) {
        publish({ ...current, turningAtOpening: sheetsOf(before.session, 'turningpoint').size });
      }
      // The version starts the reading time again, so it moves only for a real change.
      if (unseen.track !== current.unseen.track || unseen.turningpoint !== current.unseen.turningpoint) {
        publish({ ...stateFor(after.id), unseen, version: current.version + 1 });
      }
    }
    return result;
  }, [getLive, sheetsOf, stateFor, publish]);

  const syncDone = useCallback(() => {
    const live = getLive();
    if (!live) return;
    const { id, session: { mode, sets, setsTurning, mapPicks } } = live;
    const current = stateFor(id);
    if (!current.opening) return;
    const pages = mode === 'turningpoint' ? sets : setsTurning;
    const isGuess = Boolean(current.turningAtOpening) && current.unseen.turningpoint.size > 0
      && pages !== undefined && !isOrderToldByNames(pages, pointsOnRoute({ mapPicks }));
    const unseen = pdfWaits.current > 0 ? current.unseen
      : { track: NO_CHANGES, turningpoint: isGuess ? current.unseen.turningpoint : NO_CHANGES };
    publish({ ...fresh(id), unseen, opening: false, version: current.version + 1 });
  }, [getLive, stateFor, publish]);

  const waitForPdf = useCallback(() => {
    pdfWaits.current++;
    return () => { pdfWaits.current--; };
  }, []);

  const isHeld = useCallback((mode: Mode) => {
    const live = getLive();
    if (!live) return false;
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
