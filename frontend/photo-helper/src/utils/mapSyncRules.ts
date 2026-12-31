/**
 * The rules by which the sync from the map respects what the user has done in the
 * editor (second review of 2026-12-29):
 *
 *  - REMOVED STAYS REMOVED. A map photo the user removed is remembered and not
 *    imported again while the map keeps sending it. When it stops, so does the memory.
 *    It is a decision about one kind of sheet, see `mapWaiting`.
 *  - PLACED BY HAND STAYS. The map moves a placed photo to the other sheet only when
 *    its wish has CHANGED since it was last carried out, and never when that sheet is
 *    full: then the photo stays where it is and is reported.
 *  - A PHOTO THAT FOUND NO ROOM GETS IT when the map itself makes some, and not when
 *    the user does: he may want the place for another one.
 *  - PUT ASIDE STAYS ASIDE until the photo is un-picked and picked again on the map.
 *    That is a newer decision than the one made here.
 *
 * Before, a sync compared only "what the map wants" with "what is here", so each
 * decision made in the editor looked like an error and was undone.
 *
 * Pure: the caller stores the session, loads pictures and frees files. Every function
 * returns the SAME session when there is nothing to change.
 */
import { PM_PHOTO_ID_PREFIX, type PointOfName } from '@airq/shared-handoff';
import type { ApiPhoto, ApiPhotoSession, CandidateFlag, MapPickMemory } from '../types/api';
import { getGridCapacity } from './getGridCapacity';
import { addFromMap, placeWaiting, sheetKindOnMap, waitingForSheetsOnScreen } from './mapWaiting';
import { isPhotoReferencedInSession } from './sessionRefs';

type SetKey = 'set1' | 'set2';

/** One pick of the map, as far as these rules are concerned. */
export interface MapPickWish extends PointOfName {
  photoId: string;
  /** The sheet the split on the map puts it on; absent when there is no split. */
  set?: SetKey;
  /** Only remembered, see `MapPickMemory.filename`. */
  filename?: string;
}

const isFromMap = (photoId: string): boolean => photoId.startsWith(PM_PHOTO_ID_PREFIX);

/** Copy of the session with one more edit counted. */
const edited = (session: ApiPhotoSession, changes: Partial<ApiPhotoSession>): ApiPhotoSession => ({
  ...session, ...changes, version: session.version + 1, updatedAt: new Date().toISOString(),
});

/** The removed photos that can be returned, oldest first. */
export const removedMapPhotos = (session: Pick<ApiPhotoSession, 'removedMapPhotos'>): readonly ApiPhoto[] =>
  session.removedMapPhotos ?? [];

/** Whether the user removed this photo and the map still sends it. */
export const isRemovedMapPhoto = (session: ApiPhotoSession, photoId: string): boolean =>
  removedMapPhotos(session).some(p => p.id === photoId);

/**
 * Remember a map photo the user has just taken away. Call it with the session from
 * which it is already gone, in the same edit. `flag` is its category in Candidates,
 * should it come back, and `keptOff` the kind of sheet the removal is about.
 *
 * Nothing is remembered about a photo that is still somewhere here (the same photo can
 * be on the sheets of both modes), or that the map does not send any more: it cannot
 * come back by itself, so the removal is final. A session that has not been synced yet
 * does not know, so the photo is remembered and the next sync decides.
 */
export function rememberRemovedPhoto(
  session: ApiPhotoSession, photo: ApiPhoto, flag: CandidateFlag, keptOff: ApiPhotoSession['mode'],
): ApiPhotoSession {
  if (!isFromMap(photo.id) || isPhotoReferencedInSession(session, photo.id)) return session;
  if (session.mapPicks?.some(p => p.photoId === photo.id && !p.sent)) return session;
  // The whole photo, so that its crop and adjustments come back with it. Its link dies
  // with the removal, and a stored session never has any.
  const remembered: ApiPhoto = { ...photo, url: '', flag, keptOff };
  // A photo returned from precision's set 2 is protected from the map's cleanup because
  // the user had placed it. Now it was the user who removed it.
  delete remembered.returnedFromSet2;
  return edited(session, { removedMapPhotos: [...removedMapPhotos(session), remembered] });
}

