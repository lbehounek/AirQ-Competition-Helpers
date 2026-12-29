import { PM_PHOTO_ID_PREFIX } from '@airq/shared-handoff';
import type { ApiPhotoSession } from '../types/api';
import { getGridCapacity } from './getGridCapacity';

export interface WaitingTurningPhotos {
  /** Map photos marked as turning points that are in the tray, on no sheet. */
  ids: string[];
  /** Whether a turning-point page is full, so that they could not get on it. */
  pageFull: boolean;
  /** How many photos one turning-point page takes. */
  limit: number;
}

/**
 * Turning-point photos the map sent that wait in the candidate tray.
 *
 * WHY it matters: turning points are labelled by their order and the last photo is
 * always FP. When the map sends ten to a precision sheet of nine, the tenth waits
 * in the tray, the sheet looks complete and its ninth photo is printed as FP
 * although it is TP8 (review of LPH-25, 2026-12-29). Rally does the same past 20,
 * and past 10 on the page the user's split chose, where it also shifts the numbers
 * of everything after the missing photo.
 *
 * Derived from the session and not counted during the import: the photos may wait
 * from an earlier visit, and the answer changes as soon as one is placed.
 *
 * It looks at the turning-point sheets in both modes, because the map fills them
 * while the user looks at track photos. The mark is the `pick-turning` flag, which
 * every sync renews. Only `pm-` photos count: about files the user added
 * themselves nobody said that they belong on the sheet.
 */
export function findWaitingTurningPhotos(
  session: Pick<ApiPhotoSession, 'mode' | 'sets' | 'setsTurning' | 'candidates'>,
  isPrecision: boolean,
): WaitingTurningPhotos {
  const limit = getGridCapacity({ mode: 'turningpoint' }, isPrecision);
  const sheets = session.mode === 'turningpoint' ? session.sets : session.setsTurning;
  // Precision neither shows nor prints set 2.
  const pages = isPrecision ? [sheets?.set1] : [sheets?.set1, sheets?.set2];
  return {
    ids: (session.candidates?.photos ?? [])
      .filter(p => p.flag === 'pick-turning' && p.id.startsWith(PM_PHOTO_ID_PREFIX))
      .map(p => p.id),
    pageFull: pages.some(page => (page?.photos.length ?? 0) >= limit),
    limit,
  };
}
