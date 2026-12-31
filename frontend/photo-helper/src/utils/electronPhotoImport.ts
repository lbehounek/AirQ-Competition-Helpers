/**
 * Photo import via Electron's native open dialog. Used by every drop zone of
 * the photo-helper (`usePhotoDropZone`) to bypass the HTML `<input type=file>` whose
 * starting directory cannot be programmatically seeded.
 *
 * The dialog defaults to the active competition's working folder, which
 * is also where KML / PNG / PDF exports default to. After the user picks
 * files, the dirname of the first selection becomes the new working
 * folder — so the user steers the persistent default by simply navigating
 * in any open or save dialog (feedback 2026-04-25).
 *
 * Nothing the user picked may be lost without a word: a file that cannot be
 * read is in `refused` with the reason, never just missing.
 */

import { claimsToBeHeic, dirnameOf } from '@airq/shared-storage';
import type { RefusalReason, RefusedFile } from '../photoImport/checkPhotoFiles';

// `window.electronAPI`'s photo-import channels (openPhotos / readPhotoFile /
// competitions) are declared in `src/types/electronApi.ts` as an augmentation
// of shared-storage's `ElectronStorageAPI`. See that file for why they cannot
// live in a local `declare global` block.

export interface PhotoImportResult {
  files: File[];
  /** Files the main process did not hand over; the message lists them. */
  refused: RefusedFile[];
  /** True only when the user explicitly cancelled the dialog. */
  cancelled: boolean;
  /** True if `setWorkingDir` rejected — the persistence side of the feature regressed but the import itself worked. */
  workingDirPersistFailed: boolean;
}

export function getCompetitionIdFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('competitionId') || null;
  } catch {
    return null;
  }
}

// Explicitly `Uint8Array<ArrayBuffer>`, not the bare `Uint8Array` (which
// widens to `ArrayBufferLike` and therefore admits `SharedArrayBuffer`).
// `BlobPart` / the `File` constructor only accept views over a plain
// `ArrayBuffer`, so the wider alias would not be assignable at the call sites.
export function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function isElectronPhotoImportAvailable(): boolean {
  const api = window.electronAPI;
  return !!(api && typeof api.openPhotos === 'function' && typeof api.readPhotoFile === 'function');
}

/** The name of a file from its path, Windows or not. */
const nameOf = (path: string): string => path.split(/[\\/]/).pop() || path;

/** Reasons the main process gives; anything else from it means "could not be opened". */
const MAIN_REASONS: ReadonlySet<string> = new Set<RefusalReason>(
  ['heic', 'unsupported', 'too-large', 'empty', 'too-many', 'unreadable'],
);

/** A file the main process turned down, as the message shows it. */
export function refusedPath(path: string, reason: string): RefusedFile {
  const known = MAIN_REASONS.has(reason) ? reason as RefusalReason : 'unreadable';
  const name = nameOf(path);
  return { name, reason: known === 'unsupported' && claimsToBeHeic({ name, type: '' }) ? 'heic' : known };
}

/**
 * Read the files behind allowlisted paths. Shared by the open window and Ctrl+V.
 * `read[i]` tells whether `paths[i]` worked.
 *
 * Reads run at once: each is a disk read and base64 in the main process and a
 * decode here, so overlapping them shaves seconds off a 9-photo import.
 */
export async function readPhotoPaths(
  paths: readonly string[],
): Promise<{ files: File[]; refused: RefusedFile[]; read: boolean[] }> {
  const settled = await Promise.all(paths.map(async (path): Promise<File | RefusedFile> => {
    try {
      const data = await window.electronAPI?.readPhotoFile?.(path);
      if (!data) return refusedPath(path, 'unreadable');
      if ('refused' in data) return refusedPath(path, data.refused);
      return new File([base64ToUint8Array(data.base64)], data.name, { type: data.mimeType });
    } catch (err) {
      console.warn('[photo import] could not read a file:', err);
      return refusedPath(path, 'unreadable');
    }
  }));
  return {
    files: settled.filter((result) => result instanceof File),
    refused: settled.filter((result): result is RefusedFile => !(result instanceof File)),
    read: settled.map((result) => result instanceof File),
  };
}

const EMPTY: PhotoImportResult = Object.freeze({
  files: [],
  refused: [],
  cancelled: true,
  workingDirPersistFailed: false,
}) as PhotoImportResult;

/**
 * Open the Electron native photo dialog and return reconstructed File objects,
 * with the files that could not be handed over beside them. The web build gets an
 * empty result (effectively a no-op), it uses its HTML `<input type=file>`.
 */
export async function openPhotosViaElectron(): Promise<PhotoImportResult> {
  const api = window.electronAPI;
  if (!api?.openPhotos || !api?.readPhotoFile) return EMPTY;

  // Read the competition's working dir (if any) to seed the dialog's
  // starting directory. Best-effort — failures are non-fatal; the
  // dialog will fall back to ~/Pictures.
  const competitionId = getCompetitionIdFromUrl();
  let workingDir: string | undefined;
  if (competitionId && api.competitions?.getWorkingDir) {
    try {
      const dir = await api.competitions.getWorkingDir(competitionId);
      if (dir) workingDir = dir;
    } catch (err) {
      // Keep this debug-level so a real IPC regression is at least
      // diagnosable in devtools, without polluting the user-visible
      // error channel for a best-effort lookup.
      console.debug('[photo import] getWorkingDir failed (using default):', err);
    }
  }

  const { paths, omitted } = await api.openPhotos(workingDir);
  if (paths.length === 0) return EMPTY;
  const { files, refused, read } = await readPhotoPaths(paths);

  // Promote the chosen folder to the working dir so subsequent dialogs
  // (saves, future imports) default there. Only seed from a path we
  // actually managed to read — promoting a directory we couldn't import
  // from would mislead the next dialog into a folder the user is already
  // having trouble with.
  let workingDirPersistFailed = false;
  if (competitionId && api.competitions?.setWorkingDir) {
    const firstOkIdx = read.indexOf(true);
    const seedPath = firstOkIdx >= 0 ? paths[firstOkIdx] : null;
    const dir = seedPath ? dirnameOf(seedPath) : null;
    if (dir) {
      try {
        await api.competitions.setWorkingDir(competitionId, dir);
      } catch (err) {
        workingDirPersistFailed = true;
        console.warn('[workingDir] persist failed:', err);
      }
    }
  }

  return {
    files,
    refused: [...refused, ...omitted.map((path) => refusedPath(path, 'too-many'))],
    cancelled: false,
    workingDirPersistFailed,
  };
}
