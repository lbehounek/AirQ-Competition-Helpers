/**
 * The documents inside a project file, format versions 1 to 4. Variants of the course, the
 * fourth one, are described in variants.ts.
 *
 * This is a described format, not a copy of the storage: an app may change how it
 * keeps its session, and files saved earlier still open. What raises `FORMAT_VERSION`:
 *   - a new optional field: no. Older apps ignore it.
 *   - a new value in a closed list (`oneOf`): no. An older app answers a file that uses
 *     it with `newer-format`, and still opens all files that do not. Values are never
 *     removed from a list: files with them exist.
 *   - another meaning of a field or a value, or a removed field: yes.
 *   - something an older app must not leave out without a word: yes, for the files that
 *     have it. That is all versions 2 to 4 are, see `formatVersionFor` in mapDocument.ts.
 * Full reasoning: docs/architecture/project-file-design.md.
 */
import { DISCIPLINES, UL_CLASSES } from '@airq/shared-discipline';
import { crc32, crcText } from './crc32';
import { drawingField } from './drawing';
import { mapSheetField } from './mapSheet';
import {
  ShapeError,
  aboutPhoto,
  flag,
  geoJson,
  isObject,
  leftOut,
  list,
  mayBeAbsent,
  nullable,
  number,
  oneOf,
  optional,
  orElse,
  record,
  repaired,
  text,
  textMatching,
  type PhotoName,
  type ReadNotes,
  type Shape,
  type TypeOf,
} from './shapes';

export const PROJECT_FORMAT = 'airq-project';
/** The newest version this app reads. What it writes: `formatVersionFor` in mapDocument.ts. */
export const FORMAT_VERSION = 4;

/** Fixed names inside the archive. Nothing else is ever read from it. */
export const MANIFEST_PATH = 'manifest.json';
export const EDITOR_PATH = 'editor.json';
export const MAP_PATH = 'map.json';
export const ROUTE_PATH = 'route/original.kml';
export const VARIANTS_PATH = 'variants.json';

/** Shape of the paper sheets. */
export const LAYOUT_MODES = ['landscape', 'portrait'] as const;
export type LayoutMode = (typeof LAYOUT_MODES)[number];

export type PhotoType = 'jpg' | 'png';
export const photoPath = (photoId: string, type: PhotoType): string => `photos/${photoId}.${type}`;

/**
 * Id of a photo. It becomes a file name on both platforms, so only what the apps
 * really generate is allowed: no dot, no slash, nothing to interpret as a path. The
 * excluded words are devices of Windows and the folder the thumbnails are kept in.
 */
const PHOTO_ID = /^(?!(?:thumbs|con|prn|aux|nul|com\d|lpt\d)$)[A-Za-z0-9_-]{1,100}$/i;

/**
 * Another id for a photo whose own one is not allowed. Always the same for the same id,
 * because the editor and the map refer to one photo independently of each other.
 */
const allowedId = (stored: string): string =>
  `${stored.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 60)}-${crcText(crc32(new TextEncoder().encode(stored)))}`;

/**
 * An id, checked strictly in a file from outside. In our own storage an unusual one is
 * replaced and noted in `renamed`: the photo is there and the apps show it, so it has to
 * get into the backup (review of 2026-12-29).
 */
const photoId: Shape<string> = {
  read(value, path, notes) {
    if (typeof value === 'string' && PHOTO_ID.test(value)) return value;
    if (!notes.tolerant) throw new ShapeError(path, 'a photo id');
    const stored = typeof value === 'number' ? String(value) : value;
    if (typeof stored === 'string' && stored !== '') {
      const id = allowedId(stored);
      notes.renamed.set(id, stored);
      return id;
    }
    // Without any id no picture can be found. The photo keeps its place on the sheet and
    // is reported as missing, each under an id of its own.
    const id = `photo-without-id-${notes.renamed.size + 1}`;
    notes.renamed.set(id, id);
    return id;
  },
  fields: (path) => [{ path }],
};

