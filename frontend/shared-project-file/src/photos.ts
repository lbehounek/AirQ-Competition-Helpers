/** Photos: which are wanted, whether the content really is one, and what is wrong. */
import { photoPath, type EditorDocument, type MapDocument, type PhotoType } from './documents';
import { editorPhotos } from './editorDocument';
import { mapPhotos } from './mapDocument';

/**
 * - `missing`      the file is not there
 * - `unreadable`   it is there and could not be read
 * - `damaged`      its content is not what was saved
 * - `not-a-photo`  the content is neither JPG nor PNG
 * - `too-large`    over `MAX_PHOTO_BYTES`
 * - `unusable`     only when saving: the map's record of it is damaged (no position, for
 *                  example), so the map does not show the photo either
 */
export type PhotoProblemReason = 'missing' | 'unreadable' | 'damaged' | 'not-a-photo' | 'too-large' | 'unusable';

export interface PhotoProblem {
  photoId: string;
  /** The name the user knows the photo by. */
  filename: string;
  reason: PhotoProblemReason;
}

/**
 * Photos the two documents refer to, each once, although the map and the editor often
 * share one. An empty cell of the editor is not a photo.
 */
export function wantedPhotos(editor: EditorDocument | null, map: MapDocument | null): Map<string, string> {
  const wanted = new Map<string, string>();
  const all = [
    ...(editor ? editorPhotos(editor).filter((photo) => !photo.isPlaceholder) : []),
    ...(map ? mapPhotos(map) : []),
  ];
  for (const { id, filename } of all) if (!wanted.has(id)) wanted.set(id, filename);
  return wanted;
}

/** What the first bytes say the content is; the only two kinds the apps can show. */
export function photoType(head: Uint8Array): PhotoType | null {
  const startsWith = (...bytes: number[]) => bytes.every((byte, at) => head[at] === byte);
  if (startsWith(0xff, 0xd8, 0xff)) return 'jpg';
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  return null;
}

/**
 * The content as the file the storage takes. The type decides the extension on
 * Windows, and it comes from the content, not from anything written in the archive.
 */
export const photoFile = (photoId: string, blob: Blob, type: PhotoType): File =>
  new File([blob], photoPath(photoId, type).slice('photos/'.length), { type: type === 'png' ? 'image/png' : 'image/jpeg' });
