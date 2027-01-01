import { useCallback, useMemo } from 'react';
import type { ApiPhotoSession } from '../types/api';
import { movePhotosToSheet, swapPhotos, takeOffSheets as takeOffSheetsPure, type SheetKey } from '../utils/movePhotos';
import { movePhotosToOtherKind, otherMode } from '../utils/placeFromTray';
import type { HistoryStep } from '../utils/sessionHistory';
import type { SheetDrop } from '../utils/sheetDrop';

/** `updateCurrentCompetition` of `useCompetitionSystem`, as far as a move needs it. */
type Edit = (
  updater: (session: ApiPhotoSession) => ApiPhotoSession,
  options: { step: () => HistoryStep | null },
) => Promise<boolean>;

/** What became of the photos of one move. */
export interface MoveOutcome {
  moved: number;
  /** No free place for them. */
  left: number;
  /** On the sheets of the other kind before the move. */
  already: number;
  /** Which photos found no free place, when it cannot be told from their order. */
  leftIds?: readonly string[];
}

/**
 * Moves of photos by the user, each one edit and one step for undo however many photos it
 * takes. What is free is looked up inside the edit, on the session of then: two quick
 * clicks both see the last free cell on screen.
 *
 * Each resolves with what became of the photos once the edit is on screen; it does not
 * wait for the save, which reports a failure itself.
 */
export function usePhotoMoves(edit: Edit, isPrecision: boolean) {
  /** A drop on a sheet: two photos change places, or some get in between. */
  const dropOnSheet = useCallback(async (setKey: SheetKey, drop: SheetDrop): Promise<void> => {
    let step: HistoryStep = { kind: 'swap', count: 2 };
    await edit(session => {
      if (drop.do === 'swap') {
        // With an unplaced photo it is not two photos on sheets that move, but one placed.
        if (session.candidates?.photos.some(p => p.id === drop.photoId)) step = { kind: 'place', count: 1 };
        return swapPhotos(session, drop.photoId, drop.withId, isPrecision);
      }
      const { session: next, moved } = movePhotosToSheet(session, drop.photoIds, setKey, isPrecision, drop.at);
      const fromTray = session.candidates?.photos.some(p => drop.photoIds.includes(p.id)) ?? false;
      step = drop.photoIds.length > 1
        ? { kind: moved > 0 ? 'toSheet' : 'move', count: moved || drop.photoIds.length, sheet: setKey }
        : { kind: fromTray ? 'place' : 'move', count: 1 };
      return next;
    }, { step: () => step });
  }, [edit, isPrecision]);

  /** Two chosen photos change places, without dragging. */
  const swapTwo = useCallback(async (idA: string, idB: string): Promise<void> => {
    await edit(session => swapPhotos(session, idA, idB, isPrecision), { step: () => ({ kind: 'swap', count: 2 }) });
  }, [edit, isPrecision]);

  /**
   * To the free places at the end of a sheet, as many as fit. Nothing is ever replaced: the
   * buttons name a sheet and no cell. They used to swap with the last photo of a full
   * sheet, which was then missing in the PDF without a question (2026-12-30).
   */
  const moveToSheet = useCallback(async (photoIds: readonly string[], setKey: SheetKey): Promise<MoveOutcome> => {
    let outcome: MoveOutcome = { moved: 0, left: 0, already: 0 };
    void edit(session => {
      const { session: next, moved, left } = movePhotosToSheet(session, photoIds, setKey, isPrecision);
      outcome = { moved, left, already: 0 };
      return next;
    }, {
      // One photo is seen landing; several are announced, with those that did not fit.
      step: () => (photoIds.length === 1
        ? { kind: 'place', count: 1 }
        : { kind: 'toSheet', count: outcome.moved, left: outcome.left, sheet: setKey }),
    });
    return outcome;
  }, [edit, isPrecision]);

  /** To the sheets of the other kind, which are not on screen. The screen stays where it is. */
  const moveToOtherKind = useCallback(async (photoIds: readonly string[]): Promise<MoveOutcome> => {
    let outcome: MoveOutcome = { moved: 0, left: 0, already: 0 };
    let mode: ApiPhotoSession['mode'] = 'turningpoint';
    void edit(session => {
      const { session: next, ...counts } = movePhotosToOtherKind(session, photoIds, isPrecision);
      outcome = counts;
      mode = otherMode(session.mode);
      return next;
    }, {
      step: () => ({
        kind: mode === 'track' ? 'toTrack' : 'toTurning', count: outcome.moved, left: outcome.left, already: outcome.already, mode,
      }),
    });
    return outcome;
  }, [edit, isPrecision]);

  /**
   * Photos on the sheets become unplaced and keep their edits; "no photo" cells disappear.
   * Nothing is deleted here (2026-12-31).
   */
  const takeOffSheets = useCallback(async (photoIds: readonly string[]): Promise<void> => {
    let step: HistoryStep = { kind: 'toTray' };
    await edit(session => {
      const { session: next, photos, placeholders } = takeOffSheetsPure(session, photoIds, isPrecision);
      step = photos > 0 ? { kind: 'toTray', count: photos } : { kind: 'removeNoPhoto', count: placeholders };
      return next;
    }, { step: () => step });
  }, [edit, isPrecision]);

  return useMemo(
    () => ({ dropOnSheet, swapTwo, moveToSheet, moveToOtherKind, takeOffSheets }),
    [dropOnSheet, swapTwo, moveToSheet, moveToOtherKind, takeOffSheets],
  );
}
export type PhotoMoves = ReturnType<typeof usePhotoMoves>;
