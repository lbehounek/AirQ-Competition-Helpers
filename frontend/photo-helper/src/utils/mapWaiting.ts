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
import { PM_PHOTO_ID_PREFIX } from '@airq/shared-handoff';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';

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

/**
 * Candidates nobody needs once the PDF of `printed` is made; the clean-up offers these.
 *
 * Not the photos the map means for the OTHER kind of sheet, whoever left them in
 * Candidates. That PDF is still to come, and deleting them here counts as the user's
 * decision about it: the photo was then missing there without a question, and with
 * turning points the one before it was printed as FP (2026-12-30).
 */
export const unusedAfterPdf = (session: ApiPhotoSession, printed: Mode): ApiPhoto[] =>
  (session.candidates?.photos ?? []).filter(p => !isPickFor(p, printed === 'track' ? 'turningpoint' : 'track'));

/**
 * Candidates the sync may put on the sheets on screen when the map itself makes room or
 * changes the sheet it wants for them. Photos from precision's set 2 are not among them:
 * only the user knows where on the sheet they belong (`returnSet2ToTray`).
 */
export const waitingForSheetsOnScreen = (session: ApiPhotoSession): ApiPhoto[] =>
  (session.candidates?.photos ?? []).filter(p =>
    isMissingOnSheets(p, session.mode) && sheetKindOnMap(session, p.id) === session.mode && !p.returnedFromSet2);

/**
 * Add a photo that the map puts on a sheet: at the end, but a turning point at its place
 * in `order`, the ids as the map sends them.
 *
 * WHY: turning points are labelled by their place and the last one is FP. One moved from
 * page 1 by a changed split, or picked on the map later, was put behind the finish and
 * printed as FP (2026-12-30). The order of the map is the one a new competition gets.
 *
 * Only while the photos of the map on that page are in that order. Otherwise the user
 * has sorted them his own way and there is no right place to guess, so it goes to the
 * end. The order comes from the names of the photos, never from where they were taken
 * (docs/RALLY_TP_PHOTOS.md).
 */
export function addFromMap(
  photos: readonly ApiPhoto[], photo: ApiPhoto, kind: Mode, order: readonly string[],
): ApiPhoto[] {
  const place = order.indexOf(photo.id);
  const places = photos.map(p => order.indexOf(p.id));
  const known = places.filter(p => p !== -1);
  const inOrder = known.every((p, i) => i === 0 || known[i - 1] < p);
  const next = kind === 'turningpoint' && place !== -1 && inOrder ? places.findIndex(p => p > place) : -1;
  return next === -1 ? [...photos, photo] : [...photos.slice(0, next), photo, ...photos.slice(next)];
}

/** The photos of the map in its order, as of the last sync; for `addFromMap`. */
export const orderOnMap = (session: Pick<ApiPhotoSession, 'mapPicks'>): string[] =>
  (session.mapPicks ?? []).filter(m => m.sent).map(m => m.photoId);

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
  order: readonly string[],
): { sets: ApiPhotoSession['sets']; placed: ReadonlySet<string> } {
  const placed = new Set<string>();
  for (const { photo, wanted } of waiting) {
    const target = (wanted ? [wanted] : ['set1', 'set2'] as const).find(key => sets[key].photos.length < capacity);
    if (!target) continue;
    sets = { ...sets, [target]: { ...sets[target], photos: addFromMap(sets[target].photos, withoutTrayKeys(photo), kind, order) } };
    placed.add(photo.id);
  }
  return { sets, placed };
}
