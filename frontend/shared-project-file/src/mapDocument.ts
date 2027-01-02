/** Between `corridors/session.json` of Photo Placement and `map.json`. */
import { storedMapPicks, storedMapSession, type MapDocument } from './documents';
import { declaresLegs, isDrawingOf } from './drawing';
import type { ReadNotes } from './shapes';
import type { CourseVariants } from './variants';

/** The file the original KML is written to on opening; the first of the two the map uses. */
export const ORIGINAL_KML_FILE = 'original-kml.json';
/** Both names the map uses in turns. */
export const ORIGINAL_KML_FILES: readonly string[] = [ORIGINAL_KML_FILE, 'original-kml-2.json'];

/** `LAA_ONLY` of shared-route-core; a test compares them, the package is not among the dependencies. */
export const SIGNS_OF_VERSION_4: readonly string[] = ['LETTER_M', 'LETTER_N', 'LETTER_V', 'LETTER_Z', 'HASH'];

/** What older sessions called the two maps there were (`resolveMapStyleIdFromPersisted`). */
const OLD_BASE_STYLES = new Map([['streets', 'mapbox-streets'], ['satellite', 'mapbox-satellite']]);

/** The same map, named the way sessions name it today; undefined when it says nothing. */
const oldMapStyle = (session: unknown): string | undefined =>
  OLD_BASE_STYLES.get(String((session as { baseStyle?: unknown } | null)?.baseStyle));

/**
 * The session of the map as the document. `picks` is the content of `map-picks.json`,
 * undefined when there is none. Throws `ShapeError` when the session is damaged.
 */
export function mapDocumentFromSession(
  session: unknown,
  { picks, originalRoute }: { picks: unknown; originalRoute: MapDocument['originalRoute'] },
  notes: ReadNotes,
): MapDocument {
  // The drawing of a course that was replaced since stays behind: the map ignores it, too.
  const { drawing, ...map } = storedMapSession.read(session, '', notes);
  const byPhoto = new Map(picks === undefined
    ? []
    : storedMapPicks.read(picks, 'map-picks', notes).picks.map((pick) => [pick.photoId, pick]));
  const mapStyleId = map.mapStyleId || oldMapStyle(session);
  return {
    ...map,
    ...(mapStyleId ? { mapStyleId } : {}),
    ...(drawing && isDrawingOf(drawing, map.geojson) ? { drawing } : {}),
    markers: map.markers.map((marker) => {
      const { set: sheet, point, pointLabel } = (marker.photoId ? byPhoto.get(marker.photoId) : undefined) ?? {};
      return { ...marker, ...(sheet ? { sheet } : {}), ...(point !== undefined ? { point } : {}), ...(pointLabel ? { pointLabel } : {}) };
    }),
    originalRoute,
    handedOver: picks !== undefined,
  };
}

/**
 * The version of the format for a file with this map. An app that knows only version 1
 * computes the corridors anew from the course and guesses the legs from the shapes of the
 * lines: it would print another course than the one that was drawn. And it would open the
 * file without the draft and lose it with the next save. So both make it version 2, which
 * such an app refuses with "update the app". Every other file stays one that it opens.
 *
 * Rules set for a course from a file do not make it version 2: such an app opens the file with
 * the same course and drops the rules without a word. They only comment on the course and
 * nothing printed depends on them, so that is better than not opening at all. The manual says it.
 *
 * Variants of the course make it version 3. An app that knows only version 2 skips the file
 * they are in without a word, and the user finds out when he looks for the other variant.
 *
 * A sign only ultralights have makes it version 4. An app that knows only version 3 opens the
 * file when the competition is of another discipline by now, and drops the sign from the map
 * and from the answer sheet without a word. (It refuses `discipline: 'ul'` by itself.)
 */
export const formatVersionFor = (map: MapDocument | null, { variants }: CourseVariants): 1 | 2 | 3 | 4 =>
  (map?.groundMarkers.some(({ type }) => SIGNS_OF_VERSION_4.includes(type)) ? 4 : variants.length > 0 ? 3 : map && (map.drawingDraft || declaresLegs(map.geojson)) ? 2 : 1);

/** The document as the session of the new competition `competitionId`. */
export function mapSessionFromDocument(document: MapDocument, { competitionId, now }: { competitionId: string; now: string }) {
  const { originalRoute, handedOver: _handedOver, markers, ...rest } = document;
  return {
    createdAt: now,
    updatedAt: now,
    ...rest,
    id: competitionId,
    version: 1,
    markers: markers.map(({ sheet: _sheet, point: _point, pointLabel: _pointLabel, ...marker }) => marker),
    // A lost text stays announced by the map, exactly as in the saved competition.
    originalKmlFile: originalRoute === 'none' ? null : ORIGINAL_KML_FILE,
  };
}

/** Every photo of the map, with the name a person knows it by. */
export const mapPhotos = (document: MapDocument): Array<{ id: string; filename: string }> => [
  ...document.markers.flatMap((m) => (m.photoId ? [{ id: m.photoId, filename: m.displayName || m.name }] : [])),
  ...document.noGpsPhotos.map((p) => ({ id: p.photoId, filename: p.displayName || p.filename })),
];
