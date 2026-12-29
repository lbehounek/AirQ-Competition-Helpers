/**
 * The three documents inside a project file, format version 1.
 *
 * This is a described format, not a copy of the storage: an app may change how it
 * keeps its session, and files saved earlier still open. Adding an optional field here
 * does not raise `FORMAT_VERSION`; changing the meaning of one or removing it does.
 * Full reasoning: docs/architecture/project-file-design.md.
 */
import { DISCIPLINES } from '@airq/shared-discipline';
import {
  flag,
  geoJson,
  leftOut,
  list,
  nullable,
  number,
  oneOf,
  optional,
  orElse,
  record,
  text,
  textMatching,
  type Shape,
  type TypeOf,
} from './shapes';

export const PROJECT_FORMAT = 'airq-project';
export const FORMAT_VERSION = 1;

/** Fixed names inside the archive. Nothing else is ever read from it. */
export const MANIFEST_PATH = 'manifest.json';
export const EDITOR_PATH = 'editor.json';
export const MAP_PATH = 'map.json';
export const ROUTE_PATH = 'route/original.kml';

export type PhotoType = 'jpg' | 'png';
export const photoPath = (photoId: string, type: PhotoType): string => `photos/${photoId}.${type}`;

/**
 * Id of a photo. It becomes a file name on both platforms, so only what the apps
 * really generate is allowed: no dot, no slash, nothing to interpret as a path. The
 * excluded words are devices of Windows and the folder the thumbnails are kept in.
 */
const PHOTO_ID = /^(?!(?:thumbs|con|prn|aux|nul|com\d|lpt\d)$)[A-Za-z0-9_-]{1,100}$/i;
const photoId = textMatching(PHOTO_ID, 'a photo id');

/** The photo a path belongs to, or null when it is not a path of a photo. */
export function photoIdOfPath(path: string): string | null {
  const id = /^photos\/([^/.]+)\.(?:jpg|png)$/.exec(path)?.[1];
  return id !== undefined && PHOTO_ID.test(id) ? id : null;
}

const texts = list(text);
const emptyText = orElse(text, () => '');

// ---------------------------------------------------------------- editor.json

/** Crop, brightness and the other adjustments of one photo. */
const canvasState = record({
  position: record({ x: number, y: number }),
  scale: number,
  brightness: optional(number),
  contrast: optional(number),
  sharpness: optional(number),
  whiteBalance: optional(record({ temperature: number, tint: number, auto: flag })),
  labelPosition: optional(oneOf('top-left', 'top-right', 'bottom-left', 'bottom-right')),
  circle: optional(
    nullable(record({ x: number, y: number, radius: number, color: oneOf('white', 'red', 'yellow'), visible: flag })),
  ),
});

const editorPhotoFields = {
  id: photoId,
  filename: emptyText,
  label: emptyText,
  /** Missing only in very old sessions, where the editor uses its defaults. */
  canvasState: optional(canvasState),
  uploadedAt: optional(text),
  flag: optional(oneOf('pick', 'pick-track', 'pick-turning', 'neutral', 'reject')),
  gps: optional(
    record({
      capturedAt: optional(record({ lng: number, lat: number, altitude: optional(number) })),
      subjectAt: optional(record({ lng: number, lat: number })),
      timestamp: optional(text),
    }),
  ),
  labelUpdatedAt: optional(text),
  contentHash: optional(text),
  /** An empty cell that keeps the numbering; there is no picture to it. */
  isPlaceholder: optional(flag),
  /** Waits in the tray because precision has no second sheet. */
  returnedFromSet2: optional(flag),
};
const editorPhoto = record(editorPhotoFields);

/** Both sheets of one kind, for photos described by `photo`. */
const sheetPair = <T>(photo: Shape<T>) => {
  const sheet = record({ title: emptyText, photos: orElse(list(photo), () => []) });
  return record({ set1: sheet, set2: sheet });
};

/** The fields of the editor that mean the same in its session and in the file. */
const editorFieldsFor = <T>(photo: Shape<T>) => ({
  createdAt: optional(text),
  updatedAt: optional(text),
  mode: orElse(oneOf('track', 'turningpoint'), () => 'track' as const),
  /** The sheets on screen; those of the other mode are in the two below. */
  sets: sheetPair(photo),
  setsTrack: optional(sheetPair(photo)),
  setsTurning: optional(sheetPair(photo)),
  /** The tray: photos not placed on a sheet, rejected ones included. */
  candidates: optional(record({ photos: orElse(list(photo), () => []) })),
  layoutMode: optional(oneOf('landscape', 'portrait')),
  mapLabels: optional(texts),
  mapMarkerLabels: optional(texts),
  mapNotMeasured: optional(texts),
});

export const editorDocument = record(editorFieldsFor(editorPhoto));
export type EditorDocument = TypeOf<typeof editorDocument>;
export type EditorPhoto = TypeOf<typeof editorPhoto>;

/** `session.json` of the Photo Editor, with a decision about every one of its fields. */
export const storedEditorSession = record({
  ...editorFieldsFor(
    record({
      ...editorPhotoFields,
      sessionId: leftOut('id of the session on this computer; a new one is given on opening'),
      url: leftOut('address of the picture in the memory of one page'),
    }),
  ),
  id: leftOut('a new one is given on opening'),
  version: leftOut('counts the edits, it is not a version of the data'),
  competition_name: leftOut('a copy; the name in the list decides and is in the manifest'),
});

