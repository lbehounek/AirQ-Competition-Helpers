/**
 * Clipboard photo paste — Ctrl+V flow that mirrors the open-dialog import
 * pipeline (`electronPhotoImport.ts`). Two input shapes that the main
 * process resolves transparently for us:
 *
 *  1. File paths from Total Commander / Explorer / Finder. Main runs the
 *     same ext/symlink/size validation as `read-photo-file` AND seeds the
 *     `photoOpenAllowlist`, so we just call `readPhotoFile` per path.
 *  2. In-memory bitmap from a screenshot or "Copy image" — main returns
 *     base64 PNG inline, no follow-up IPC needed.
 *
 * Browser fallback (`navigator.clipboard.read` / clipboardData.items) is
 * intentionally NOT wired here: the photo-helper only ships inside the
 * desktop app, and the Async Clipboard API on the web can't read file
 * references copied from Total Commander at all (only inline bitmaps).
 * If the web build ever materialises, the existing `paste` listener in
 * `useClipboardPaste` will surface clipboardData.items for the bitmap-only
 * case — handled there, not duplicated here.
 */

import type { RefusedFile } from '../photoImport/checkPhotoFiles';
import { base64ToUint8Array, readPhotoPaths, refusedPath } from './electronPhotoImport';

// `window.electronAPI.readClipboardPhotos` / `readPhotoFile` are declared in
// `src/types/electronApi.ts` as an augmentation of shared-storage's
// `ElectronStorageAPI` — a local `declare global` collides with it (TS2717).

export interface ClipboardPhotoResult {
  files: File[];
  /** Files on the clipboard that could not be handed over, with the reason. */
  refused: RefusedFile[];
  /** True when the clipboard had no images and no usable file paths. */
  empty: boolean;
  /**
   * The IPC itself rejected before returning a structured result (channel
   * closed, untrusted sender, main crashed). Distinct from `refused`, which is
   * about single files, so the hook can say "couldn't read the clipboard".
   */
  ipcError?: unknown;
}

export function isClipboardPasteAvailable(): boolean {
  const api = window.electronAPI;
  return !!(api && typeof api.readClipboardPhotos === 'function');
}

const EMPTY: ClipboardPhotoResult = Object.freeze({
  files: [],
  refused: [],
  empty: true,
}) as ClipboardPhotoResult;

/**
 * Resolve the OS clipboard to a list of `File` objects.
 *
 * The main process takes at most 200 paths, so a runaway paste can't OOM the
 * renderer; the rest comes back as refused. Web-build callers (no Electron
 * API) get `EMPTY` and should fall through to the `clipboardData.items`
 * branch in their `paste` handler.
 */
export async function readPhotosFromClipboard(): Promise<ClipboardPhotoResult> {
  const api = window.electronAPI;
  if (!api?.readClipboardPhotos || !api?.readPhotoFile) return EMPTY;

  let payload;
  try {
    payload = await api.readClipboardPhotos();
  } catch (err) {
    // IPC threw before producing a structured result (untrusted sender,
    // channel closed, main crashed). Route via `ipcError` so the hook
    // surfaces an infrastructure message.
    return { files: [], refused: [], empty: false, ipcError: err };
  }
  if (!payload || payload.kind === 'empty') return EMPTY;

  if (payload.kind === 'image') {
    try {
      const bytes = base64ToUint8Array(payload.base64);
      const file = new File([bytes], payload.name, { type: payload.mimeType });
      return { files: [file], refused: [], empty: false };
    } catch {
      return { files: [], refused: [refusedPath(payload.name, 'unreadable')], empty: false };
    }
  }

  const { files, refused } = await readPhotoPaths(payload.paths);
  const all = [...refused, ...payload.rejected.map(({ path, reason }) => refusedPath(path, reason))];
  return { files, refused: all, empty: files.length === 0 && all.length === 0 };
}
