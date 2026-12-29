/**
 * Where a checked batch goes: as many photos as fit on the sheet, the rest to
 * Candidates, in the order the files came.
 *
 * Until 2026-12-29 a batch that did not fit went to Candidates as a whole, and the
 * drop zones in front of it threw it away before it even got there (LPH-12, UX-03).
 */
import type { FileWithHash } from '../utils/contentHash';

/** Free places on the sheets this import may fill; 0 for a sheet it must not touch. */
export interface FreePlaces {
  set1: number;
  set2: number;
}

export interface PlacedPhotos {
  set1: FileWithHash[];
  set2: FileWithHash[];
  tray: FileWithHash[];
  /** Photos left out because the competition already has them. */
  duplicates: FileWithHash[];
}

/**
 * Split `photos` among set 1, set 2 and Candidates.
 *
 * `known` are content hashes of the photos already in the competition. A batch that
 * fits on the sheet is placed as it is, also with a photo that is already somewhere
 * else: dropping it exactly there is a clear wish. A batch that does not fit leaves
 * out known photos and repeats first. Otherwise dropping the same folder again would
 * fill the free places with photos that are on the sheet already, and they would be
 * printed twice.
 */
export function placePhotos(
  photos: readonly FileWithHash[],
  free: FreePlaces,
  known: ReadonlySet<string>,
): PlacedPhotos {
  const places1 = Math.max(0, free.set1);
  const places = places1 + Math.max(0, free.set2);
  const duplicates: FileWithHash[] = [];
  let fresh = [...photos];
  if (photos.length > places) {
    const seen = new Set(known);
    fresh = photos.filter((photo) => {
      if (seen.has(photo.contentHash)) {
        duplicates.push(photo);
        return false;
      }
      seen.add(photo.contentHash);
      return true;
    });
  }
  return {
    set1: fresh.slice(0, places1),
    set2: fresh.slice(places1, places),
    tray: fresh.slice(places),
    duplicates,
  };
}
