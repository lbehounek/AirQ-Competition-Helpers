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
  readOtherLabels,
  type MapPicksFile,
} from '@airq/shared-handoff';
import type { ApiPhoto, ApiPhotoSession, ApiPhotoSet } from '../types/api';

/** What one map-picks.json says about letters. */
export interface MapLabels {
  /** The letter of a map photo, `''` = it has none, `null` = the file does not say. */
  labelOf: (photoId: string) => string | null;
  /** Every letter in use on the map, sorted. */
  inUse: readonly string[];
}

/** Collect the letters of the picks and of the map photos outside them. */
export function readMapLabels(file: MapPicksFile): MapLabels {
  const labels = new Map<string, string>();
  const unreadable = new Set<string>();
  for (const entry of file.picks as readonly unknown[]) {
    if (isMapPickEntry(entry)) {
      labels.set(entry.photoId, entry.label?.trim() ?? '');
    } else {
      const id = (entry as { photoId?: unknown } | null)?.photoId;
      if (typeof id === 'string') unreadable.add(id);
    }
  }
  const others = readOtherLabels(file);
  others?.forEach((label, photoId) => {
    if (!labels.has(photoId)) labels.set(photoId, label.trim());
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
 * screen, the stored sheets of both modes and the tray. All in one step, so a swap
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
  const known = session.mapLabels ?? [];
  const sameInUse = known.length === labels.inUse.length && known.every((label, i) => label === labels.inUse[i]);
  if (
    sets === session.sets && setsTrack === session.setsTrack && setsTurning === session.setsTurning &&
    tray === session.candidates?.photos && sameInUse
  ) return session;
  return {
    ...session,
    sets,
    ...(setsTrack ? { setsTrack } : {}),
    ...(setsTurning ? { setsTurning } : {}),
    ...(tray ? { candidates: { photos: tray } } : {}),
    mapLabels: [...labels.inUse],
    version: session.version + 1,
    updatedAt: new Date().toISOString(),
  };
}
