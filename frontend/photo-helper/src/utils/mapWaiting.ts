/**
 * Photos from the map that are on no sheet: whose decision that is, and when they get
 * on one after all (third review, 2026-12-29).
 *
 * `ApiPhoto.keptOff` is the answer to "whose decision". The user took the photo off a
 * track sheet, or off a turning-point sheet, and it is a decision about THAT kind only.
 * Without it two different things looked the same in Candidates and among the removed
 * photos:
 *
 *  - a photo the user put aside: the sync must neither place it nor throw it away,
 *  - a photo that found no room, or that the map has made a photo of the other kind
 *    since: it is missing on its sheet, and somebody has to be told.
 *
 * Pure, and it knows nothing about moving photos between two sheets: that is
 * `mapSyncRules`, which uses this.
 */
import { PM_PHOTO_ID_PREFIX, whereEditorHolds } from '@airq/shared-handoff';
import type { ApiPhoto, ApiPhotoSession, CandidateFlag } from '../types/api';

type Mode = ApiPhotoSession['mode'];
type SetKey = 'set1' | 'set2';

/** The kind of sheet the map means a photo for, as of the last sync. */
export const sheetKindOnMap = (session: Pick<ApiPhotoSession, 'mapNotMeasured'>, photoId: string): Mode =>
  (session.mapNotMeasured?.includes(photoId) ? 'turningpoint' : 'track');

/**
 * Copy of `photo` without the keys that mean something only off the sheets. *Removed*,
 * not set to `undefined`: they are absent on every photo of a sheet on disk, so what is
 * in memory and what is stored stay the same.
 */
export function withoutTrayKeys(photo: ApiPhoto): Omit<ApiPhoto, 'flag' | 'returnedFromSet2' | 'keptOff'> {
  const stripped = { ...photo };
  delete stripped.flag;
  delete stripped.returnedFromSet2;
  delete stripped.keptOff;
  return stripped;
}

/**
 * Whether the photo waits in Candidates after having been on a sheet. It was safe
 * there when the map stopped sending it, so it must not disappear from here for that:
 * its picture would be deleted with it.
 */
export const wasOnSheet = (photo: ApiPhoto): boolean =>
  photo.keptOff !== undefined || photo.returnedFromSet2 === true;

/** Ids of the photos on any sheet of either kind. */
export const onAnySheet = (session: Pick<ApiPhotoSession, 'sets' | 'setsTrack' | 'setsTurning'>): ReadonlySet<string> =>
  new Set([session.sets, session.setsTrack, session.setsTurning]
    .flatMap(sets => [...(sets?.set1?.photos ?? []), ...(sets?.set2?.photos ?? [])]).map(p => p.id));

/**
 * The flag of a tray photo the map does not send any more. Its category came from the map or
 * from the sheet it lay on. With `pick-turning` kept, the question before the PDF called it a
 * turning point from the map for good, and nothing on the map could stop that.
 */
export const flagWhenUnsent = (flag: CandidateFlag | undefined): CandidateFlag | undefined =>
  (flag === 'pick-turning' || flag === 'pick-track' ? 'pick' : flag);

/**
 * `next`, which an undo or a redo made of `live`, with every map photo in Candidates marked
 * that is on a sheet in `live`, or that was on one before.
 *
 * WHY: they come back as they were before they were placed, so nothing said that they had
 * been on a sheet. The map promises that such a photo stays here when it is un-picked or
 * deleted there. After "Place on sheets", an un-pick and Ctrl+Z, the next look at the map
 * took it for one that had only waited: it was gone without a word, and with it the last
 * copy of its file (2026-12-31).
 *
 * Marked also while the map sends the photo: what is known here may be older than what the
 * user has just done in the other window. The mark is the one of precision's set 2 and not
 * `keptOff`, which says that the user does not want the photo on that kind of sheet. It
 * silences the question before the PDF, and here nobody decided that.
 *
 * One the map is known not to send gets the flag of the sync, too. Otherwise the sync
 * would change the photo, which ends the history, and nothing could be made again.
 */
