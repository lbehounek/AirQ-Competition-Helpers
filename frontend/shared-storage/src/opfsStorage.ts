/**
 * OPFS (Origin Private File System) storage implementation
 * Used for web browser storage
 */

import type {
  SafeReadStorage,
  DirectoryHandle,
  StorageHandles,
  SessionDirectoryHandles,
  ReadJSONResult,
} from './types';
import {
  savePhotoThumb as savePhotoThumbImpl,
  getPhotoThumb as getPhotoThumbImpl,
  deletePhotoThumb as deletePhotoThumbImpl,
} from './photoThumbs';
import { errorMessage, isNotFoundError } from './errors';
import { guardedWrite } from './writeGuard';

/**
 * Sanitize filename to prevent path traversal and invalid characters
 */
function sanitizeFileName(input: string): string {
  // Remove path separators and control characters
  const removedUnsafe = input
    .replace(/[\\/]/g, '-')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  // Replace any remaining unsafe characters with '-'
  const normalized = removedUnsafe.replace(/[^A-Za-z0-9._-]/g, '-');
  // Enforce a reasonable max length (e.g., 128)
  const truncated = normalized.slice(0, 128);
  // Ensure non-empty
  return truncated.length > 0 ? truncated : 'file';
}

/**
 * Create a DirectoryHandle wrapper from an OPFS FileSystemDirectoryHandle
 */
function wrapOPFSHandle(handle: FileSystemDirectoryHandle, path: string): DirectoryHandle {
  return {
    path,
    _opfsHandle: handle,
  };
}

/**
 * Get the underlying OPFS handle from a DirectoryHandle
 */
function unwrapOPFSHandle(handle: DirectoryHandle): FileSystemDirectoryHandle {
  if (!handle._opfsHandle) {
    throw new Error('Invalid directory handle: missing OPFS handle');
  }
  return handle._opfsHandle;
}

/**
 * Write one whole file, asking `mayWrite` first.
 *
 * Asked twice at most, and never later than needed: before a NEW file is created
 * (an empty one would bring a deleted competition back into the list) and right
 * before `close()`, which is the moment the content of the file changes. A write
 * that may not finish is aborted, which leaves the file as it was.
 */
async function writeFile(
  dir: FileSystemDirectoryHandle,
  name: string,
  data: Blob,
  mayWrite: () => Promise<void>,
): Promise<void> {
  const existing = await dir.getFileHandle(name).catch((err: unknown) => {
    if (isNotFoundError(err)) return null;
    throw err;
  });
  if (!existing) await mayWrite();
  const w = await (existing ?? await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await w.write(data);
    await mayWrite();
  } catch (err) {
    await w.abort().catch(() => {}); // the first error is the one to report
    throw err;
  }
  await w.close();
}

/**
 * Pauses before another attempt to read a file, in ms; the first attempt is not in it.
 * In Chromium 153 with a write right after another, at most 3 attempts in a row failed.
 */
const READ_AGAIN_MS = [0, 10, 30, 60, 100];

/**
 * Open one stored file and `read` it. Rejects with a `NotFoundError` only when the file is
 * CONFIRMED missing, which is what callers take as a permission to create or delete.
 *
 * WHY (2026-12-31): while another tab swaps new content in, reading a file that is there
 * fails for a moment, now with `NotReadableError`, now with `NotFoundError`. Taken for
 * "missing", that emptied the folder of a finished competition. The look-up of the name
 * (`getFileHandle`) never failed in 20 000 attempts during such writes, so only it can say
 * that there is no file. Everything after it is tried again, from the look-up on, because
 * the file may really be deleted in the meantime.
 */
async function readFile<T>(dir: FileSystemDirectoryHandle, name: string, read: (file: File) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const handle = await dir.getFileHandle(name, { create: false });
    try {
      return await read(await handle.getFile());
    } catch (err) {
      if (attempt < READ_AGAIN_MS.length) {
        await new Promise((resolve) => setTimeout(resolve, READ_AGAIN_MS[attempt]));
        continue;
      }
      if (!isNotFoundError(err)) throw err;
      throw Object.assign(new Error('The file is there and could not be read', { cause: err }), { name: 'NotReadableError' });
    }
  }
}

