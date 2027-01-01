// Who still needs the file of a photo from the map.
//
// `competitions/{id}/photos/` is shared: the map writes the `pm-` files, the editor
// prints them. Each app used to decide alone when to delete one, so deleting a photo
// on the map destroyed the picture on the editor's sheet (STO-12, LPH-06, 2026-12-29).
// Now the last holder deletes it, and both apps ask here who the holders are.
//
// The sessions belong to the other app and may come from any older version, so they
// are read as `unknown`: a part that is not as expected holds nothing. Whether the
// FILE of the session could be read at all is for the caller, who must keep the
// photo when it could not.

/**
 * Where the editor has a photo. In `candidates` it disappears once the map does not send
 * it; `aside` is there as well, but it has been on a sheet, so it stays. `removed` = taken
 * away by the user, but can be returned.
 */
export type EditorHolding = 'sheet' | 'candidates' | 'aside' | 'removed';

/** Property `key` of anything; `undefined` for what is not an object. */
const at = (value: unknown, key: string): unknown =>
  (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined);

/** True when `list` is an array with an entry whose `key` is `photoId`. */
const lists = (list: unknown, key: string, photoId: string): boolean =>
  Array.isArray(list) && list.some((entry: unknown) => at(entry, key) === photoId);

/**
 * Where the editor's `session.json` has the photo, the most important place first, or
 * `null`. Looks at the sheets of BOTH modes: those not on screen are printed as well.
 */
export function whereEditorHolds(editorSession: unknown, photoId: string): EditorHolding | null {
  const onSheet = ['sets', 'setsTrack', 'setsTurning'].some((sheets) =>
    ['set1', 'set2'].some((set) => lists(at(at(at(editorSession, sheets), set), 'photos'), 'id', photoId)));
  if (onSheet) return 'sheet';
  const tray = at(at(editorSession, 'candidates'), 'photos');
  if (lists(tray, 'id', photoId)) {
    // The same rule as `wasOnSheet` in the editor.
    const wasOnSheet = (tray as unknown[]).some((entry) => at(entry, 'id') === photoId
      && (at(entry, 'keptOff') !== undefined || at(entry, 'returnedFromSet2') === true));
    return wasOnSheet ? 'aside' : 'candidates';
  }
  return lists(at(editorSession, 'removedMapPhotos'), 'id', photoId) ? 'removed' : null;
}

/**
 * Whether the user has just removed the photo in the editor and can still take that back
 * there (2026-12-31). The editor deletes the file itself once he cannot, or at its next
 * start, so the map must leave it alone.
 */
export function editorMayRestore(editorSession: unknown, photoId: string): boolean {
  const unused = at(editorSession, 'unusedPhotoFiles');
  return Array.isArray(unused) && unused.includes(photoId);
}

/**
 * Copies the map keeps in `corridors/` when the user replaces a damaged session by an
 * empty one. The photos of the damaged one are on the new map no more, but someone may
 * still rescue them from the copy, so their files must stay.
 */
export const DAMAGED_MAP_SESSION_PREFIX = 'session.damaged-';

/** Whether the map's `corridors/session.json` has the photo, on the map or without a place. */
export function mapHolds(mapSession: unknown, photoId: string): boolean {
  return lists(at(mapSession, 'markers'), 'photoId', photoId) || lists(at(mapSession, 'noGpsPhotos'), 'photoId', photoId);
}

/**
 * Whether this really is a session of the map. A file that parsed into something else
 * says nothing about the photos, and "nothing" must not be read as "not needed".
 */
export function isMapSession(mapSession: unknown): boolean {
  return Array.isArray(at(mapSession, 'markers'));
}

/** The same for the editor's session. */
export function isEditorSession(editorSession: unknown): boolean {
  return ['set1', 'set2'].every((set) => Array.isArray(at(at(at(editorSession, 'sets'), set), 'photos')));
}
