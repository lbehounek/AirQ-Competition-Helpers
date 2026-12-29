// Project files (a whole competition in one ZIP) outside the storage: the native windows,
// writing the file in parts and reading it in parts. `main.js` only binds this to channels.
//
// WHY in parts: a competition can have gigabytes of photos. Sent whole, the file would be
// in memory several times; one part is 8 MB. And WHY by a token: the page never says a
// path. It can only read what the user picked and write where the user pointed, until it
// says it is done or leaves.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { renameWithRetrySync, resolveLink, sweepStaleTempFiles, tempPathFor } = require('./atomicWrite');

/** The page sends and asks for 8 MB (`PART_BYTES` in shared-project-file/src/bytes.ts). */
const MAX_PART_BYTES = 16 * 1024 * 1024;
/** The most a ZIP without extensions can have; the package makes nothing bigger. */
const MAX_FILE_BYTES = 0xffffffff;
const FILTERS = [{ name: 'ZIP', extensions: ['zip'] }];

/**
 * The suggested name, made safe but still readable. Not `coerceExportFileName`, which
 * turns every accented letter into a dash: this file is named by the competition, and
 * people look for it by that name.
 */
function projectFileName(suggested) {
  const base = (typeof suggested === 'string' ? suggested : '')
    .replace(/\.zip$/i, '')
    // Everything Windows forbids in a name, separators of folders above all.
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]+/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 120)
    .trim();
  if (!base) return 'airq.zip';
  return `${/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base) ? `_${base}` : base}.zip`;
}

/** Bytes this user can still write to the disk with `dir`; null when it cannot be told. */
async function freeBytesOf(dir) {
  try {
    const { bavail, bsize } = await fs.promises.statfs(dir);
    return bavail * bsize;
  } catch {
    return null; // some network and virtual disks do not say; the write itself will tell
  }
}

/** Is this a whole number from `min` to `max`? Everything from the page is checked. */
const isWithin = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

/**
 * Create the operations.
 *
 * @param {object} deps
 * @param {(options: object) => Promise<{filePath?: string}>} deps.showSaveDialog
 * @param {(options: object) => Promise<{canceled: boolean, filePaths: string[]}>} deps.showOpenDialog
 */
