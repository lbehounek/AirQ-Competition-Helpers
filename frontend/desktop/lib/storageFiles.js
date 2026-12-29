// Bodies of the `storage-*` IPC handlers, extracted from `main.js` so they can be
// tested on a real directory without Electron (same pattern as
// `lib/sampleCompetition.js`). `main.js` only binds them to channels.

const fs = require('node:fs');
const path = require('node:path');
const { sanitizeFileName, validateStoragePath } = require('./pathValidation');
const { atomicWriteFileSync } = require('./atomicWrite');
const { readJsonFileResult, writeJsonFile } = require('./jsonFile');

// Extensions a stored photo may have, in lookup order. '' covers files written
// without one.
const PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', ''];

/** The most a page may ask for at once; it asks for 8 MB. */
const MAX_PART_BYTES = 16 * 1024 * 1024;

const MIME_BY_EXTENSION = { '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };

/** File extension for a photo's MIME type; `.jpg` when it is unknown. */
function extensionForMime(mimeType) {
  if (!mimeType) return '.jpg';
  return ['png', 'gif', 'webp'].filter((t) => mimeType.includes(t)).map((t) => `.${t}`)[0] || '.jpg';
}

/** Is this path, relative to the root, the list of competitions or one of its copies? */
const isCompetitionsIndex = (relativePath) => /^competitions-index\b.*\.json$/i.test(relativePath);

/**
 * Build the storage operations over one root directory.
 *
 * @param {() => string} getRoot returns the storage root. A function because
 *   Electron knows the user-data path only once the app is ready.
 */
function createStorageFiles(getRoot) {
  /** Validate a directory path that came from the renderer. */
  const insideRoot = (dirPath) => validateStoragePath(dirPath, getRoot());

  /**
   * Path of an already sanitised name inside `dirPath`. The JOINED path is
   * validated as well, not only its parts, and must lie strictly below the root
   * (SEC-10): the result is what gets written or deleted, and it must never be
   * the root itself.
   */
  const joinBelowRoot = (dirPath, safeName) =>
    validateStoragePath(path.join(insideRoot(dirPath), safeName), getRoot(), { allowRoot: false });

  const childPath = (dirPath, name) => joinBelowRoot(dirPath, sanitizeFileName(name));

  const sessionsPath = () => path.join(getRoot(), 'sessions');

  /** Path of the stored photo with this id, or null. */
  const findPhoto = (photosPath, photoId) =>
    PHOTO_EXTENSIONS.map((ext) => ({ ext, filePath: joinBelowRoot(photosPath, sanitizeFileName(photoId) + ext) }))
      .find(({ filePath }) => fs.existsSync(filePath)) || null;

  /** The same, but a photo that is not there throws, marked for the page (see `getPhoto`). */
  const requirePhoto = (photosPath, photoId) => {
    const found = findPhoto(photosPath, photoId);
    if (!found) throw new Error(`NotFound: no photo file for '${sanitizeFileName(photoId)}'`);
    return found;
  };

  return {
    /** Create the root and sessions directories. Returns their paths. */
    init() {
      const rootPath = getRoot();
      fs.mkdirSync(sessionsPath(), { recursive: true });
      return { rootPath, sessionsPath: sessionsPath() };
    },

    /** Create a session's directories. Returns their paths. */
    ensureSessionDirs(sessionId) {
      const dirPath = childPath(sessionsPath(), sessionId);
      const photosPath = path.join(dirPath, 'photos');
      fs.mkdirSync(photosPath, { recursive: true });
      return { dirPath, photosPath };
    },

    /** Store `data` as JSON, atomically. */
    writeJson(dirPath, name, data) {
      writeJsonFile(childPath(dirPath, name), data);
    },

    /**
     * `writeJson` for a page. Refuses the list of competitions: only the main process
     * changes it (`competition-*` channels), because a page would write back a list it
     * read some time ago (STO-10, 2026-12-29). Reading it stays allowed.
     */
    writeJsonFromPage(dirPath, name, data) {
      if (isCompetitionsIndex(path.relative(getRoot(), childPath(dirPath, name)))) {
        throw new Error('The list of competitions is written by the main process only');
      }
      this.writeJson(dirPath, name, data);
    },

    /** Parsed content, or null when the file is missing OR unreadable. */
    readJson(dirPath, name) {
      const result = readJsonFileResult(childPath(dirPath, name));
      if (result.status === 'unreadable') console.error('Failed to read JSON:', result.message);
      return result.status === 'ok' ? result.data : null;
    },

    /** Like `readJson`, but says which of the two it was; see lib/jsonFile.js. */
    readJsonResult(dirPath, name) {
      return readJsonFileResult(childPath(dirPath, name));
    },

    /** Store a photo sent as base64, atomically. */
    savePhoto(photosPath, photoId, base64Data, mimeType) {
      const fileName = sanitizeFileName(photoId) + extensionForMime(mimeType);
      atomicWriteFileSync(joinBelowRoot(photosPath, fileName), Buffer.from(base64Data, 'base64'));
    },

    /**
     * Return a photo as `{ base64, mimeType }`.
     *
     * Signals a miss as a rejection whose message starts with `NotFound:`. The
     * renderer's ElectronStorage maps that prefix onto the same NotFoundError
     * the OPFS backend raises, which `getPhotoThumb`'s "regenerate on miss" path
     * keys off. Returning null here made an Electron miss indistinguishable from
     * a genuine read failure.
     */
    getPhoto(photosPath, photoId) {
      const found = requirePhoto(photosPath, photoId);
      return {
        base64: fs.readFileSync(found.filePath).toString('base64'),
        mimeType: MIME_BY_EXTENSION[found.ext] || 'image/jpeg',
      };
    },

    /**
     * Size of a photo in bytes. Together with `readPhotoPart` for saving a competition to
     * a file, which goes through all photos: whole and as text they took 1 GB of memory
     * (100 photos of 8 MB, 2026-12-29). A miss rejects like in `getPhoto`.
     */
    photoSize(photosPath, photoId) {
      const found = requirePhoto(photosPath, photoId);
      return fs.statSync(found.filePath).size;
    },

    /** `length` bytes of a photo from `from`; shorter at its end. */
    readPhotoPart(photosPath, photoId, from, length) {
      if (!Number.isSafeInteger(from) || from < 0 || !Number.isSafeInteger(length) || length < 1 || length > MAX_PART_BYTES) {
        throw new Error('Invalid part');
      }
      const found = requirePhoto(photosPath, photoId);
      const fd = fs.openSync(found.filePath, 'r');
      try {
        const bytes = new Uint8Array(length);
        return bytes.subarray(0, fs.readSync(fd, bytes, 0, length, from));
      } finally {
        fs.closeSync(fd);
      }
    },

    /** Delete a photo; silent when it is already gone. */
    deletePhoto(photosPath, photoId) {
      const found = findPhoto(photosPath, photoId);
      if (found) fs.unlinkSync(found.filePath);
    },

    /** Remove everything inside a directory. Refuses the storage root (SEC-10). */
    clearDirectory(dirPath) {
      const safePath = validateStoragePath(dirPath, getRoot(), { allowRoot: false });
      if (!fs.existsSync(safePath)) return;
      for (const entry of fs.readdirSync(safePath)) {
        fs.rmSync(path.join(safePath, entry), { recursive: true, force: true });
      }
    },

    /** Delete one session directory with its content. */
    deleteSession(sessionId) {
      fs.rmSync(childPath(sessionsPath(), sessionId), { recursive: true, force: true });
    },

    /**
     * Return the path of a subdirectory, creating it on request. A miss rejects
     * with the same `NotFound:` marker as `getPhoto`.
     */
    getDirectory(parentPath, name, create) {
      const dirPath = childPath(parentPath, name);
      if (create) {
        fs.mkdirSync(dirPath, { recursive: true });
      } else if (!fs.existsSync(dirPath)) {
        throw new Error(`NotFound: directory '${sanitizeFileName(name)}' does not exist`);
      }
      return dirPath;
    },

    /** List a directory as `{ name, isDirectory }[]`; empty when it is missing. */
    listDirectory(dirPath) {
      const safePath = insideRoot(dirPath);
      if (!fs.existsSync(safePath)) return [];
      return fs.readdirSync(safePath, { withFileTypes: true })
        .map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }));
    },
  };
}

module.exports = { createStorageFiles };