/**
 * OPFS Storage implementation
 *
 * Every method that changes something runs inside `guardedWrite`, so a tab whose
 * competition was taken over by another one cannot write (see writeGuard.ts). A
 * new such method has to do the same. `init` and `isAvailable` are left out: they
 * touch nothing that belongs to a competition.
 */
export class OPFSStorage implements SafeReadStorage {
  private sessionsHandle: FileSystemDirectoryHandle | null = null;

  async init(): Promise<StorageHandles> {
    const storage: any = (navigator as any).storage;
    if (!storage || typeof storage.getDirectory !== 'function') {
      throw new Error('OPFS not supported');
    }

    const root: FileSystemDirectoryHandle = await storage.getDirectory();
    const sessions = await root.getDirectoryHandle('sessions', { create: true });
    this.sessionsHandle = sessions;

    return {
      root: wrapOPFSHandle(root, '/'),
      sessions: wrapOPFSHandle(sessions, '/sessions'),
    };
  }

  async ensureSessionDirs(sessionId: string): Promise<SessionDirectoryHandles> {
    if (!this.sessionsHandle) {
      await this.init();
    }

    const path = `/sessions/${sessionId}`;
    return guardedWrite(path, async (mayWrite) => {
      await mayWrite();
      const dir = await this.sessionsHandle!.getDirectoryHandle(sessionId, { create: true });
      const photos = await dir.getDirectoryHandle('photos', { create: true });
      return { dir: wrapOPFSHandle(dir, path), photos: wrapOPFSHandle(photos, `${path}/photos`) };
    });
  }

  async writeJSON(dir: DirectoryHandle, name: string, data: unknown): Promise<void> {
    // Turned into text before the first await: the caller may change the object.
    const content = new Blob([JSON.stringify(data)], { type: 'application/json' });
    await guardedWrite(dir.path, (mayWrite) => writeFile(unwrapOPFSHandle(dir), name, content, mayWrite));
  }

  async readJSON<T>(dir: DirectoryHandle, name: string): Promise<T | null> {
    // Kept for callers that treat "missing" and "unreadable" alike; the lossy
    // collapse to null happens here and nowhere else.
    const result = await this.readJSONResult<T>(dir, name);
    return result.status === 'ok' ? result.data : null;
  }

  async readJSONResult<T>(dir: DirectoryHandle, name: string): Promise<ReadJSONResult<T>> {
    let text: string;
    try {
      text = await readFile(unwrapOPFSHandle(dir), name, (file) => file.text());
    } catch (err) {
      // NotFoundError is the only "it is not there" signal, and `readFile` lets it
      // through only when it is true. Everything else (NotReadableError,
      // InvalidStateError, TypeMismatchError for a directory of that name) leaves open
      // that the user's data still exists.
      if (isNotFoundError(err)) return { status: 'missing' };
      return { status: 'unreadable', reason: 'io', message: errorMessage(err), errorName: (err as { name?: string } | null)?.name };
    }
    try {
      return { status: 'ok', data: JSON.parse(text) as T };
    } catch (err) {
      // Includes the zero-length file that `writeJSON` leaves when the tab dies
      // between `getFileHandle({ create: true })` and the writable's `close()`.
      return { status: 'unreadable', reason: 'parse', message: errorMessage(err), text };
    }
  }

  async savePhotoFile(photosDir: DirectoryHandle, photoId: string, file: File): Promise<void> {
    const opfsDir = unwrapOPFSHandle(photosDir);
    const safeId = sanitizeFileName(photoId);
    if (safeId !== photoId) {
      console.warn(`Sanitized photoId for save: '${photoId}' -> '${safeId}'`);
    }
    await guardedWrite(photosDir.path, (mayWrite) => writeFile(opfsDir, safeId, file, mayWrite));
  }

  async getPhotoBlob(photosDir: DirectoryHandle, photoId: string): Promise<Blob> {
    const opfsDir = unwrapOPFSHandle(photosDir);
    const safeId = sanitizeFileName(photoId);
    if (safeId !== photoId) {
      console.warn(`Sanitized photoId for read: '${photoId}' -> '${safeId}'`);
    }
    return readFile(opfsDir, safeId, async (file) => file);
  }