export function withPlacedMarked(live: ApiPhotoSession, next: ApiPhotoSession): ApiPhotoSession {
  if (!next.candidates) return next;
  // Marked in `live`, because an undo of the next older step brings back a photo without it.
  const placed = new Set([...onAnySheet(live), ...(live.candidates?.photos ?? []).filter(wasOnSheet).map(p => p.id)]);
  const unsent = new Set((next.mapPicks ?? []).filter(m => !m.sent).map(m => m.photoId));
  const photos = next.candidates.photos.map((photo): ApiPhoto => {
    if (!photo.id.startsWith(PM_PHOTO_ID_PREFIX) || !(placed.has(photo.id) || wasOnSheet(photo))) return photo;
    return {
      ...photo,
      ...(wasOnSheet(photo) ? {} : { returnedFromSet2: true }),
      ...(unsent.has(photo.id) ? { flag: flagWhenUnsent(photo.flag) } : {}),
    };
  });
  return { ...next, candidates: { photos } };
}

/**
 * What a removal from Candidates is about. The kind the map means the photo for, except
 * for one that was taken off the other kind of sheet and is thrown away while those
 * sheets are still on screen. That is one decision in two steps ("this is no track
 * photo"), and it says nothing about the turning points, where the photo now belongs.
 */
export function keptOffWhenRemovedFromTray(session: ApiPhotoSession, photo: ApiPhoto): Mode {
  return photo.keptOff === session.mode ? photo.keptOff : sheetKindOnMap(session, photo.id);
}

/** The kind a removed photo is kept off. Stored without it, the category it had then. */
export const removedAs = (photo: ApiPhoto): Mode =>
  photo.keptOff ?? (photo.flag === 'pick-turning' ? 'turningpoint' : 'track');

/**
 * End the removal of a photo that the map now means for the OTHER kind of sheet: it was
 * taken off the track sheet, and it is a turning point (2026-12-29: it was missing among
 * them without a word, and the photo before it was printed as FP). Returns the session
 * without it and the photo with its edits, or null when the removal holds.
 */
export function endRemovalFromOtherKind(
  session: ApiPhotoSession, photoId: string, kind: Mode,
): { session: ApiPhotoSession; photo: ApiPhoto } | null {
  const removed = session.removedMapPhotos ?? [];
  const found = removed.find(p => p.id === photoId);
  if (!found || removedAs(found) === kind) return null;
  const next = { ...session };
  if (removed.length > 1) next.removedMapPhotos = removed.filter(p => p.id !== photoId);
  else delete next.removedMapPhotos;
  const photo = { ...found };
  delete photo.keptOff;
  return { session: next, photo };
}

/** Whether a photo in Candidates is one the map means for the sheets of `kind`. */
const isPickFor = (photo: ApiPhoto, kind: Mode): boolean =>
  photo.id.startsWith(PM_PHOTO_ID_PREFIX) && photo.flag === (kind === 'track' ? 'pick-track' : 'pick-turning');

/** Whether a photo in Candidates is missing on the sheets of `kind` without the user's doing. */
export const isMissingOnSheets = (photo: ApiPhoto, kind: Mode): boolean =>
  isPickFor(photo, kind) && photo.keptOff !== kind;

/** A photo of the map that is not here, with the name the map gives it. */
export type UnreadablePick = Pick<ApiPhoto, 'id' | 'filename'>;

/**
 * Photos the map sends for the sheets of `kind` that are nowhere in the editor: on no
 * sheet of either kind, not in Candidates and not among the removed ones. The import
 * brings every other one, so the picture of these could not be read.
 *
 * WHY: only the console said so, and the PDF was printed without them (2026-12-30).
 *
 * Call it after a sync. While one is running, the photos it has not brought yet look the
 * same.
 */
export const unreadablePicks = (
  session: Pick<ApiPhotoSession, 'sets' | 'setsTrack' | 'setsTurning' | 'candidates' | 'removedMapPhotos' | 'mapNotMeasured' | 'mapPicks'>,
  kind: Mode,
): UnreadablePick[] =>
  (session.mapPicks ?? [])
    .filter(m => m.sent && sheetKindOnMap(session, m.photoId) === kind && whereEditorHolds(session, m.photoId) === null)
    .map(m => ({ id: m.photoId, filename: m.filename ?? m.photoId }));

/**
 * Candidates without the photos the map means for the OTHER kind of sheet than `printed`,
 * whoever left them there: they are not missing in this PDF, theirs is still to come.
 */
export const trayWithoutOtherKind = (session: ApiPhotoSession, printed: Mode): ApiPhoto[] =>
  (session.candidates?.photos ?? []).filter(p => !isPickFor(p, printed === 'track' ? 'turningpoint' : 'track'));

