// Which photo files the main process hands to the editor, and why not the others.
//
// The reasons are those of `photo-helper/src/photoImport/checkPhotoFiles.ts`: the
// editor lists the refused names with one of them. The sizes and the first bytes
// follow `shared-storage/src/photoFileRules.ts`; `__tests__/photoFiles.test.js`
// compares the two, because this process cannot load TypeScript.

const fs = require('fs');
const path = require('path');

/** Largest photo the editor takes. */
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;

/** Photos handed over at once; more would take the page's memory. */
const MAX_PHOTOS_AT_ONCE = 200;

const PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png']);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

/** The type the first bytes say, or null when they are neither JPG nor PNG. */
function photoTypeOf(head) {
  if (head.subarray(0, 3).equals(JPEG_SIGNATURE)) return 'image/jpeg';
  if (head.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  return null;
}

/** The first bytes of a file. */
function readHead(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(8);
    fs.readSync(fd, head, 0, head.length, 0);
    return head;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Look at a file the user picked or copied: `{ mimeType }` when the editor may have
 * it, `{ refused: reason }` when not. Never throws.
 *
 * A name that says JPG or PNG is enough, the page checks the picture itself. Another
 * name (`photo.jfif`, no extension) needs the content of one, so that only photos
 * ever leave this process.
 */
function inspectPhotoFile(file) {
  try {
    // `lstat` does not follow a link, which could lead outside what the user chose.
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) return { refused: 'unreadable' };
    if (stat.size === 0) return { refused: 'empty' };
    const extension = path.extname(file).toLowerCase();
    const sniffed = photoTypeOf(readHead(file));
    if (!sniffed && !PHOTO_EXTENSIONS.has(extension)) return { refused: 'unsupported' };
    if (stat.size > MAX_PHOTO_BYTES) return { refused: 'too-large' };
    return { mimeType: sniffed ?? (extension === '.png' ? 'image/png' : 'image/jpeg') };
  } catch {
    return { refused: 'unreadable' };
  }
}

module.exports = { MAX_PHOTO_BYTES, MAX_PHOTOS_AT_ONCE, inspectPhotoFile, photoTypeOf };