// ------------------------------------------------------------------- map.json

const mapMarkerFields = {
  id: text,
  lng: number,
  lat: number,
  name: text,
  displayName: optional(text),
  label: optional(text),
  capturedAt: optional(record({ lng: number, lat: number, altitude: optional(number), timestamp: optional(text) })),
  photoId: optional(photoId),
  /** `pick` is what sessions from before May 2026 have; the map turns it into `pick-track`. */
  flag: optional(oneOf('pick', 'pick-track', 'pick-turning', 'reject')),
  labelUpdatedAt: optional(text),
  contentHash: optional(text),
};

const groundMarkers = list(record({ id: text, lng: number, lat: number, type: text }), { dropInvalid: true });
const noGpsPhotos = list(
  record({
    photoId,
    filename: text,
    displayName: optional(text),
    timestamp: optional(text),
    contentHash: optional(text),
  }),
  { dropInvalid: true },
);

const route = orElse(nullable(geoJson), () => null);

/** The fields of the map that mean the same in its session and in the file. */
const mapFieldsFor = <T>(marker: Shape<T>) => ({
  createdAt: optional(text),
  updatedAt: optional(text),
  mapStyleId: optional(text),
  discipline: optional(oneOf(...DISCIPLINES)),
  use1NmAfterSp: optional(flag),
  // Everything computed from the route stays as it was computed: an old file has to
  // print what it printed, even after the computation has been corrected.
  geojson: route,
  leftSegments: route,
  rightSegments: route,
  gates: route,
  points: route,
  exactPoints: route,
  markers: orElse(list(marker, { dropInvalid: true }), () => []),
  groundMarkers: orElse(groundMarkers, () => []),
  noGpsPhotos: orElse(noGpsPhotos, () => []),
  noGpsTrayOpen: optional(flag),
  setBreakWaypointName: optional(text),
});

export const mapDocument = record({
  ...mapFieldsFor(
    record({
      ...mapMarkerFields,
      /**
       * The sheet the map assigned to this photo by the route. Computed, like the
       * corridors, and kept for the same reason. It is needed to give the editor the
       * list of photos again (`mapPicks.ts`) without computing the route here.
       */
      sheet: optional(oneOf('set1', 'set2')),
    }),
  ),
  /** `lost`: the route came from a KML whose text could not be found any more. */
  originalRoute: oneOf('kept', 'none', 'lost'),
  /** Whether the map had already handed photos over to the editor. */
  handedOver: flag,
});
export type MapDocument = TypeOf<typeof mapDocument>;
export type MapMarker = MapDocument['markers'][number];

/** `corridors/session.json` of Photo Placement, with a decision about every field. */
export const storedMapSession = record({
  ...mapFieldsFor(record(mapMarkerFields)),
  id: leftOut('the id of the competition; a new one is given on opening'),
  version: leftOut('counts the edits, it is not a version of the data'),
  baseStyle: leftOut('sessions from before the choice of maps; read by mapDocument.ts'),
  originalKmlFile: leftOut('which of two files has the route now; `originalRoute` says what matters'),
});

// ------------------------------------------------------- what the list knows

/** The entry in the list of competitions, with a decision about every field. */
export const storedListEntry = record({
  name: text,
  discipline: optional(oneOf(...DISCIPLINES)),
  createdAt: optional(text),
  id: leftOut('a new one is given on opening'),
  lastModified: leftOut('opening is a change: an old date would offer the competition for deletion'),
  photoCount: leftOut('counted again'),
  photosRead: leftOut('only for the start page, never stored'),
  isActive: leftOut('belongs to the list, not to the competition'),
  workingDir: leftOut('a folder of this computer, which also gives away the name of its user'),
});

/**
 * `map-picks.json`, the list of photos the map hands over to the editor. It is made
 * again from the markers; only what cannot be made here is read from it.
 */
export const storedMapPicks = record({
  version: leftOut('made again'),
  updatedAt: leftOut('made again'),
  picks: list(
    record({
      photoId,
      set: optional(oneOf('set1', 'set2')),
      filename: leftOut('from the marker'),
      flag: leftOut('from the marker'),
      gps: leftOut('from the marker'),
      label: leftOut('from the marker'),
      labelUpdatedAt: leftOut('from the marker'),
    }),
    { dropInvalid: true },
  ),
  otherLabels: leftOut('from the markers'),
  markerLabels: leftOut('from the markers'),
});

// -------------------------------------------------------------- manifest.json

export const manifestShape = record({
  format: oneOf(PROJECT_FORMAT),
  formatVersion: number,
  savedAt: text,
  /** Which program saved it. Never who: the file may go to anybody. */
  savedBy: record({ platform: text, appVersion: optional(text) }),
  name: text,
  discipline: optional(oneOf(...DISCIPLINES)),
  createdAt: optional(text),
  files: list(record({ path: text, size: number, crc32: textMatching(/^[0-9a-f]{8}$/, 'a checksum') })),
  /** Photos that were already missing when the file was saved. */
  missingPhotos: orElse(list(photoId), () => []),
});
export type Manifest = TypeOf<typeof manifestShape>;
