/**
 * Storage abstraction layer type definitions
 * Provides a common interface for OPFS (web) and native filesystem (Electron) storage
 */

/**
 * Directory handle abstraction - represents a directory in the storage system
 * For OPFS: wraps FileSystemDirectoryHandle
 * For Electron: wraps a path string
 */
export interface DirectoryHandle {
  /** Unique identifier for the directory (path for Electron, internal ID for OPFS) */
  path: string;
  /** The underlying handle (FileSystemDirectoryHandle for OPFS, null for Electron) */
  _opfsHandle?: FileSystemDirectoryHandle;
}

/**
 * Session directory handles returned after ensuring session directories exist
 */
export interface SessionDirectoryHandles {
  /** The session root directory */
  dir: DirectoryHandle;
  /** The photos subdirectory within the session */
  photos: DirectoryHandle;
}

/**
 * Root storage handles returned after initialization
 */
export interface StorageHandles {
  /** The root storage directory */
  root: DirectoryHandle;
  /** The sessions directory (contains all session subdirectories) */
  sessions: DirectoryHandle;
}

/**
 * Outcome of reading a JSON file, with "there is no file" kept apart from
 * "there is a file, but its content could not be obtained".
 *
 * WHY: `readJSON` returns `null` for both, and callers then wrote defaults over
 * a file that was only damaged or temporarily unreadable (STO-N02, SEC-N01).
 * The rule for callers: only `missing` may be answered by creating a new file.
 *
 * - `ok`          the file exists and parsed. `data` can legitimately be `null`
 *                 when the file contains the JSON literal `null`.
 * - `missing`     confirmed absent (the file or its parent directory).
 * - `unreadable`  the file is, or may be, there:
 *     - `parse`   the bytes were read but are not JSON (truncated, zero-length).
 *                 `text` carries them so the caller can keep a copy aside.
 *     - `io`      reading itself failed (locked, permission, storage gone).
 *                 Nothing is known about the content; a retry may succeed.
 */
export type ReadJSONResult<T> =
  | { status: 'ok'; data: T }
  | { status: 'missing' }
  | { status: 'unreadable'; reason: 'parse'; message: string; text: string }
  /** `errorName` is the browser's name for the failure, where there is one; for support. */
  | { status: 'unreadable'; reason: 'io'; message: string; errorName?: string };

/**
 * Storage interface that abstracts filesystem operations
 * Both OPFS and Electron implementations must conform to this interface
 */
export interface StorageInterface {
  /**
   * Initialize the storage system
   * @returns Root and sessions directory handles
   */
  init(): Promise<StorageHandles>;

  /**
   * Ensure session directories exist (creates if needed)
   * @param sessionId - The session identifier
   * @returns The session directory and photos subdirectory handles
   */
  ensureSessionDirs(sessionId: string): Promise<SessionDirectoryHandles>;

  /**
   * Write JSON data to a file
   * @param dir - Directory handle where the file should be written
   * @param name - Filename (e.g., 'session.json')
   * @param data - The data to serialize and write
   */
  writeJSON(dir: DirectoryHandle, name: string, data: unknown): Promise<void>;

  /**
   * Read JSON data from a file
   * @param dir - Directory handle where the file exists
   * @param name - Filename (e.g., 'session.json')
   * @returns Parsed JSON data, or null if the file doesn't exist OR could not
   *   be read. Never overwrite a file on the strength of this `null` — use
   *   `readJSONResult`, which tells the two apart.
   */
  readJSON<T>(dir: DirectoryHandle, name: string): Promise<T | null>;

  /**
   * Save a photo file to the photos directory
   * @param photosDir - Directory handle for photos
   * @param photoId - Unique identifier for the photo (used as filename)
   * @param file - The File object to save
   */
  savePhotoFile(photosDir: DirectoryHandle, photoId: string, file: File): Promise<void>;

  /**
   * Get a photo as a Blob
   * @param photosDir - Directory handle for photos
   * @param photoId - Unique identifier for the photo
   * @returns The photo as a Blob
   */
  getPhotoBlob(photosDir: DirectoryHandle, photoId: string): Promise<Blob>;

  /**
   * Delete a photo file
   * @param photosDir - Directory handle for photos
   * @param photoId - Unique identifier for the photo to delete
   */
  deletePhotoFile(photosDir: DirectoryHandle, photoId: string): Promise<void>;

  /**
   * Save a thumbnail blob into `photosDir/thumbs/{photoId}.jpg`.
   * The `thumbs` subdirectory is created on demand. Photo-map-culling
   * Phase 2 — see docs/photo-map-culling/implementation-plan.md.
   * @param photosDir - Directory handle for photos (NOT the thumbs dir)
   * @param photoId - Unique identifier for the source photo
   * @param blob - The thumbnail bytes (typically image/jpeg, ~200x150)
   */
  savePhotoThumb(photosDir: DirectoryHandle, photoId: string, blob: Blob): Promise<void>;