/**
 * Put all removed photos at the end of Candidates. `urls` has their pictures; a photo
 * without one is returned as well and shows that its picture is missing.
 *
 * The category is what the last sync said, not what it was when the photo was removed:
 * it decides whether a turning point is reported as missing on its sheet. They keep
 * `keptOff`: from Candidates only the user puts them on that kind of sheet again.
 */
export function returnRemovedPhotos(session: ApiPhotoSession, urls: ReadonlyMap<string, string>): ApiPhotoSession {
  const removed = removedMapPhotos(session);
  if (removed.length === 0) return session;
  const without = { ...session };
  delete without.removedMapPhotos;
  const turning = session.mapNotMeasured;
  const returned = removed
    .filter(p => !isPhotoReferencedInSession(without, p.id))
    .map((p): ApiPhoto => ({
      ...p,
      url: urls.get(p.id) ?? '',
      ...(turning ? { flag: turning.includes(p.id) ? 'pick-turning' : 'pick-track' } : {}),
    }));
  return edited(without, { candidates: { photos: [...(session.candidates?.photos ?? []), ...returned] } });
}

/** The record without keys that would hold `undefined`, which JSON would not store. */
const memoryOf = (photoId: string, sent: boolean, wanted?: SetKey, applied?: SetKey, { point, pointLabel, filename }: PointOfName & { filename?: string } = {}): MapPickMemory =>
  ({ photoId, sent, ...(wanted ? { wanted } : {}), ...(applied ? { applied } : {}),
    ...(point !== undefined ? { point } : {}), ...(pointLabel ? { pointLabel } : {}),
    ...(filename ? { filename } : {}) });

const sameMemory = (a: readonly MapPickMemory[], b: readonly MapPickMemory[]): boolean =>
  a.length === b.length && a.every((m, i) =>
    m.photoId === b[i].photoId && m.sent === b[i].sent && m.wanted === b[i].wanted && m.applied === b[i].applied
    && m.point === b[i].point && m.pointLabel === b[i].pointLabel && m.filename === b[i].filename);

/** The sheet on screen that has the photo, or null. */
const sheetOf = (sets: ApiPhotoSession['sets'], photoId: string): SetKey | null =>
  sets.set1.photos.some(p => p.id === photoId) ? 'set1' : sets.set2.photos.some(p => p.id === photoId) ? 'set2' : null;

/**
 * Whether the wish of the map is about the sheets on screen. It splits track photos and
 * turning points separately, and a photo re-categorised there may still lie on a sheet
 * of the other kind here.
 */
const concernsSheetsOnScreen = (session: ApiPhotoSession, photoId: string): boolean =>
  sheetKindOnMap(session, photoId) === session.mode;

/** Photos one sheet on screen takes. */
const capacityOf = (session: ApiPhotoSession, isPrecision = false): number => getGridCapacity(session, isPrecision);

/**
 * End the user's decision to put a photo aside when the map has stopped sending it and
 * sends it again. Returns the session without `keptOff` on those photos, and their ids.
 *
 * WHY: the decision outlived the un-pick, so the photo picked again stayed in Candidates
 * as one the user does not want: on no sheet, unannounced, and on the answer sheet
 * (2026-12-30). It must not end at the un-pick already: `keptOff` is what keeps the
 * photo, and its picture, here while the map does not send it (`wasOnSheet`).
 *
 * A damaged row counts as well. The next sync no longer knows that the photo was away.
 */
function endPutAside(
  session: ApiPhotoSession, before: ReadonlyMap<string, MapPickMemory>, sent: ReadonlySet<string>,
): { session: ApiPhotoSession; pickedAgain: ReadonlySet<string> } {
  const photos = session.candidates?.photos ?? [];
  const pickedAgain = new Set(photos
    .filter(p => p.keptOff !== undefined && before.get(p.id)?.sent === false && sent.has(p.id))
    .map(p => p.id));
  if (pickedAgain.size === 0) return { session, pickedAgain };
  const wantedAgain = (photo: ApiPhoto): ApiPhoto => {
    const next = { ...photo };
    delete next.keptOff;
    return next;
  };
  return {
    session: edited(session, { candidates: { photos: photos.map(p => (pickedAgain.has(p.id) ? wantedAgain(p) : p)) } }),
    pickedAgain,
  };
}