/** The photo a path belongs to, or null when it is not a path of a photo. */
export function photoIdOfPath(path: string): string | null {
  const id = /^photos\/([^/.]+)\.(?:jpg|png)$/.exec(path)?.[1];
  return id !== undefined && PHOTO_ID.test(id) ? id : null;
}

/** Each text on its own: one that makes no sense does not take the others along. */
const texts = list(text, { dropInvalid: true });
const emptyText = repaired(orElse(text, () => ''), () => '');
/** A number that means "not adjusted" when it is nonsense. */
const numberOr = (neutral: number) => repaired(number, () => neutral);

// ---------------------------------------------------------------- editor.json

/**
 * Crop, brightness and the other adjustments of one photo. The neutral values are those
 * of an untouched photo (`canvasStatePatch.ts` of the editor). The circle has none: at
 * a made-up place it would mark the wrong thing, so a damaged one is left out whole.
 */
const canvasState = record({
  position: repaired(record({ x: numberOr(0), y: numberOr(0) }), () => ({ x: 0, y: 0 })),
  scale: numberOr(1),
  // Not left out like the sharpness: without them the editor draws the photo black
  // (2026-12-30). The neutral contrast is 1.
  brightness: optional(numberOr(0)),
  contrast: optional(numberOr(1)),
  sharpness: optional(number),
  whiteBalance: optional(record({ temperature: numberOr(0), tint: numberOr(0), auto: repaired(flag, () => false) })),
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
  /** The kind of sheet the user keeps this photo of the map off. */
  keptOff: optional(oneOf('track', 'turningpoint')),
};

/** A photo of the editor made of `fields`. It never drops out of its sheet. */
function photoMadeOf<T extends { id: string; filename: string }>(fields: Shape<T>): Shape<T> {
  const named = aboutPhoto(fields, ({ id, filename }) => ({ photoId: id, filename }));
  return {
    read(value, path, notes) {
      if (!notes.tolerant || isObject(value)) return named.read(value, path, notes);
      // No record at all: it becomes a photo without an id, which is reported as missing.
      notes.leftBehind.add(path);
      return named.read({}, path, notes);
    },
    fields: named.fields,
  };
}
const editorPhoto = photoMadeOf(record(editorPhotoFields));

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
  setsTrack: mayBeAbsent(sheetPair(photo)),
  setsTurning: mayBeAbsent(sheetPair(photo)),
  /** The tray: photos not placed on a sheet, rejected ones included. */
  candidates: mayBeAbsent(record({ photos: orElse(list(photo), () => []) })),
  /** The editor stores it only after a click on the switch; see `layout.ts`. */
  layoutMode: optional(oneOf(...LAYOUT_MODES)),
  mapLabels: optional(texts),
  mapMarkerLabels: optional(texts),
  /** Ids of photos. */
  mapNotMeasured: optional(list(photoId)),
  /**
   * Photos of the map the user removed in the editor. Whole ones with their pictures,
   * because he can return them; without them the next look at the map would also put
   * them back on the sheet (2026-12-30).
   */
  removedMapPhotos: mayBeAbsent(list(photo)),
  /**
   * What the map wanted for each photo and what of it was carried out. Without it the
   * next look at the map would undo what the user moved by hand.
   */
  mapPicks: mayBeAbsent(list(
    record({ photoId, sent: flag, wanted: optional(oneOf('set1', 'set2')), applied: optional(oneOf('set1', 'set2')), point: optional(number), pointLabel: optional(text), filename: optional(text) }),
    { dropInvalid: true },
  )),
});

export const editorDocument = record(editorFieldsFor(editorPhoto));
export type EditorDocument = TypeOf<typeof editorDocument>;
export type EditorPhoto = TypeOf<typeof editorPhoto>;

