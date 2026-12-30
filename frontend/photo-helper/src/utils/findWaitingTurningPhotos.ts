import { PM_PHOTO_ID_PREFIX } from '@airq/shared-handoff';
import type { ApiPhotoSession } from '../types/api';
import { getGridCapacity } from './getGridCapacity';
import { removedAs, unreadablePicks, type UnreadablePick } from './mapWaiting';

export interface WaitingTurningPhotos {
  /** Map photos marked as turning points that are in the tray, on no sheet. */
  ids: string[];
  /**
   * Map photos marked as turning points that lie on a track sheet: they were put
   * there as track photos and changed on the map afterwards.
   */
  onTrackSheets: string[];
  /**
   * The same, but the user has taken them off the track sheet since, and the sync could
   * not bring them to the turning points, for example because it could not read the
   * picture. Those he removed as turning points are his decision and are not here.
   */
  removed: string[];
  /** Turning points of the map that are nowhere here, because the picture could not be read. */
  unreadable: UnreadablePick[];
  /**
   * The opposite: map photos on a turning-point sheet that the map does not mark as
   * turning points (now a track photo, not chosen, or deleted there). They are printed
   * as TPn all the same, and shift the numbers after them.
   */
  unmarked: string[];
  /** Whether a turning-point page is full, so that they could not get on it. */
  pageFull: boolean;
  /** How many photos one turning-point page takes. */
  limit: number;
}

/**
 * Turning-point photos of the map that are on no turning-point sheet: they wait in
 * the candidate tray, or they still lie on a track sheet.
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
 *
 * A placed photo has no flag, so for the track sheets the answer comes from
 * `mapNotMeasured`, which every sync writes: the picks that are turning points. The
 * check of the track labels lists the same photos, but only before the TRACK PDF.
 * The same field tells which placed photos stopped being turning points (2026-12-29).
 */
export function findWaitingTurningPhotos(
  session: Pick<ApiPhotoSession, 'mode' | 'sets' | 'setsTrack' | 'setsTurning' | 'candidates' | 'mapNotMeasured' | 'mapPicks' | 'removedMapPhotos'>,
  isPrecision: boolean,
): WaitingTurningPhotos {
  const limit = getGridCapacity({ mode: 'turningpoint' }, isPrecision);
  const sheets = session.mode === 'turningpoint' ? session.sets : session.setsTurning;
  // Precision neither shows nor prints set 2.
  const printed = (of: typeof sheets) => (isPrecision ? [of?.set1] : [of?.set1, of?.set2]);
  const pages = printed(sheets);
  const trackPages = printed(session.mode === 'turningpoint' ? session.setsTrack : session.sets);
  const turningOnMap = new Set(session.mapNotMeasured);
  // Absent until a sync has read the map: then nobody knows, and nothing is claimed.
  const mapIsKnown = session.mapNotMeasured !== undefined;
  return {
    ids: (session.candidates?.photos ?? [])
      .filter(p => p.flag === 'pick-turning' && p.id.startsWith(PM_PHOTO_ID_PREFIX))
      .map(p => p.id),
    onTrackSheets: trackPages
      .flatMap(page => page?.photos ?? [])
      .filter(p => turningOnMap.has(p.id))
      .map(p => p.id),
    removed: (session.removedMapPhotos ?? [])
      .filter(p => removedAs(p) === 'track' && turningOnMap.has(p.id))
      .map(p => p.id),
    unreadable: unreadablePicks(session, 'turningpoint'),
    unmarked: (mapIsKnown ? pages : [])
      .flatMap(page => page?.photos ?? [])
      .filter(p => p.id.startsWith(PM_PHOTO_ID_PREFIX) && !turningOnMap.has(p.id))
      .map(p => p.id),
    pageFull: pages.some(page => (page?.photos.length ?? 0) >= limit),
    limit,
  };
}
