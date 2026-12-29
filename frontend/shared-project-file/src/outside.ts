/**
 * The file outside the storage: where the user saves it and which one they open. The
 * only place in the package that knows the ways of a browser and of the Windows app.
 */
import { PART_BYTES, remoteBytes, type ByteSource } from './bytes';
import { CancelledError, stopIfCancelled } from './cancel';
import { messageOf } from './places';
import type { WindowsBridge } from './windows';

export type WriteResult =
  /** On the disk, whole. */
  | { status: 'written'; fileName: string }
  /**
   * The browser has it as a download and never tells how it ended. So nothing may be
   * deleted on the strength of this; ask the user whether the file is there.
   */
  | { status: 'handed-over'; fileName: string }
  /** The user closed the window for saving, or cancelled. Nothing is left behind. */
  | { status: 'cancelled' }
  | { status: 'not-enough-space'; neededBytes: number; freeBytes: number | null }
  | { status: 'failed'; message: string };

export interface WriteOptions {
  signal?: AbortSignal;
  /** The place is chosen and the writing starts, then after every part; 0 to 1. */
  onProgress?: (fraction: number) => void;
}

/** How long a download may take to start. Its address must exist until then. */
const DOWNLOAD_STARTS_MS = 60_000;

/** The window for saving that Chrome and Edge have; TypeScript does not know it yet. */
type SaveFilePicker = (options: {
  suggestedName: string;
  types: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<FileSystemFileHandle & { remove?: () => Promise<void> }>;

const nameOf = (error: unknown) => (error as { name?: string } | null)?.name;

/** Will the user choose the place, and may so overwrite a file? A download never does. */
export const choosesPlace = (): boolean => 'showSaveFilePicker' in globalThis;

/** Give the file to the browser as an ordinary download. */
function download(file: Blob, fileName: string): WriteResult {
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.append(link); // Firefox ignores a click on a link outside the page
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_STARTS_MS);
  return { status: 'handed-over', fileName };
}

/** Read the file in parts and pass each one on. */
async function eachPart(file: ByteSource, { signal, onProgress }: WriteOptions, write: (bytes: Uint8Array<ArrayBuffer>) => Promise<void>): Promise<void> {
  onProgress?.(0);
  for (let at = 0; at < file.size; at += PART_BYTES) {
    stopIfCancelled(signal);
    const end = Math.min(at + PART_BYTES, file.size);
    await write(new Uint8Array(await file.slice(at, end).arrayBuffer()));
    onProgress?.(end / file.size);
  }
  stopIfCancelled(signal);
}

/**
 * Save from a browser. Chrome and Edge let the page write the file itself, so it knows
 * how it ended. Everywhere else, and when the browser refuses its window, it is a
 * download. Call it from a click: without one the browser shows no window. Never rejects.
 */
export async function writeInBrowser(file: Blob, fileName: string, options: WriteOptions = {}): Promise<WriteResult> {
  const showSaveFilePicker = (globalThis as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
  if (!showSaveFilePicker) return download(file, fileName);

  let handle: Awaited<ReturnType<SaveFilePicker>>;
  try {
    handle = await showSaveFilePicker({ suggestedName: fileName, types: [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }] });
  } catch (error) {
    if (nameOf(error) === 'AbortError') return { status: 'cancelled' };
    return download(file, fileName); // refused by a policy, an embedding page or a company setting
  }

  try {
    const stream = await handle.createWritable();
    try {
      await eachPart(file, options, (bytes) => stream.write(bytes));
      await stream.close(); // only now the file gets its content, all at once
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
    return { status: 'written', fileName: handle.name };
  } catch (error) {
    // The browser has created an empty file when the place was chosen. A file with
    // content is an older one the user has picked, and stays.
    const size = await handle.getFile().then((left) => left.size, () => null);
    if (size === 0) await handle.remove?.().catch(() => {});
    if (error instanceof CancelledError) return { status: 'cancelled' };
    if (nameOf(error) === 'QuotaExceededError') return { status: 'not-enough-space', neededBytes: file.size, freeBytes: null };
    return { status: 'failed', message: messageOf(error) };
  }
}

/** Save from the Windows app, through the native window and the main process. Never rejects. */
export async function writeOnWindows(
  { projectFile }: WindowsBridge,
  file: ByteSource,
  fileName: string,
  { competitionId, ...options }: WriteOptions & { competitionId: string },
): Promise<WriteResult> {
  let token: string | null = null;
  try {
    const started = await projectFile.startSave(fileName, file.size, competitionId);
    if (started.status !== 'ready') return started;
    token = started.token;
    let full: WriteResult | null = null;
    await eachPart(file, options, async (bytes) => {
      const written = await projectFile.writePart(started.token, bytes);
      if (written.status === 'written') return;
      full = written;
      throw new Error('Not enough space');
    }).catch((error: unknown) => { if (!full) throw error; });
    if (full) return full; // the main process has removed it already
    await projectFile.finishSave(token);
    return { status: 'written', fileName: started.fileName };
  } catch (error) {
    if (token) await projectFile.abortSave(token).catch(() => {});
    return error instanceof CancelledError ? { status: 'cancelled' } : { status: 'failed', message: messageOf(error) };
  }
}

/** A file the user has chosen to open. */
export interface PickedFile {
  name: string;
  content: ByteSource;
  /** Call it when nothing more will be read. */
  close?: () => void;
}

/** Ask with the native window which file to open; null when the user closed it. */
export async function pickOnWindows({ projectFile }: WindowsBridge, competitionId: string | null): Promise<PickedFile | null> {
  const picked = await projectFile.startOpen(competitionId);
  if (picked.canceled) return null;
  const { token, name, size } = picked;
  return {
    name,
    content: remoteBytes(size, (from, length) => projectFile.readPart(token, from, length)),
    close: () => { projectFile.closeOpened(token).catch((error: unknown) => console.warn('A file stayed open:', error)); },
  };
}
