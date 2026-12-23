// Reading and writing JSON files so that a damaged file is never mistaken for a
// missing one, and never overwritten before a copy of it is kept.
//
// Used by the competitions index, the settings file and the renderer's storage
// channel, so all three share one definition of "missing" and "unreadable".

const fs = require('node:fs');
const path = require('node:path');
const { atomicWriteFileSync } = require('./atomicWrite');

/** Message of any thrown value. */
function errorMessage(err) {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Read and parse a JSON file. Never throws; the outcome is the return value, in
 * the shape of `ReadJSONResult` in `@airq/shared-storage` (the OPFS backend
 * returns the same, pinned by shared-storage/__tests__/storageContract.test.ts):
 *   { status: 'ok', data }
 *   { status: 'missing' }                                       confirmed absent
 *   { status: 'unreadable', reason: 'parse', message, text }    not valid JSON
 *   { status: 'unreadable', reason: 'io', message }             could not be read
 * Only 'missing' allows the caller to create the file from scratch.
 */
function readJsonFileResult(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { status: 'missing' };
    return { status: 'unreadable', reason: 'io', message: errorMessage(err) };
  }
  try {
    return { status: 'ok', data: JSON.parse(text) };
  } catch (err) {
    return { status: 'unreadable', reason: 'parse', message: errorMessage(err), text };
  }
}

/** Write `data` as indented JSON, atomically. Throws when it cannot be stored. */
function writeJsonFile(filePath, data) {
  atomicWriteFileSync(filePath, JSON.stringify(data, null, 2));
}

/** `…/config.json` + `bak` → `…/config.bak.json`. */
function siblingPath(filePath, tag) {
  const { dir, name, ext } = path.parse(filePath);
  return path.join(dir, `${name}.${tag}${ext}`);
}

/** Path of the last-known-good copy kept next to `filePath`. */
function backupPath(filePath) {
  return siblingPath(filePath, 'bak');
}

/**
 * Write `data`, then the same content as the last-known-good copy.
 *
 * Throws only when the file itself could not be written. By the time the copy is
 * written the save has succeeded, so a failure there is logged, not reported.
 */
function writeJsonWithBackup(filePath, data, log = console) {
  writeJsonFile(filePath, data);
  try {
    writeJsonFile(backupPath(filePath), data);
  } catch (err) {
    log.warn(`Could not update ${backupPath(filePath)}:`, err);
  }
}

/** Create the last-known-good copy if there is none (files from older versions). */
function ensureBackup(filePath, data, log = console) {
  if (readJsonFileResult(backupPath(filePath)).status === 'ok') return;
  try {
    writeJsonFile(backupPath(filePath), data);
  } catch (err) {
    log.warn(`Could not create ${backupPath(filePath)}:`, err);
  }
}

/**
 * Copy a damaged file, byte for byte, to a timestamped name next to it.
 *
 * Returns the name of the copy. Throws when it cannot be made, and the caller
 * must then leave the original alone.
 */
function keepDamagedCopy(filePath, now) {
  const copyPath = siblingPath(filePath, `damaged-${now.replace(/[:.]/g, '-')}`);
  atomicWriteFileSync(copyPath, fs.readFileSync(filePath));
  return path.basename(copyPath);
}

module.exports = {
  errorMessage,
  readJsonFileResult,
  writeJsonFile,
  backupPath,
  writeJsonWithBackup,
  ensureBackup,
  keepDamagedCopy,
};
