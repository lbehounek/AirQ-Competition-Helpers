/**
 * Photos going to the sheets without the user naming a cell: all from Candidates at once in
 * the order they were taken, or chosen ones to the sheets of the OTHER kind, which are not
 * on screen (2026-12-31).
 *
 * Pure. What does not fit stays in Candidates; nothing is ever replaced.
 */
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { mirrored } from './candidateTransitions';
import { getGridCapacity } from './getGridCapacity';
import { settlePlacement } from './mapSyncRules';
import { placeWaiting, pointsOnRoute } from './mapWaiting';
import { byName, byPointInName } from './photoNameOrder';
import { photosOnScreen, takeOffSheets, type MovedPhotos } from './movePhotos';

type Mode = ApiPhotoSession['mode'];
type Sheets = ApiPhotoSession['sets'];

export const otherMode = (mode: Mode): Mode => (mode === 'track' ? 'turningpoint' : 'track');

/** Where the session keeps the sheets of one kind. */
export const bucketOf = (mode: Mode) => (mode === 'track' ? 'setsTrack' as const : 'setsTurning' as const);
const emptySheets = (): Sheets => ({ set1: { title: '', photos: [] }, set2: { title: '', photos: [] } });

/**
 * Tray photos "Place on sheets" of the kind `mode` is about: not the rejected ones, nor
 * those the map means for the other kind of sheet, nor those that lie on these sheets already.
 */
export const placeableFromTray = (session: ApiPhotoSession, mode: Mode = session.mode): ApiPhoto[] => {
  const foreign = mode === 'track' ? 'pick-turning' : 'pick-track';
  const { set1, set2 } = mode === session.mode ? session.sets : session[bucketOf(mode)] ?? emptySheets();
  const placed = new Set([...set1.photos, ...set2.photos].map(p => p.id));
  return (session.candidates?.photos ?? [])
    .filter(p => !p.isPlaceholder && p.flag !== 'reject' && p.flag !== foreign && !placed.has(p.id))
    // Each photo once, whatever the stored data say. After the flags: a rejected copy must not hide the good one.
    .filter((p, i, all) => all.findIndex(other => other.id === p.id) === i);
};

/** A photo that was on a sheet and was taken off: the last one to get a place again. */
const isPutAside = (photo: ApiPhoto): boolean => photo.keptOff !== undefined || photo.flag === 'pick';

/**
 * Order in which the photos were taken. Those without a time come after the others, by
 * their names, with numbers compared as numbers: `IMG_9` before `IMG_10`. `names` orders them
 * in another way.
 */
export function byCaptureTime(times: ReadonlyMap<string, string>, names = byName): (a: ApiPhoto, b: ApiPhoto) => number {
  return (a, b) => {
    const [timeA, timeB] = [times.get(a.id), times.get(b.id)];
    if (timeA && timeB && timeA !== timeB) return timeA < timeB ? -1 : 1;
    if (Boolean(timeA) !== Boolean(timeB)) return timeA ? -1 : 1;
    return names(a.filename, b.filename);
  };
}

/** Put `photos` into the free cells of the sheets of `mode`, in this order. */
function fill(
  session: ApiPhotoSession, mode: Mode, photos: readonly ApiPhoto[], isPrecision: boolean,
): { sheets: Sheets; placed: ReadonlySet<string> } {
  const sheets = mode === session.mode ? session.sets : session[bucketOf(mode)] ?? emptySheets();
  const wishes = new Map((session.mapPicks ?? []).map(m => [m.photoId, m.sent ? m.wanted : undefined]));
  // Precision has one sheet, whatever the map says. Elsewhere its split holds.
  const waiting = photos.map(photo => ({ photo, wanted: isPrecision ? 'set1' as const : wishes.get(photo.id) }));
  const capacity = getGridCapacity({ mode, layoutMode: session.layoutMode }, isPrecision);
  const { sets, placed } = placeWaiting(sheets, waiting, capacity, mode, pointsOnRoute(session));
  return { sheets: sets, placed };
}

