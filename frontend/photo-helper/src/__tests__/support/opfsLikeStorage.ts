/**
 * An in-memory storage double that behaves like the browser's OPFS in the two
 * ways the photo-persistence bugs of 2026-12-23 depended on, plus controllable
 * latency and failures.
 *
 * WHY `InMemoryStorage` alone is not enough:
 *  - On OPFS `getPhotoBlob` hands out the LIVE file. Writing that file again
 *    kills every `blob:` URL made from it (Chromium: ERR_UPLOAD_FILE_CHANGED),
 *    even when the bytes are identical. The plain double keeps old URLs
 *    working, so it cannot see PAR-PH-N01 at all.
 *  - Real writes take time, and most of the data loss happened only while one
 *    was still running. `beforeWrite` lets a test hold a chosen write open.
 */

import type { DirectoryHandle } from '@airq/shared-storage';
import { InMemoryStorage } from './inMemoryStorage';

/** One write about to happen; `name` is the JSON file name or the photo's filename. */
export type PendingWrite =
  | { kind: 'json'; name: string; path: string; data: unknown }
  | { kind: 'photo'; name: string; photoId: string };

/** One read about to happen. */
export type PendingRead =
  | { kind: 'json'; name: string; path: string }
  | { kind: 'photo'; photoId: string };

export class OpfsLikeStorage extends InMemoryStorage {
  /** Await a gate or throw to make the write slow or fail. Null = instant success. */
  beforeWrite: ((write: PendingWrite) => Promise<void> | void) | null = null;
  /** Same for reads: what happens to edits made while something is LOADING. */
  beforeRead: ((read: PendingRead) => Promise<void> | void) | null = null;
  /** Photo ids in the order their bytes were actually written. */
  readonly photoWrites: string[] = [];
  /** Photo ids in the order their files were deleted. */
  readonly photoDeletes: string[] = [];
  /** Blobs whose backing file was overwritten or removed: their URLs are dead. */
  readonly deadBlobs = new WeakSet<Blob>();

  override async writeJSON(dir: DirectoryHandle, name: string, data: unknown) {
    // Snapshot first: a held write must land the value it was called with.
    const snapshot: unknown = JSON.parse(JSON.stringify(data));
    await this.beforeWrite?.({ kind: 'json', name, path: dir.path, data: snapshot });
    return super.writeJSON(dir, name, snapshot);
  }

  override async readJSON<T>(dir: DirectoryHandle, name: string): Promise<T | null> {
    await this.beforeRead?.({ kind: 'json', name, path: dir.path });
    return super.readJSON<T>(dir, name);
  }

  override async getPhotoBlob(photosDir: DirectoryHandle, photoId: string) {
    await this.beforeRead?.({ kind: 'photo', photoId });
    return super.getPhotoBlob(photosDir, photoId);
  }

  override async savePhotoFile(photosDir: DirectoryHandle, photoId: string, file: File) {
    await this.beforeWrite?.({ kind: 'photo', name: file.name, photoId });
    this.invalidate(photosDir, photoId);
    this.photoWrites.push(photoId);
    return super.savePhotoFile(photosDir, photoId, file);
  }

  override async deletePhotoFile(photosDir: DirectoryHandle, photoId: string) {
    // `removeEntry` rejects for a missing file on OPFS; the base double does not.
    if (!this.hasPhoto(photosDir.path, photoId)) {
      throw Object.assign(new Error(`Photo not found: ${photoId}`), { name: 'NotFoundError' });
    }
    this.invalidate(photosDir, photoId);
    this.photoDeletes.push(photoId);
    return super.deletePhotoFile(photosDir, photoId);
  }

  /** Whether `photoId` has bytes in the directory at `photosPath`. */
  hasPhoto(photosPath: string, photoId: string): boolean {
    const dir = this.pathToEntry.get(photosPath);
    return dir?.kind === 'dir' && dir.children.get(photoId)?.kind === 'blob';
  }

  /** Mark the blob currently stored under `photoId` as no longer readable. */
  private invalidate(photosDir: DirectoryHandle, photoId: string): void {
    const dir = this.pathToEntry.get(photosDir.path);
    const file = dir?.kind === 'dir' ? dir.children.get(photoId) : undefined;
    if (file?.kind === 'blob') this.deadBlobs.add(file.blob);
  }
}

/**
 * Install `createObjectURL` / `revokeObjectURL` / `fetch` doubles that honour
 * `storage.deadBlobs`. Returns the live URL registry. A fetch rejects for a
 * revoked URL and for one whose backing file changed, as in a real browser.
 */
export function installBlobUrls(storage: OpfsLikeStorage): Map<string, Blob> {
  const urls = new Map<string, Blob>();
  let counter = 0;
  globalThis.URL.createObjectURL = (blob: Blob) => {
    const url = `blob:test/${++counter}`;
    urls.set(url, blob);
    return url;
  };
  globalThis.URL.revokeObjectURL = (url: string) => { urls.delete(url); };
  globalThis.fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const blob = urls.get(url);
    if (!blob || storage.deadBlobs.has(blob)) throw new TypeError(`Failed to fetch ${url}`);
    return new Response(await blob.arrayBuffer(), { headers: { 'Content-Type': blob.type } });
  };
  return urls;
}

const gates = new Set<() => void>();

/** A promise a test opens by hand, to hold a storage write in flight. */
export function makeGate(): { opened: Promise<void>; open: () => void } {
  let open = () => {};
  const opened = new Promise<void>(resolve => { open = resolve; });
  gates.add(open);
  return { opened, open };
}

/**
 * Open every gate made so far. Call from `afterEach`: the service's write queue
 * is a module singleton, so a gate a FAILED test never reached would block every
 * later test in the file and hide which one is really broken.
 */
export function openAllGates(): void {
  gates.forEach(open => open());
  gates.clear();
}

/** A small JPEG-typed file whose bytes depend on its name (so hashes differ). */
export function makeImageFile(name: string): File {
  const nameBytes = Array.from(name, c => c.charCodeAt(0) & 0xff);
  return new File([new Uint8Array([0xff, 0xd8, 0xff, ...nameBytes])], name, { type: 'image/jpeg' });
}

/** `count` distinct image files named `<prefix>0.jpg`, `<prefix>1.jpg`, … */
export function makeImageFiles(prefix: string, count: number): File[] {
  return Array.from({ length: count }, (_, i) => makeImageFile(`${prefix}${i}.jpg`));
}