/**
 * Candidates the sync may put on the sheets on screen when the map itself makes room or
 * changes the sheet it wants for them. Photos from precision's set 2 are not among them:
 * only the user knows where on the sheet they belong (`returnSet2ToTray`).
 */
export const waitingForSheetsOnScreen = (session: ApiPhotoSession): ApiPhoto[] =>
  (session.candidates?.photos ?? []).filter(p =>
    isMissingOnSheets(p, session.mode) && sheetKindOnMap(session, p.id) === session.mode && !p.returnedFromSet2);

/** Place on the route by photo id, for turning points whose name says it. */
export type PointsOnRoute = ReadonlyMap<string, number>;

/** The points the map told in the last sync; for `addFromMap`. */
export const pointsOnRoute = (session: Pick<ApiPhotoSession, 'mapPicks'>): PointsOnRoute =>
  new Map((session.mapPicks ?? []).flatMap(m => (m.sent && m.point !== undefined ? [[m.photoId, m.point] as const] : [])));

/** Whether numbers never go down. Two photos of one point, a true and a false one, may follow each other. */
const isAscending = (numbers: readonly number[]): boolean => numbers.every((n, i) => i === 0 || numbers[i - 1] <= n);

/**
 * Add a photo that the map puts on a sheet: at the end, but a turning point at the
 * place its name says.
 *
 * WHY: turning points are labelled by their place and the last one is FP. One moved from
 * page 1 by a changed split, or picked on the map later, was put behind the finish and
 * printed as FP. The order of the file names is no help: `fp` comes before `sp`, and a
 * finish picked later then shifted every label on the page (both 2026-12-30).
 *
 * The place is counted from the nearest photo with an earlier point: TP3 goes two places
 * behind TP1. That leaves room for what the user has put between them himself (a photo
 * from the computer, a "no photo" cell), and it never goes past a later point.
 *
 * To the end goes a photo whose name does not say the point, and any photo once the user
 * has sorted the page against the route. That is a guess, see `isOrderToldByNames`.
 * Where the photos were taken must never decide (docs/RALLY_TP_PHOTOS.md).
 */
export function addFromMap(
  photos: readonly ApiPhoto[], photo: ApiPhoto, kind: Mode, points: PointsOnRoute,
): ApiPhoto[] {
  const end = [...photos, photo];
  const point = points.get(photo.id);
  if (kind !== 'turningpoint' || point === undefined) return end;
  const known = photos.flatMap((p, at) => (points.has(p.id) ? [{ at, point: points.get(p.id)! }] : []));
  if (known.length === 0 || !isAscending(known.map(k => k.point))) return end;
  const earlier = known.filter(k => k.point <= point).at(-1);
  const later = known.find(k => k.point > point);
  const last = later?.at ?? photos.length;
  const at = earlier
    ? Math.min(Math.max(earlier.at + point - earlier.point, earlier.at + 1), last)
    : Math.max(last + 1 - (later!.point - point), 0);
  return [...photos.slice(0, at), photo, ...photos.slice(at)];
}

/**
 * Whether the names of all turning points on both pages say their points, and they lie in
 * that order. Otherwise a photo the map adds was placed by a guess, and a label can be
 * wrong without anything on the page looking wrong.
 */
export function isOrderToldByNames(sets: ApiPhotoSession['sets'], points: PointsOnRoute): boolean {
  const onPages = [...sets.set1.photos, ...sets.set2.photos].map(p => points.get(p.id));
  return onPages.every(p => p !== undefined) && isAscending(onPages as number[]);
}

/**
 * Put waiting photos on the sheets they are wanted on, as the import does (`addFromMap`):
 * the wanted sheet or none, and without a wish the first one with a free place. What
 * does not fit is left out of `placed` and keeps waiting.
 */
export function placeWaiting(
  sets: ApiPhotoSession['sets'],
  waiting: ReadonlyArray<{ photo: ApiPhoto; wanted?: SetKey }>,
  capacity: number,
  kind: Mode,
  points: PointsOnRoute,
): { sets: ApiPhotoSession['sets']; placed: ReadonlySet<string> } {
  const placed = new Set<string>();
  for (const { photo, wanted } of waiting) {
    const target = (wanted ? [wanted] : ['set1', 'set2'] as const).find(key => sets[key].photos.length < capacity);
    if (!target) continue;
    sets = { ...sets, [target]: { ...sets[target], photos: addFromMap(sets[target].photos, withoutTrayKeys(photo), kind, points) } };
    placed.add(photo.id);
  }
  return { sets, placed };
}