/** Map photos on any sheet of either mode, or in Candidates. */
function heldMapPhotos(session: ApiPhotoSession): { all: Set<string>; candidates: Set<string> } {
  const candidates = new Set((session.candidates?.photos ?? []).map(p => p.id).filter(isFromMap));
  const placed = [session.sets, session.setsTrack, session.setsTurning]
    .flatMap(sheets => (sheets ? [...sheets.set1.photos, ...sheets.set2.photos] : []))
    .map(p => p.id).filter(isFromMap);
  return { all: new Set([...placed, ...candidates]), candidates };
}

export interface MapPicksResult {
  session: ApiPhotoSession;
  /** How many photos went to the other sheet, or from Candidates to one. */
  moved: number;
  /** Removed photos that can no longer be returned: their files may be freed. */
  forgotten: string[];
}

/**
 * Take over the wishes of one sync: move the photos whose wish has changed, let those
 * that wait in Candidates into the room this makes, remember the rest, and forget the
 * removed photos the map no longer sends. One edit, so that no state in between can be
 * stored or seen.
 *
 * Call it BEFORE the new photos of this sync are imported. They used to come first,
 * found the sheet full and stayed in Candidates, although the moves then left free
 * places on it (2026-12-29). A photo that is not here yet is noted as being where the
 * map wants it, because that is where the import puts it.
 *
 * `sent` has the ids of ALL picks in the file, also of those whose row is damaged:
 * those say nothing about the sheet, and must not look like photos taken back.
 *
 * - A photo without a memory was placed by an older version, or is about to be imported
 *   to the right place: its present place counts as what the map wanted.
 * - A photo waiting in Candidates gets one chance per change on the map: when moves make
 *   room, or when its own wish has changed. The room of a sheet that is not on screen
 *   appears only when it is shown, so its chance waits as well.
 * - One put aside by the user has none, until it is picked on the map again
 *   (`endPutAside`). Then it gets one like the others, and without room it is reported.
 * - The sheets of the mode that is not on screen are left alone. The change stays noted,
 *   and is carried out when they are shown, where the user can see it.
 * - Precision has one sheet. The wish is only noted, for the case that the competition
 *   becomes a rally. Only a photo picked again is placed there.
 */