  async deletePhotoFile(photosDir: DirectoryHandle, photoId: string): Promise<void> {
    const opfsDir = unwrapOPFSHandle(photosDir);
    const safeId = sanitizeFileName(photoId);
    if (safeId !== photoId) {
      console.warn(`Sanitized photoId for delete: '${photoId}' -> '${safeId}'`);
    }
    await guardedWrite(photosDir.path, async (mayWrite) => {
      await mayWrite();
      await opfsDir.removeEntry(safeId);
    });
  }

  async savePhotoThumb(photosDir: DirectoryHandle, photoId: string, blob: Blob): Promise<void> {
    return savePhotoThumbImpl(this, photosDir, photoId, blob);
  }

  async getPhotoThumb(photosDir: DirectoryHandle, photoId: string): Promise<Blob | null> {
    return getPhotoThumbImpl(this, photosDir, photoId);
  }

  async deletePhotoThumb(photosDir: DirectoryHandle, photoId: string): Promise<void> {
    return deletePhotoThumbImpl(this, photosDir, photoId);
  }

  async clearDirectory(dir: DirectoryHandle): Promise<void> {
    const opfsDir = unwrapOPFSHandle(dir);
    const anyDir: any = opfsDir as any;
    if (!anyDir?.entries) return;

    await guardedWrite(dir.path, async (mayWrite) => {
      for await (const [name, handle] of anyDir.entries()) {
        // Outside the `try`: "you may not" is not one of the failures to ignore.
        await mayWrite();
        try {
          await opfsDir.removeEntry(name, {
            recursive: (handle as any)?.kind === 'directory'
          });
        } catch {
          // best effort; ignore failures
        }
      }
    });
  }

  async deleteSessionDir(sessionId: string): Promise<void> {
    if (!this.sessionsHandle) {
      await this.init();
    }

    await guardedWrite(`/sessions/${sessionId}`, async (mayWrite) => {
      await mayWrite();
      await this.sessionsHandle!.removeEntry(sessionId, { recursive: true });
    });
  }

  async getDirectoryHandle(
    parent: DirectoryHandle,
    name: string,
    options?: { create?: boolean }
  ): Promise<DirectoryHandle> {
    const opfsDir = unwrapOPFSHandle(parent);
    const path = `${parent.path}/${name}`;
    // Most callers ask for a directory that exists, so creating (the only part
    // that changes anything) is tried second.
    try {
      return wrapOPFSHandle(await opfsDir.getDirectoryHandle(name), path);
    } catch (err) {
      if (!options?.create || !isNotFoundError(err)) throw err;
    }
    return guardedWrite(path, async (mayWrite) => {
      await mayWrite();
      return wrapOPFSHandle(await opfsDir.getDirectoryHandle(name, { create: true }), path);
    });
  }

  async isAvailable(): Promise<boolean> {
    try {
      const storage: any = (navigator as any).storage;
      if (!storage || typeof storage.getDirectory !== 'function') return false;

      const root: any = await storage.getDirectory?.();
      if (!root?.getFileHandle || !root?.getDirectoryHandle) return false;

      // Test write capability
      const test = await root.getFileHandle('opfs-test.tmp', { create: true });
      if (!test?.createWritable) return false;

      const w = await test.createWritable();
      await w.write(new Blob([new Uint8Array([1, 2, 3])]));
      await w.close();

      try {
        await root.removeEntry('opfs-test.tmp');
      } catch {
        // Cleanup failed; still consider write support present
      }

      return true;
    } catch {
      return false;
    }
  }

  async getStorageEstimate(): Promise<{ usage: number | null; quota: number | null }> {
    try {
      const estimate: any = await (navigator as any).storage?.estimate?.();
      return {
        usage: estimate?.usage ?? null,
        quota: estimate?.quota ?? null,
      };
    } catch {
      return { usage: null, quota: null };
    }
  }

  async listDirectory(dir: DirectoryHandle): Promise<Array<{ name: string; isDirectory: boolean }>> {
    const opfsDir = unwrapOPFSHandle(dir);
    const anyDir: any = opfsDir as any;
    const entries: Array<{ name: string; isDirectory: boolean }> = [];

    if (!anyDir?.entries) return entries;

    for await (const [name, handle] of anyDir.entries()) {
      entries.push({
        name,
        isDirectory: (handle as any)?.kind === 'directory',
      });
    }

    return entries;
  }
}

// Export singleton instance
export const opfsStorage = new OPFSStorage();
