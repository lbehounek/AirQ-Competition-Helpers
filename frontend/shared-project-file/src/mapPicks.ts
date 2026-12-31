/**
 * Makes `map-picks.json` again: the list of photos the map hands over to the editor.
 *
 * WHY it cannot be left to the apps: the map writes it only when somebody opens the
 * map. The editor takes a missing file for "no news", so photos chosen on the map but
 * not yet seen by the editor would be missing from it until then, without a word.
 *
 * The rules are those of `map-corridors/src/handoff/mapPicksWriter.ts`;
 * `__tests__/mapPicks.test.ts` compares the two over the same markers. Importing it is
 * not possible, a shared package cannot depend on an app.
 */
import { isPickFlag, type MapPickEntry, type MapPicksFile } from '@airq/shared-handoff';
import type { MapDocument, MapMarker } from './documents';

/** A rejected photo holds no letter, even if an older session still stores one. */
const heldLabel = (marker: MapMarker): string | undefined => (marker.flag === 'reject' ? undefined : marker.label);

/** Order of the photos in the file: by the original file name, then by the time taken. */
function byFilename(a: MapMarker, b: MapMarker): number {
  const byName = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  if (byName !== 0) return byName;
  const last = '\uffff'; // after every real time
  const [ta, tb] = [a.capturedAt?.timestamp ?? last, b.capturedAt?.timestamp ?? last];
  return ta < tb ? -1 : ta > tb ? 1 : 0;
}

/** Turning points among themselves by the point their name says, those that do not say it last. */
function turningByPoint(byName: readonly MapMarker[]): MapMarker[] {
  const pointOf = (m: MapMarker) => m.point ?? Number.MAX_SAFE_INTEGER;
  const turning = byName.filter((m) => m.flag === 'pick-turning').sort((a, b) => pointOf(a) - pointOf(b));
  return byName.map((m) => (m.flag === 'pick-turning' ? turning.shift()! : m));
}

/** One line of the file. */
function pickEntry(marker: MapMarker & { photoId: string }): MapPickEntry {
  const { capturedAt, lng, lat } = marker;
  const label = heldLabel(marker);
  const moved = !capturedAt || lng !== capturedAt.lng || lat !== capturedAt.lat;
  return {
    photoId: marker.photoId,
    // The user's own name of the photo, or the name of its file.
    filename: marker.displayName ?? marker.name,
    flag: marker.flag === 'pick' ? 'pick-track' : marker.flag ?? 'neutral',
    ...(label ? { label } : {}),
    ...(marker.labelUpdatedAt ? { labelUpdatedAt: marker.labelUpdatedAt } : {}),
    gps: {
      ...(capturedAt
        ? {
            capturedAt: {
              lng: capturedAt.lng,
              lat: capturedAt.lat,
              ...(capturedAt.altitude !== undefined ? { altitude: capturedAt.altitude } : {}),
              ...(capturedAt.timestamp ? { timestamp: capturedAt.timestamp } : {}),
            },
          }
        : {}),
      ...(moved ? { subjectAt: { lng, lat } } : {}),
    },
    ...(marker.sheet ? { set: marker.sheet } : {}),
    ...(marker.point !== undefined ? { point: marker.point, ...(marker.pointLabel ? { pointLabel: marker.pointLabel } : {}) } : {}),
  };
}

/** The whole file, as the map would write it for these markers. */
export function mapPicksFromDocument({ markers }: MapDocument, now: string): Required<MapPicksFile> {
  const hasPhoto = (marker: MapMarker): marker is MapMarker & { photoId: string } => !!marker.photoId;
  const labelled = markers.filter((marker) => heldLabel(marker));
  return {
    version: 1,
    updatedAt: now,
    picks: turningByPoint(markers.filter((marker) => isPickFlag(marker.flag)).sort(byFilename)).filter(hasPhoto).map(pickEntry),
    // `fromEntries` defines plain properties, so not even `__proto__` is special here.
    otherLabels: Object.fromEntries(
      labelled.filter(hasPhoto).filter((marker) => !isPickFlag(marker.flag)).map((m) => [m.photoId, heldLabel(m)!]),
    ),
    markerLabels: labelled.filter((marker) => !hasPhoto(marker)).map((marker) => heldLabel(marker)!),
  };
}