  /**
   * Read a thumbnail blob from `photosDir/thumbs/{photoId}.jpg`.
   * Returns null if the thumbs subdirectory or the specific thumb file
   * is missing — callers regenerate from the original on miss.
   */
  getPhotoThumb(photosDir: DirectoryHandle, photoId: string): Promise<Blob | null>;

  /**
   * Delete a thumbnail. Idempotent — silent if the thumb or the thumbs
   * subdirectory does not exist (cleanup paths shouldn't fail on
   * already-deleted state).
   */
  deletePhotoThumb(photosDir: DirectoryHandle, photoId: string): Promise<void>;

  /**
   * Clear all contents of a directory
   * @param dir - Directory handle to clear
   */
  clearDirectory(dir: DirectoryHandle): Promise<void>;

  /**
   * Delete a session directory and all its contents
   * @param sessionId - The session identifier to delete
   */
  deleteSessionDir(sessionId: string): Promise<void>;

  /**
   * Get a directory handle within a parent directory
   * @param parent - Parent directory handle
   * @param name - Name of the subdirectory
   * @param options - Options including whether to create if missing
   * @returns The directory handle
   */
  getDirectoryHandle(
    parent: DirectoryHandle,
    name: string,
    options?: { create?: boolean }
  ): Promise<DirectoryHandle>;

  /**
   * Check if the storage system is available and writable
   * @returns true if storage is available and functional
   */
  isAvailable(): Promise<boolean>;

  /**
   * Get storage usage statistics
   * @returns Storage usage and quota information
   */
  getStorageEstimate(): Promise<{
    usage: number | null;
    quota: number | null;
  }>;

  /**
   * List entries in a directory
   * @param dir - Directory handle to list
   * @returns Array of entry names and their types
   */
  listDirectory(dir: DirectoryHandle): Promise<Array<{ name: string; isDirectory: boolean }>>;
}

/**
 * `StorageInterface` plus the read that tells "missing" from "unreadable".
 * Both real backends implement it, and `initStorage()` / `getStorage()` return it.
 *
 * WHY a separate interface: the test doubles in photo-helper implement
 * `StorageInterface`, so a new required member there would break that package's
 * build. An optional member would be worse: a caller could silently fall back to
 * the ambiguous `readJSON`. Fold this back into `StorageInterface` once those
 * doubles have the method.
 */
export interface SafeReadStorage extends StorageInterface {
  /**
   * Read JSON data from a file, distinguishing a missing file from an
   * unreadable one. Identical semantics on both backends (pinned by
   * `__tests__/storageContract.test.ts`).
   * @param dir - Directory handle where the file exists
   * @param name - Filename (e.g., 'session.json')
   * @returns A `ReadJSONResult`. Never rejects: every failure is a result, so a
   *   caller cannot forget to handle one.
   */
  readJSONResult<T>(dir: DirectoryHandle, name: string): Promise<ReadJSONResult<T>>;
}

/**
 * Storage type identifier
 */
export type StorageType = 'opfs' | 'electron';

/**
 * Electron IPC API for storage operations (exposed via preload.js)
 */
export interface ElectronStorageAPI {
  isElectron: true;
  storage: {
    init: () => Promise<{ rootPath: string; sessionsPath: string }>;
    ensureSessionDirs: (sessionId: string) => Promise<{ dirPath: string; photosPath: string }>;
    writeJSON: (dirPath: string, name: string, data: unknown) => Promise<void>;
    readJSON: <T>(dirPath: string, name: string) => Promise<T | null>;
    readJSONResult: <T>(dirPath: string, name: string) => Promise<ReadJSONResult<T>>;
    savePhotoFile: (photosPath: string, photoId: string, base64Data: string, mimeType: string) => Promise<void>;
    getPhotoBlob: (photosPath: string, photoId: string) => Promise<{ base64: string; mimeType: string } | null>;
    deletePhotoFile: (photosPath: string, photoId: string) => Promise<void>;
    clearDirectory: (dirPath: string) => Promise<void>;
    deleteSessionDir: (sessionId: string) => Promise<void>;
    getDirectoryHandle: (parentPath: string, name: string, create: boolean) => Promise<string>;
    listDirectory: (dirPath: string) => Promise<Array<{ name: string; isDirectory: boolean }>>;
    getStorageStats: () => Promise<{ usage: number | null; quota: number | null }>;
  };
}

/**
 * Extended window interface for Electron environment
 */
declare global {
  interface Window {
    electronAPI?: ElectronStorageAPI;
  }
}
