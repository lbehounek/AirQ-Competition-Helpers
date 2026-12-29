/**
 * Letters from the map, projected onto the photos of the editor.
 *
 * The map owns the letter of a photo (decision of 2026-12-29); the editor shows
 * and prints it and has no way to change it. So this is a mirror, not a merge: no
 * comparing of times, the file is always right. Comparing used to keep a wrong
 * letter for good, because the editor stamped the time of the COPY, which was
 * newer than the next change made on the map (UX-02).
 */

import {
  PM_PHOTO_ID_PREFIX,
  isMapPickEntry,
  isMeasuredPhotoFlag,
  readMarkerLabels,
  readOtherLabels,
  type MapPicksFile,
} from '@airq/shared-handoff';
import type { ApiPhoto, ApiPhotoSession, ApiPhotoSet } from '../types/api';

/** What one map-picks.json says about letters. */
export interface MapLabels {
  /** The letter of a map photo, `''` = it has none, `null` = the file does not say. */
  labelOf: (photoId: string) => string | null;
  /** Every letter of a photo on the map, sorted. */
  inUse: readonly string[];
  /** Letters of markers without a photo, sorted; `null` = the file does not say. */
  onMarkers: readonly string[] | null;
  /** Ids of photos the answer sheet has no distance for, sorted. */
  notMeasured: readonly string[];
}

/** Collect the letters of the picks and of the map photos outside them. */
export function readMapLabels(file: MapPicksFile): MapLabels {
  const labels = new Map<string, string>();
  const unreadable = new Set<string>();
  const notMeasured = new Set<string>();
  for (const entry of file.picks as readonly unknown[]) {
    if (isMapPickEntry(entry)) {
      labels.set(entry.photoId, entry.label?.trim() ?? '');
      if (!isMeasuredPhotoFlag(entry.flag)) notMeasured.add(entry.photoId);
    } else {
      const id = (entry as { photoId?: unknown } | null)?.photoId;
      if (typeof id === 'string') unreadable.add(id);
    }
  }
  const others = readOtherLabels(file);
  const markerLabels = readMarkerLabels(file);
  others?.forEach((label, photoId) => {
    if (labels.has(photoId)) return;
    labels.set(photoId, label.trim());
    // Photos outside the picks are neutral. The map measures those today; asking the
    // shared rule keeps the warning right should that ever change.
    if (!isMeasuredPhotoFlag('neutral')) notMeasured.add(photoId);
  });
  return {
    labelOf: (photoId) => {
      const label = labels.get(photoId);
      if (label !== undefined) return label;
      // Absent everywhere means "no letter" only in a file that lists the photos
      // outside the picks; a damaged row means nothing at all.
      return others && !unreadable.has(photoId) ? '' : null;
    },
    inUse: [...new Set(labels.values())].filter(label => label !== '').sort(),
    onMarkers: markerLabels && [...markerLabels].sort(),
    notMeasured: [...notMeasured].sort(),
  };
}

/** `photos` with the letters of the map; the same array when none differs. */
function relabelPhotos(photos: ApiPhoto[], labelOf: MapLabels['labelOf']): ApiPhoto[] {
  let changed = false;
  const next = photos.map(photo => {
    if (!photo.id.startsWith(PM_PHOTO_ID_PREFIX)) return photo;
    const label = labelOf(photo.id);
    if (label === null || label === photo.label) return photo;
    changed = true;
    return { ...photo, label };
  });
  return changed ? next : photos;
}

/** Same values in the same order. */
function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

type Sheets = { set1: ApiPhotoSet; set2: ApiPhotoSet };

/** Both sheets with the letters of the map; the same object when none differs. */
function relabelSheets<T extends Sheets | undefined>(sheets: T, labelOf: MapLabels['labelOf']): T {
  if (!sheets) return sheets;
  const photos1 = relabelPhotos(sheets.set1.photos, labelOf);
  const photos2 = relabelPhotos(sheets.set2.photos, labelOf);
  if (photos1 === sheets.set1.photos && photos2 === sheets.set2.photos) return sheets;
  return { ...sheets, set1: { ...sheets.set1, photos: photos1 }, set2: { ...sheets.set2, photos: photos2 } };
}

/**
 * Session with the letters of the map on every photo it holds: the sheets on
 * screen, the stored sheets of both modes, the tray and the removed photos, and with what the check
 * before the PDF has to know about the rest of the map. All in one step, so a swap
 * of two letters never passes through a state where both photos have the same one.
 * Positions, edits and photos added in the editor stay as they are.
 *
 * Returns the SAME session when nothing differs, which the caller's updater reads
 * as "nothing to write".
 */
export function applyMapLabels(session: ApiPhotoSession, labels: MapLabels): ApiPhotoSession {
  const sets = relabelSheets(session.sets, labels.labelOf);
  const setsTrack = relabelSheets(session.setsTrack, labels.labelOf);
  const setsTurning = relabelSheets(session.setsTurning, labels.labelOf);
  const tray = session.candidates && relabelPhotos(session.candidates.photos, labels.labelOf);
  // They can be returned and placed before the next sync.
  const removed = session.removedMapPhotos && relabelPhotos(session.removedMapPhotos, labels.labelOf);
  const onMarkers = labels.onMarkers ?? session.mapMarkerLabels ?? [];
  const sameMap = sameList(session.mapLabels ?? [], labels.inUse)
    && sameList(session.mapMarkerLabels ?? [], onMarkers)
    && sameList(session.mapNotMeasured ?? [], labels.notMeasured);
  if (
    sets === session.sets && setsTrack === session.setsTrack && setsTurning === session.setsTurning &&
    tray === session.candidates?.photos && removed === session.removedMapPhotos && sameMap
  ) return session;
  return {
    ...session,
    sets,
    ...(setsTrack ? { setsTrack } : {}),
    ...(setsTurning ? { setsTurning } : {}),
    ...(tray ? { candidates: { photos: tray } } : {}),
    ...(removed ? { removedMapPhotos: removed } : {}),
    mapLabels: [...labels.inUse],
    mapMarkerLabels: [...onMarkers],
    mapNotMeasured: [...labels.notMeasured],
    version: session.version + 1,
    updatedAt: new Date().toISOString(),
  };
}