/** The session with the filled sheets of `mode` and without the placed photos in the tray. */
function withPlaced(session: ApiPhotoSession, mode: Mode, sheets: Sheets, placed: ReadonlySet<string>): ApiPhotoSession {
  const next: ApiPhotoSession = {
    ...session,
    ...(mode === session.mode ? { sets: sheets } : { [bucketOf(mode)]: sheets }),
    candidates: { photos: (session.candidates?.photos ?? []).filter(p => !placed.has(p.id)) },
    version: session.version + 1,
    updatedAt: new Date().toISOString(),
  };
  // The user has said where they belong, so the split on the map must not move them.
  return mirrored(settlePlacement(next, [...placed]));
}

export interface PlacedAll {
  session: ApiPhotoSession;
  placed: number;
  /** Photos that found no free cell and stay in Candidates. */
  left: number;
  /** Placed by their name, because their file does not say when they were taken. */
  withoutTime: number;
}

/**
 * Fill the free cells of the sheets of the kind `mode` from Candidates, in the order the
 * photos were taken. When there are more photos than cells, those the user has taken off a
 * sheet before give way to the others. With `laaRules` the names of turning points without a
 * time are read by the course (`byPointInName`).
 */
export function placeAllFromTray(
  session: ApiPhotoSession, times: ReadonlyMap<string, string>, isPrecision: boolean, mode: Mode = session.mode, laaRules = false,
): PlacedAll {
  const names = laaRules && mode === 'turningpoint' ? byPointInName : byName;
  const all = placeableFromTray(session, mode).sort(byCaptureTime(times, names));
  const fits = fill(session, mode, [...all.filter(p => !isPutAside(p)), ...all.filter(isPutAside)], isPrecision).placed;
  const { sheets, placed } = fill(session, mode, all.filter(p => fits.has(p.id)), isPrecision);
  return {
    session: placed.size === 0 ? session : withPlaced(session, mode, sheets, placed),
    placed: placed.size,
    left: all.length - placed.size,
    withoutTime: all.filter(p => placed.has(p.id) && !times.has(p.id)).length,
  };
}

export interface MovedToOtherKind extends MovedPhotos {
  /** Photos that are on the sheets of the other kind already; they stay where they were. */
  already: number;
  /** Those of `left`. Which they are depends on the split on the map, not on their order. */
  leftIds: readonly string[];
}

/**
 * Put photos from the sheets on screen and the unplaced ones on the sheets of the other
 * kind. "No photo" cells stay. What does not fit, or is there already, stays too: one photo
 * can be on the sheets of both kinds, but never twice on the same.
 */
export function movePhotosToOtherKind(session: ApiPhotoSession, photoIds: readonly string[], isPrecision: boolean): MovedToOtherKind {
  const mode = otherMode(session.mode);
  const there = session[bucketOf(mode)] ?? emptySheets();
  const thereIds = new Set([...there.set1.photos, ...there.set2.photos].map(p => p.id));
  const here = photosOnScreen(session, isPrecision)
    .filter(p => photoIds.includes(p.id) && !p.isPlaceholder);
  const waiting = here.filter(p => !thereIds.has(p.id));
  const { sheets, placed } = fill(session, mode, waiting, isPrecision);
  const leftIds = waiting.filter(p => !placed.has(p.id)).map(p => p.id);
  const counts = { moved: placed.size, left: leftIds.length, leftIds, already: here.length - waiting.length };
  if (placed.size === 0) return { session, ...counts };
  // Off the sheet first, as by hand: only those that did get a place there.
  return { session: withPlaced(takeOffSheets(session, [...placed], isPrecision).session, mode, sheets, placed), ...counts };
}

/** Whether "Place on sheets" has a photo to place and a cell on the sheets on screen for it. */
export function canPlaceFromTray(session: ApiPhotoSession, isPrecision: boolean): boolean {
  const capacity = getGridCapacity(session, isPrecision);
  const sheets = isPrecision ? [session.sets.set1] : [session.sets.set1, session.sets.set2];
  return sheets.some(set => set.photos.length < capacity) && placeableFromTray(session).length > 0;
}
