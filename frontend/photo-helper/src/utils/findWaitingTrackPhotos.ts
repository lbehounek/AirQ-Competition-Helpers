import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { isMissingOnSheets, removedAs, sheetKindOnMap, unreadablePicks, type UnreadablePick } from './mapWaiting';

/** Track photos of the map that are on no track sheet although nobody decided so. */
export interface WaitingTrackPhotos {
  /** In Candidates, mostly because their sheet was full. */
  inTray: ApiPhoto[];
  /** On a turning-point sheet: changed to a track photo on the map after they were placed. */
  onTurningSheets: ApiPhoto[];
  /**
   * Taken off a turning-point sheet and a track photo on the map now, but the sync could
   * not bring them back, for example because it could not read the picture.
   */
  removed: ApiPhoto[];
  /** Nowhere here, because the picture could not be read. */
  unreadable: UnreadablePick[];
}

/** All of them, in the order of the message. */
export const allWaitingTrack = ({ inTray, onTurningSheets, removed, unreadable }: WaitingTrackPhotos): UnreadablePick[] =>
  [...inTray, ...onTurningSheets, ...removed, ...unreadable];

/**
 * Photos picked on the map as track photos that the track PDF would miss.
 *
 * WHY: a track photo that did not fit went to Candidates and nothing said so. The PDF
 * was printed without it and the clean-up then offered to delete it as unused
 * (2026-12-29). Track letters do not shift as turning points do, but the answer sheet
 * has a line for a photo the crews never got.
 *
 * A photo the user took off a track sheet himself is not listed (`keptOff`). The
 * counterpart for turning points is `findWaitingTurningPhotos`.
 */
export function findWaitingTrackPhotos(
  session: Pick<ApiPhotoSession, 'mode' | 'sets' | 'setsTrack' | 'setsTurning' | 'candidates' | 'mapNotMeasured' | 'mapPicks' | 'removedMapPhotos'>,
  isPrecision: boolean,
): WaitingTrackPhotos {
  // Precision neither shows nor prints set 2.
  const photosOn = (sheets?: ApiPhotoSession['sets']): ApiPhoto[] =>
    [...(sheets?.set1.photos ?? []), ...(isPrecision ? [] : sheets?.set2.photos ?? [])];
  // One photo may lie on the sheets of both kinds, and then it is not missing.
  const onTrack = new Set(photosOn(session.mode === 'track' ? session.sets : session.setsTrack).map(p => p.id));
  // Only what the last sync brought: a photo not picked any more belongs on no sheet.
  const sent = new Set((session.mapPicks ?? []).filter(m => m.sent).map(m => m.photoId));
  const isTrackPick = (p: ApiPhoto) => sent.has(p.id) && sheetKindOnMap(session, p.id) === 'track';
  return {
    inTray: (session.candidates?.photos ?? []).filter(p => isMissingOnSheets(p, 'track')),
    onTurningSheets: photosOn(session.mode === 'turningpoint' ? session.sets : session.setsTurning)
      .filter(p => isTrackPick(p) && !onTrack.has(p.id)),
    removed: (session.removedMapPhotos ?? []).filter(p => removedAs(p) === 'turningpoint' && isTrackPick(p)),
    unreadable: unreadablePicks(session, 'track'),
  };
}
