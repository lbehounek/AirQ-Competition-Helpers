/**
 * Moves of photos between the sheets on screen and the unplaced photos (`candidates`):
 * two change places, one or more go to a sheet, several go back (2026-12-31).
 *
 * Pure. Each function returns the very same session when there is nothing to do, so that
 * no empty step gets into the history. They compose the transitions of one photo, so a move
 * at once ends exactly as the same move by hand in two steps.
 *
 * Labels are not touched. Without letters from the map they follow the places. A letter
 * from the map belongs to its photo and goes with it (`sheetLabels`), so nothing has to be
 * written back to the map and the answer sheet printed there stays right.
 */
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { bumpVersion, demoteSlotToCandidate, mirrored, promoteCandidateToSlot, removePlaceholder } from './candidateTransitions';
import { getGridCapacity } from './getGridCapacity';
import { settlePlacement } from './mapSyncRules';
import { withoutTrayKeys } from './mapWaiting';

export type SheetKey = 'set1' | 'set2';

/** The sheets on screen. Precision has one, whatever its second set still holds. */
export const sheetsOnScreen = (isPrecision: boolean): readonly SheetKey[] => (isPrecision ? ['set1'] : ['set1', 'set2']);

/**
 * The photos on the sheets on screen and then the unplaced ones, each once. One that is in
 * both places (only in data of older versions) counts as the one on the sheet, which has the
 * edits that are printed; taken from both, it was on the sheet twice after any move
 * (2027-01-01).
 */
export function photosOnScreen(session: ApiPhotoSession, isPrecision: boolean): ApiPhoto[] {
  const all = [...sheetsOnScreen(isPrecision).flatMap(key => session.sets[key].photos), ...(session.candidates?.photos ?? [])];
  const first = new Map<string, ApiPhoto>();
  for (const photo of all) if (!first.has(photo.id)) first.set(photo.id, photo);
  return [...first.values()];
}

/** Where a photo lies: a place on a sheet on screen, `'tray'`, or null. */
function placeOf(session: ApiPhotoSession, photoId: string, isPrecision: boolean): { setKey: SheetKey; index: number } | 'tray' | null {
  for (const setKey of sheetsOnScreen(isPrecision)) {
    const index = session.sets[setKey].photos.findIndex(p => p.id === photoId);
    if (index !== -1) return { setKey, index };
  }
  return session.candidates?.photos.some(p => p.id === photoId) ? 'tray' : null;
}

/**
 * Two photos change places. At least one of them is on a sheet; an unplaced one takes the
 * place of the other, which becomes unplaced.
 */
export function swapPhotos(session: ApiPhotoSession, idA: string, idB: string, isPrecision: boolean): ApiPhotoSession {
  const [a, b] = [placeOf(session, idA, isPrecision), placeOf(session, idB, isPrecision)];
  if (idA === idB || !a || !b || (a === 'tray' && b === 'tray')) return session;
  if (a === 'tray' || b === 'tray') {
    const [trayId, cell] = a === 'tray' ? [idA, b as Exclude<typeof b, 'tray'>] : [idB, a];
    return mirrored(settlePlacement(promoteCandidateToSlot(session, trayId, cell.setKey, cell.index), [trayId]));
  }
  const photoA = session.sets[a.setKey].photos[a.index];
  const photoB = session.sets[b.setKey].photos[b.index];
  const exchanged = (setKey: SheetKey) => ({
    ...session.sets[setKey],
    photos: session.sets[setKey].photos.map(p => (p.id === idA ? photoB : p.id === idB ? photoA : p)),
  });
  const next = bumpVersion({
    ...session,
    sets: { ...session.sets, [a.setKey]: exchanged(a.setKey), [b.setKey]: exchanged(b.setKey) },
  });
  // On another sheet than the map wants: the user has decided, so the sync must not move
  // them back. On the same sheet nothing the map cares about has changed.
  return mirrored(a.setKey === b.setKey ? next : settlePlacement(next, [idA, idB]));
}

export interface MovedPhotos {
  session: ApiPhotoSession;
  /** Photos that came to the sheet from elsewhere. */
  moved: number;
  /** Photos there was no free place for; they stay where they were. */
  left: number;
}

/**
 * Put photos on a sheet, in the order they are seen on screen: sheet 1, sheet 2, unplaced.
 *
 * Without `at` they come to its end and those already there stay. With `at`, a place among
 * the photos as they are now, all of them come there together, and they do so only when
 * there is room for every one: a dropped group is not torn apart.
 */
export function movePhotosToSheet(
  session: ApiPhotoSession, photoIds: readonly string[], setKey: SheetKey, isPrecision: boolean, at?: number,
): MovedPhotos {
  const nothing = { session, moved: 0, left: 0 };
  // A sheet that does not exist would hide the photos (LPH-14).
  if (!sheetsOnScreen(isPrecision).includes(setKey)) return nothing;
  const wanted = new Set(photoIds);
  const target = session.sets[setKey];
  const onTarget = new Set(target.photos.map(p => p.id));
  const tray = session.candidates?.photos ?? [];
  const all = photosOnScreen(session, isPrecision).filter(p => wanted.has(p.id));
  const incoming = all.filter(p => !onTarget.has(p.id));
  const room = Math.max(0, getGridCapacity(session, isPrecision) - target.photos.length);
  if (at !== undefined && incoming.length > room) return { ...nothing, left: incoming.length };
  const fitting = new Set(incoming.slice(0, room).map(p => p.id));

  const arriving = all.filter(p => fitting.has(p.id) || (at !== undefined && onTarget.has(p.id)))
    // Those that stay on their sheet stay the same objects, so nothing is drawn again.
    .map(p => (onTarget.has(p.id) ? p : withoutTrayKeys(p)));
  const arrivingIds = new Set(arriving.map(p => p.id));
  const stays = (p: ApiPhoto) => !arrivingIds.has(p.id);
  const place = at ?? target.photos.length;
  const photos = [...target.photos.slice(0, place).filter(stays), ...arriving, ...target.photos.slice(place).filter(stays)];
  const left = incoming.length - fitting.size;
  const isSame = photos.length === target.photos.length && photos.every((p, i) => p.id === target.photos[i].id);
  if (isSame) return { ...nothing, left };

  const other: SheetKey = setKey === 'set1' ? 'set2' : 'set1';
  const next = bumpVersion({
    ...session,
    sets: {
      ...session.sets,
      [setKey]: { ...target, photos },
      [other]: { ...session.sets[other], photos: session.sets[other].photos.filter(p => !fitting.has(p.id)) },
    },
    ...(session.candidates && { candidates: { photos: tray.filter(p => !fitting.has(p.id)) } }),
  });
  return { session: mirrored(settlePlacement(next, [...fitting])), moved: fitting.size, left };
}

/**
 * Take photos off the sheets on screen. They become unplaced, with their edits; a "no
 * photo" cell only disappears.
 */
export function takeOffSheets(
  session: ApiPhotoSession, photoIds: readonly string[], isPrecision: boolean,
): { session: ApiPhotoSession; photos: number; placeholders: number } {
  let next = session;
  const count = { photos: 0, placeholders: 0 };
  for (const setKey of sheetsOnScreen(isPrecision)) {
    for (const { id, isPlaceholder } of session.sets[setKey].photos) {
      if (!photoIds.includes(id)) continue;
      next = isPlaceholder ? removePlaceholder(next, setKey, id) : demoteSlotToCandidate(next, setKey, id);
      count[isPlaceholder ? 'placeholders' : 'photos'] += 1;
    }
  }
  return { session: next === session ? session : mirrored(next), ...count };
}
