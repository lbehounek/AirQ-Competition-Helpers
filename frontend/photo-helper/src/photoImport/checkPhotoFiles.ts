/**
 * The one check of files on their way into the editor. Every way in (empty sheet,
 * single slot, "Add photos", Candidates, a drop anywhere, Ctrl+V, the Windows file
 * window) ends here, so the same file gets the same answer everywhere.
 *
 * It never drops a file silently: what is not in `photos` is in `refused`, with the
 * reason the user is told. Until 2026-12-29 each way in had its own filter and most
 * of them threw files away without a word (LPH-12, UX-03, LPH-N10).
 */
import {
  MAX_PHOTO_BYTES,
  PHOTO_HEAD_BYTES,
  claimsToBeHeic,
  claimsToBePhoto,
  sniffPhotoFormat,
} from '@airq/shared-storage';
import { hashBytes, type FileWithHash } from '../utils/contentHash';
import { isUnreadableFile } from './droppedFiles';

/** Why a file was not taken. Each has its own sentence under `importResult.reason`. */
export type RefusalReason =
  | 'heic'
  | 'unsupported'
  | 'too-large'
  | 'empty'
  | 'damaged'
  | 'unreadable'
  | 'too-many';

export interface RefusedFile {
  name: string;
  reason: RefusalReason;
}

export interface CheckedFiles {
  /** The files to add, in the order they came. */
  photos: FileWithHash[];
  refused: RefusedFile[];
}

/** Files checked at once. Each is decoded in full, tens of megabytes of memory for one photo. */
const CHECKED_AT_ONCE = 3;

/** Read a file or a part of it; null when that fails (moved, card pulled out, a folder). */
async function readBytes(blob: Blob): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Whether the browser can turn these bytes into a picture. An `<img>` would not do:
 * it "loads" a file that was cut in the middle and leaves the rest of it grey.
 */
async function isPicture(bytes: Uint8Array<ArrayBuffer>): Promise<boolean> {
  // Every browser with the storage the editor needs has this; tests may not.
  if (typeof createImageBitmap !== 'function') return true;
  try {
    (await createImageBitmap(new Blob([bytes]))).close();
    return true;
  } catch {
    return false;
  }
}

/**
 * Check one file. The order matters: the format is judged before the size, because
 * "too large" for a video would send the user to shrink something we never take.
 */
async function checkFile(file: File): Promise<FileWithHash | RefusalReason> {
  if (isUnreadableFile(file)) return 'unreadable';
  if (file.size === 0) return 'empty';
  // Only the start first, so that a huge wrong file is not read as a whole.
  const head = await readBytes(file.slice(0, PHOTO_HEAD_BYTES));
  if (!head) return 'unreadable';
  const format = sniffPhotoFormat(head);
  if (format === 'heic') return 'heic';
  // Unknown content under a photo's name goes on: the decoder has the last word.
  if (!format && !claimsToBePhoto(file)) return claimsToBeHeic(file) ? 'heic' : 'unsupported';
  if (file.size > MAX_PHOTO_BYTES) return 'too-large';
  const bytes = await readBytes(file);
  if (!bytes) return 'unreadable';
  if (!await isPicture(bytes)) return 'damaged';
  // Recognised by content: give it the standard type, for whatever reads it later.
  const type = format ? `image/${format}` : file.type;
  return {
    file: file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified }),
    contentHash: await hashBytes(bytes),
  };
}

/** Sort `files` into those to add and those to refuse. Keeps their order; never throws. */
export async function checkPhotoFiles(files: readonly File[]): Promise<CheckedFiles> {
  const results = new Array<FileWithHash | RefusalReason>(files.length);
  let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      // Anything unforeseen counts as unreadable: one odd file must not take the rest with it.
      results[i] = await checkFile(files[i]).catch(() => 'unreadable' as const);
    }
  };
  await Promise.all(Array.from({ length: CHECKED_AT_ONCE }, worker));
  const checked: CheckedFiles = { photos: [], refused: [] };
  results.forEach((result, i) => {
    if (typeof result === 'string') checked.refused.push({ name: files[i].name, reason: result });
    else checked.photos.push(result);
  });
  return checked;
}