function createProjectFiles({ showSaveDialog, showOpenDialog }) {
  /** The file being written: `{ token, handle, temp, target, size, written }`, or null. */
  let saving = null;
  /** The file being read: `{ token, handle, size }`, or null. */
  let opened = null;
  /** Counts the pages. A window that was open while the page went away belongs to nobody. */
  let page = 0;

  /** The running save or opening; a token of an earlier one is refused. */
  const running = (current, token) => {
    if (!current || current.token !== token) throw new Error('This file is no longer open');
    return current;
  };

  /** Give a save up and leave nothing behind. What was at the target stays as it was. */
  async function dropSave(save) {
    if (saving === save) saving = null;
    await save.handle.close().catch(() => {}); // closed already when finishing has failed
    await fs.promises.unlink(save.temp).catch(() => {}); // renamed, or never created
  }

  /** Stop reading. */
  async function dropOpened(file) {
    if (opened === file) opened = null;
    await file.handle.close().catch(() => {});
  }

  return {
    /**
     * Ask where to save a file of `size` bytes and prepare for writing it. Returns
     * `{ status: 'cancelled' }`, `{ status: 'not-enough-space', neededBytes, freeBytes }`
     * or `{ status: 'ready', token, fileName }`.
     */
    async startSave(suggestedName, size, startDir) {
      if (!isWithin(size, 1, MAX_FILE_BYTES)) throw new Error('Invalid file size');
      const askedBy = page;
      if (saving) await dropSave(saving);
      const { filePath } = await showSaveDialog({
        defaultPath: path.join(startDir, projectFileName(suggestedName)),
        filters: FILTERS,
      });
      if (!filePath || askedBy !== page) return { status: 'cancelled' };

      const target = resolveLink(filePath);
      const dir = path.dirname(target);
      // A run that died here has left a file as big as the competition.
      await sweepStaleTempFiles(dir);
      const freeBytes = await freeBytesOf(dir);
      // Asked first, or a big file would be written for a minute only to fail.
      if (freeBytes !== null && freeBytes < size) return { status: 'not-enough-space', neededBytes: size, freeBytes };

      const temp = tempPathFor(target);
      const handle = await fs.promises.open(temp, 'wx');
      const save = { token: crypto.randomUUID(), handle, temp, target, size, written: 0 };
      if (askedBy !== page) {
        await dropSave(save);
        return { status: 'cancelled' };
      }
      saving = save;
      return { status: 'ready', token: saving.token, fileName: path.basename(target) };
    },

    /**
     * Append one part. Returns `{ status: 'written' }`, or `not-enough-space` after
     * removing what was written; any other failure rejects, and removes it too.
     */
    async writePart(token, bytes) {
      const save = running(saving, token);
      try {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > MAX_PART_BYTES) throw new Error('Invalid part');
        if (save.written + bytes.length > save.size) throw new Error('More content than announced');
        // One write may take less than it was given.
        for (let at = 0; at < bytes.length; ) at += (await save.handle.write(bytes, at)).bytesWritten;
        save.written += bytes.length;
        return { status: 'written' };
      } catch (err) {
        await dropSave(save);
        if (err.code !== 'ENOSPC') throw err;
        return { status: 'not-enough-space', neededBytes: save.size, freeBytes: await freeBytesOf(path.dirname(save.target)) };
      }
    },

    /** All parts are written: put the file in its place. Returns its path. */
    async finishSave(token) {
      const save = running(saving, token);
      try {
        if (save.written !== save.size) throw new Error('Less content than announced');
        // On the disk before it gets its name; see atomicWrite.js.
        await save.handle.sync();
        await save.handle.close();
        renameWithRetrySync(save.temp, save.target);
        saving = null;
        return save.target;
      } catch (err) {
        await dropSave(save);
        throw err;
      }
    },

    /** The user gave up. Silent when there is nothing to give up any more. */
    async abortSave(token) {
      if (saving && saving.token === token) await dropSave(saving);
    },

    /** Ask which file to open. Returns `{ canceled: true }` or `{ canceled: false, token, name, size }`. */
    async startOpen(startDir) {
      const askedBy = page;
      const result = await showOpenDialog({ defaultPath: startDir, filters: FILTERS, properties: ['openFile'] });
      const filePath = result.canceled ? undefined : result.filePaths?.[0];
      if (!filePath) return { canceled: true };
      if (opened) await dropOpened(opened);
      const handle = await fs.promises.open(filePath, 'r');
      const { size } = await handle.stat();
      if (askedBy !== page) {
        await handle.close();
        return { canceled: true };
      }
      opened = { token: crypto.randomUUID(), handle, size };
      return { canceled: false, token: opened.token, name: path.basename(filePath), size };
    },

    /** Bytes `from` … `from + length`. Shorter only when the file has been cut meanwhile. */
    async readPart(token, from, length) {
      const file = running(opened, token);
      if (!isWithin(length, 1, MAX_PART_BYTES) || !isWithin(from, 0, file.size - length)) throw new Error('Invalid part');
      const bytes = new Uint8Array(length);
      let at = 0;
      while (at < length) {
        const { bytesRead } = await file.handle.read(bytes, at, length - at, from + at);
        if (bytesRead === 0) break;
        at += bytesRead;
      }
      return bytes.subarray(0, at);
    },

    /** The page has read what it needed. */
    async closeOpened(token) {
      if (opened && opened.token === token) await dropOpened(opened);
    },

    /** The page is gone, and with it everybody who could go on. */
    async closeAll() {
      page += 1;
      if (saving) await dropSave(saving);
      if (opened) await dropOpened(opened);
    },
  };
}

module.exports = { createProjectFiles, freeBytesOf, projectFileName };