export function applyMapPicks(
  current: ApiPhotoSession,
  wishes: readonly MapPickWish[],
  sent: ReadonlySet<string>,
  isPrecision: boolean,
): MapPicksResult {
  const before = new Map((current.mapPicks ?? []).map(m => [m.photoId, m]));
  const { session, pickedAgain } = endPutAside(current, before, sent);
  const held = heldMapPhotos(session);
  const wishOf = new Map(wishes.map(w => [w.photoId, w]));

  // Of this sync: a photo renamed on the map belongs elsewhere from now on.
  const points = new Map(wishes.flatMap(w => (w.point !== undefined ? [[w.photoId, w.point] as const] : [])));
  const waitingHere = waitingForSheetsOnScreen(session).filter(p => !isPrecision || pickedAgain.has(p.id));
  /** Whether the map wants a waiting photo elsewhere than when it last found no room. */
  const wishChanged = ({ id }: ApiPhoto): boolean => {
    const known = before.get(id);
    const wanted = wishOf.get(id)?.set;
    return Boolean(known?.sent) && (wanted ? wanted !== known?.applied : known?.wanted !== undefined);
  };

  const memory = new Map<string, MapPickMemory>();
  for (const id of new Set([...sent, ...held.all])) {
    const known = before.get(id);
    const wish = wishOf.get(id);
    if (!sent.has(id)) {
      // Kept while the photo is here: chosen again with another split, it is a change.
      memory.set(id, memoryOf(id, false, undefined, known?.applied));
    } else if (wish) {
      const present = known || isPrecision ? known?.applied : wish.set;
      // In Candidates there is nothing to move, wherever the user puts it from there. Only
      // the change for sheets that are not on screen has to wait until they are.
      const answered = held.candidates.has(id) && (isPrecision || concernsSheetsOnScreen(session, id));
      memory.set(id, memoryOf(id, true, wish.set, answered ? wish.set ?? present : present, wish));
    } else if (known) {
      memory.set(id, memoryOf(id, true, known.wanted, known.applied, known));
    }
  }

  let sets = session.sets;
  let moved = 0;
  if (!isPrecision) {
    let waiting = [...memory.values()].filter(m =>
      m.wanted && m.wanted !== m.applied && sheetOf(sets, m.photoId) && concernsSheetsOnScreen(session, m.photoId));
    // Repeated, because one photo leaving a full sheet makes room for the next one.
    for (let progress = true; progress;) {
      progress = false;
      waiting = waiting.filter(({ photoId, wanted }) => {
        const target = wanted!;
        const source = sheetOf(sets, photoId)!;
        // "No photo" cells count: they hold a place for a missing turning point.
        if (source !== target && sets[target].photos.length >= capacityOf(session)) return true;
        if (source !== target) {
          // The photo object moves whole, so its crop and label survive.
          const photo = sets[source].photos.find(p => p.id === photoId)!;
          sets = {
            ...sets,
            [source]: { ...sets[source], photos: sets[source].photos.filter(p => p.id !== photoId) },
            [target]: { ...sets[target], photos: addFromMap(sets[target].photos, photo, session.mode, points) },
          };
          moved++;
        }
        memory.set(photoId, memoryOf(photoId, true, target, target, wishOf.get(photoId)));
        progress = true;
        return false;
      });
    }
  }

  const chosen = waitingHere.filter(p => wishOf.has(p.id) && (moved > 0 || pickedAgain.has(p.id) || wishChanged(p)));
  // Precision never shows nor prints set 2, whatever split the map still has.
  const wantedOf = (photo: ApiPhoto) => (isPrecision ? 'set1' as const : wishOf.get(photo.id)?.set);
  const result = placeWaiting(sets, chosen.map(photo => ({ photo, wanted: wantedOf(photo) })), capacityOf(session, isPrecision), session.mode, points);
  sets = result.sets;
  moved += result.placed.size;

  const removed = removedMapPhotos(session);
  const kept = removed.filter(p => sent.has(p.id));
  const forgotten = removed.filter(p => !sent.has(p.id)).map(p => p.id);
  const mapPicks = [...memory.values()];
  if (moved === 0 && forgotten.length === 0 && session.mapPicks && sameMemory(session.mapPicks, mapPicks)) {
    return { session, moved, forgotten };
  }
  const next = edited(session, { mapPicks });
  if (moved > 0) {
    next.sets = sets;
    // Mirrored, or the next change of the mode would bring back the old place.
    next[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = sets;
  }
  if (result.placed.size > 0) {
    next.candidates = { photos: session.candidates!.photos.filter(p => !result.placed.has(p.id)) };
  }
  if (forgotten.length > 0) {
    if (kept.length > 0) next.removedMapPhotos = kept;
    else delete next.removedMapPhotos;
  }
  return { session: next, moved, forgotten };
}

/**
 * The user has put these photos where they are: what the map wants today is answered,
 * and only another wish can move them.
 */
export function settlePlacement(session: ApiPhotoSession, photoIds: readonly string[]): ApiPhotoSession {
  const open = (m: MapPickMemory) => photoIds.includes(m.photoId) && m.wanted && m.wanted !== m.applied;
  if (!session.mapPicks?.some(open)) return session;
  return edited(session, { mapPicks: session.mapPicks.map(m => (open(m) ? { ...m, applied: m.wanted } : m)) });
}

/**
 * Photos on screen that the map wants on the other sheet, which is full. With room
 * there they are not reported: the next sync moves them.
 */
export function blockedMapMoves(session: ApiPhotoSession, isPrecision: boolean): ApiPhoto[] {
  if (isPrecision) return [];
  return (session.mapPicks ?? []).flatMap(({ photoId, sent, wanted, applied }) => {
    if (!sent || !wanted || wanted === applied || !concernsSheetsOnScreen(session, photoId)) return [];
    const source = sheetOf(session.sets, photoId);
    if (!source || source === wanted || session.sets[wanted].photos.length < capacityOf(session)) return [];
    return session.sets[source].photos.filter(p => p.id === photoId);
  });
}
