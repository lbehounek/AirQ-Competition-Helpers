import { useState } from 'react';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { keepFocusNear } from '../utils/keepFocus';
import { sheetsOnScreen, type SheetKey } from '../utils/movePhotos';
import { otherMode } from '../utils/placeFromTray';
import type { MoveOutcome, PhotoMoves } from './usePhotoMoves';
import type { usePhotoSelection } from './usePhotoSelection';
import { useStableCallback } from './useStableCallback';

/** Why photos stayed where they were, when none of them could move. */
export interface Refusal {
  why: 'full' | 'already';
  /** The sheet, or the kind of sheets that are not on screen. */
  where: SheetKey | ApiPhotoSession['mode'];
  count: number;
}

/** Which tools for the selected photos make sense now. */
export interface SelectionTools {
  count: number;
  toSheet: Record<SheetKey, boolean>;
  toTray: boolean;
  toOtherKind: boolean;
  swap: boolean;
  delete: boolean;
}

interface PlacementInput {
  session: ApiPhotoSession | null;
  isPrecision: boolean;
  moves: PhotoMoves;
  /** Delete unplaced photos, as one step. */
  deletePhoto: (photoId: string) => Promise<unknown>;
  deletePhotos: (photoIds: string[]) => Promise<unknown>;
  selection: ReturnType<typeof usePhotoSelection>;
}

/** The refusal of a move, null when at least one photo has moved. */
const refusalOf = ({ moved, left, already }: MoveOutcome, where: Refusal['where']): Refusal | null =>
  moved > 0 || left + already === 0 ? null : { why: left > 0 ? 'full' : 'already', where, count: left || already };

/**
 * Where the user sends photos by buttons and keys, one or all the selected ones: what it
 * does, what the message says when it cannot be done, and what stays selected.
 */
export function usePlacement({ session, isPrecision, moves, deletePhoto, deletePhotos, selection }: PlacementInput) {
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const { ids } = selection.forPhotos;

  const selectedOn = (photos: readonly ApiPhoto[] = []) => photos.filter(p => ids.has(p.id));
  const onSheet = {
    set1: selectedOn(session?.sets.set1.photos),
    set2: isPrecision ? [] : selectedOn(session?.sets.set2.photos),
  };
  const inTray = selectedOn(session?.candidates?.photos);
  const onSheets = [...onSheet.set1, ...onSheet.set2];

  const tools: SelectionTools = {
    count: ids.size,
    toSheet: { set1: ids.size > onSheet.set1.length, set2: ids.size > onSheet.set2.length },
    toTray: onSheets.length > 0,
    toOtherKind: [...onSheets, ...inTray].some(p => !p.isPlaceholder),
    // Two unplaced photos have no places to exchange.
    swap: ids.size === 2 && onSheets.length > 0,
    // Photos on the sheets are never deleted, only taken off, and "delete" must not do
    // something else to each half of the selection.
    delete: inTray.length > 0 && onSheets.length === 0,
  };

  /** To a sheet. One photo without the selection, or all the selected ones. */
  const toSheet = useStableCallback(async (photoIds: readonly string[], setKey: SheetKey) => {
    const outcome = await moves.moveToSheet(photoIds, setKey);
    setRefusal(refusalOf(outcome, setKey));
    return outcome;
  });
  const toOtherKind = useStableCallback(async (photoIds: readonly string[]) => {
    if (!session) return undefined;
    const where = otherMode(session.mode);
    const outcome = await moves.moveToOtherKind(photoIds);
    setRefusal(refusalOf(outcome, where));
    return outcome;
  });
  /** One unplaced photo by the buttons under it, which then leave with it. */
  const fromTray = {
    toSheet: (photoId: string, setKey: SheetKey) => {
      keepFocusNear(photoId);
      void toSheet([photoId], setKey);
    },
    toOtherKind: (photoId: string) => {
      keepFocusNear(photoId);
      void toOtherKind([photoId]);
    },
    /** Delete, also the others selected there. */
    delete: (photoId: string) => {
      keepFocusNear(photoId);
      const photoIds = withSelected(photoId, inTray);
      // Apart, because the message about more photos speaks of unused ones.
      void (photoIds.length > 1 ? deletePhotos(photoIds) : deletePhoto(photoId));
    },
  };

  /**
   * After a tool was used: selecting is over, unless some photos found no place. Those stay
   * selected, so that they can be sent elsewhere right away. The button that had the focus
   * is gone then, so it goes to the first photo that was selected.
   */
  const finish = (staying: readonly string[]) => {
    if (staying.length === 0) keepFocusNear([...ids][0], { itself: true });
    selection.keepOnly(staying);
  };
  const selected = [...ids];

  /** The tools for the selected photos. */
  const forSelected = {
    toSheet: async (setKey: SheetKey) => {
      const incoming = [...sheetsOnScreen(isPrecision).filter(key => key !== setKey).flatMap(key => onSheet[key]), ...inTray];
      const outcome = await toSheet(selected, setKey);
      // Those that fit are the first ones, see `movePhotosToSheet`.
      if (outcome && outcome.moved > 0) finish(incoming.slice(outcome.moved).map(p => p.id));
    },
    // Not waited for: the change is on screen at once, and only its save takes time.
    toTray: () => {
      void moves.takeOffSheets(selected);
      finish([]);
    },
    toOtherKind: async () => {
      const outcome = await toOtherKind(selected);
      // Otherwise the message says why, and nothing has changed.
      if (outcome && outcome.moved > 0) finish(outcome.leftIds ?? []);
    },
    swap: () => {
      void moves.swapTwo(selected[0], selected[1]);
      finish([]);
    },
    delete: () => {
      void deletePhotos(inTray.map(p => p.id));
      finish([]);
    },
  };

  /**
   * Delete pressed on a photo, or its X: also for the others selected in the same place, as
   * everywhere else. What is selected in the other place stays.
   */
  const withSelected = (photoId: string, there: readonly ApiPhoto[]) =>
    (there.some(p => p.id === photoId) ? there.map(p => p.id) : [photoId]);
  const takeOff = useStableCallback((photoId: string) => { void moves.takeOffSheets(withSelected(photoId, onSheets)); });

  return {
    tools, forSelected, fromTray, takeOff, endSelecting: useStableCallback(() => finish([])),
    refusal, closeRefusal: () => setRefusal(null),
  };
}