/** `session.json` of the Photo Editor, with a decision about every one of its fields. */
export const storedEditorSession = record({
  ...editorFieldsFor(
    photoMadeOf(record({
      ...editorPhotoFields,
      sessionId: leftOut('id of the session on this computer; a new one is given on opening'),
      url: leftOut('address of the picture in the memory of one page'),
    })),
  ),
  id: leftOut('a new one is given on opening'),
  version: leftOut('counts the edits, it is not a version of the data'),
  competition_name: leftOut('a copy; the name in the list decides and is in the manifest'),
  unusedPhotoFiles: leftOut('files of removed photos waiting to be deleted on this computer'),
});

// ------------------------------------------------------------------- map.json

/** The photo of a stored record of the map that is of no use as a whole. */
function photoOfRaw(raw: unknown, notes: ReadNotes): PhotoName | undefined {
  if (!isObject(raw) || raw.photoId === undefined || raw.photoId === null) return undefined;
  const filename = [raw.displayName, raw.name, raw.filename].find((name) => typeof name === 'string' && name !== '');
  return { photoId: photoId.read(raw.photoId, '', notes), filename: typeof filename === 'string' ? filename : '' };
}

/** Markers made of `fields`; what is lost of one is noted under its photo. */
const markersOf = <T extends { photoId?: string; name: string; displayName?: string }>(fields: Shape<T>) =>
  list(
    aboutPhoto(fields, (m) => (m.photoId ? { photoId: m.photoId, filename: m.displayName || m.name } : undefined)),
    { dropInvalid: true, photoOf: photoOfRaw },
  );

const mapMarkerFields = {
  id: text,
  // Without a position it cannot be on a map; the map drops such a marker as well.
  lng: number,
  lat: number,
  name: emptyText,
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
  aboutPhoto(
    record({
      photoId,
      filename: text,
      displayName: optional(text),
      timestamp: optional(text),
      contentHash: optional(text),
    }),
    (photo) => ({ photoId: photo.photoId, filename: photo.displayName || photo.filename }),
  ),
  { dropInvalid: true, photoOf: photoOfRaw },
);

const route = orElse(nullable(geoJson), () => null);

/** The fields of the map that mean the same in its session and in the file. */
const mapFieldsFor = <T extends { photoId?: string; name: string; displayName?: string }>(marker: Shape<T>) => ({
  createdAt: optional(text),
  updatedAt: optional(text),
  mapStyleId: optional(text),
  discipline: optional(oneOf(...DISCIPLINES)),
  /** Of a competition of ultralights. Only what is checked depends on it. */
  ulClass: optional(oneOf(...UL_CLASSES)),
  use1NmAfterSp: optional(flag),
  // Everything computed from the route stays as it was computed: an old file has to
  // print what it printed, even after the computation has been corrected.
  geojson: route,
  leftSegments: route,
  rightSegments: route,
  gates: route,
  points: route,
  exactPoints: route,
  markers: orElse(markersOf(marker), () => []),
  groundMarkers: orElse(groundMarkers, () => []),
  noGpsPhotos: orElse(noGpsPhotos, () => []),
  noGpsTrayOpen: optional(flag),
  setBreakWaypointName: optional(text),
  /** What the course was drawn from, and a drawing that is not finished. */
  drawing: drawingField,
  drawingDraft: drawingField,
  /** The sheet of paper laid on the map, see `mapSheet.ts`. */
  mapSheet: mapSheetField,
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
      /** Place on the route the name of a turning point says. Computed by the map as well. */
      point: optional(number),
      pointLabel: optional(text),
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
  ulClass: optional(oneOf(...UL_CLASSES)),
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
      point: optional(number),
      pointLabel: optional(text),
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
  ulClass: optional(oneOf(...UL_CLASSES)),
  createdAt: optional(text),
  files: list(record({ path: text, size: number, crc32: textMatching(/^[0-9a-f]{8}$/, 'a checksum') })),
  /** Photos that were already missing when the file was saved. */
  missingPhotos: orElse(list(photoId), () => []),
});
export type Manifest = TypeOf<typeof manifestShape>;
