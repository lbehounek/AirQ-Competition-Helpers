// Atomic file writes for everything the main process puts on disk (STO-02).
//
// `fs.writeFileSync` truncates the target first and fills it afterwards, so a
// power cut or a full disk in between leaves a half-written file, and every
// reader then took "does not parse" for "nothing there". Here the new content
// goes to a temporary file NEXT TO the target (a rename is atomic only within
// one volume), is flushed, and only then replaces the target. Whatever happens,
// the target holds either the complete old content or the complete new one.
//
// Synchronous on purpose: the read-modify-write of the competitions index must
// stay one uninterrupted segment (see lib/sampleCompetition.js).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const TEMP_SUFFIX = '.airq-tmp';
// `<target name>.<pid>-<12 hex>.airq-tmp`. Strict, so the sweep below can never
// match a file it did not create.
const TEMP_NAME_RE = /\.\d+-[0-9a-f]{12}\.airq-tmp$/;

// A write takes seconds at most, so an older temporary file belongs to a run
// that died. The margin protects a second running copy of the app.
const STALE_TEMP_MS = 10 * 60 * 1000;

// Windows refuses to replace a file that an antivirus or the search indexer has
// open at that moment. They let go within milliseconds, so wait and try again;
// about 0.6 s in total, then the failure is real and is reported.
const RENAME_RETRY_DELAYS_MS = [10, 20, 40, 80, 160, 320];
const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** Block the current thread for `ms` milliseconds without spinning the CPU. */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Rename `from` to `to`, replacing it, and retry while the target is briefly
 * locked. Returns nothing; throws the last error once the retries are used up.
 */
function renameWithRetrySync(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      const delay = RENAME_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !RETRYABLE_RENAME_CODES.has(err.code)) throw err;
      sleepSync(delay);
    }
  }
}

/**
 * The file a write to `filePath` really lands in. Renaming over a symbolic link
 * would replace the link itself, so follow it first. Returns `filePath` when it
 * does not exist yet.
 */
function resolveLink(filePath) {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return filePath;
  }
}

/** A name for a temporary file next to `target`, which `sweepStaleTempFiles` recognises. */
const tempPathFor = (target) => `${target}.${process.pid}-${crypto.randomBytes(6).toString('hex')}${TEMP_SUFFIX}`;

/**
 * Write `data` (string or bytes) to `filePath` atomically.
 *
 * Returns nothing. On any failure it throws, removes its temporary file and
 * leaves the previous content of the target untouched.
 */
function atomicWriteFileSync(filePath, data) {
  const target = resolveLink(filePath);
  const temp = tempPathFor(target);
  try {
    // 'wx' = create, fail if it exists; never write through someone else's file.
    const fd = fs.openSync(temp, 'wx');
    try {
      fs.writeFileSync(fd, data);
      // Without the flush the rename can reach the disk before the content does,
      // and a power cut then leaves a complete-looking file full of zeros.
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    renameWithRetrySync(temp, target);
  } catch (err) {
    // Best effort: a leftover is removed by the next start-up sweep.
    try { fs.unlinkSync(temp); } catch { /* never created, or already gone */ }
    throw err;
  }
}

/**
 * Remove temporary files left behind by a run that died in the middle of a write.
 *
 * Asynchronous because it walks the whole photo storage and runs at start-up.
 * Resolves to the number of files removed and never rejects: leftovers only take
 * up space, so a failed clean-up must not get in the way of starting the app.
 *
 * @param {string} dir directory to clean
 * @param {{recursive?: boolean, now?: number}} [options]
 * @returns {Promise<number>}
 */
async function sweepStaleTempFiles(dir, options = {}) {
  const { recursive = false, now = Date.now() } = options;
  let entries;
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return 0; // Not created yet, or unreadable: nothing we could clean.
  }
  let removed = 0;
  for (const entry of entries) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (recursive) removed += await sweepStaleTempFiles(entryPath, options);
      continue;
    }
    if (!entry.isFile() || !TEMP_NAME_RE.test(entry.name)) continue;
    try {
      const { mtimeMs } = await fs.promises.stat(entryPath);
      if (now - mtimeMs < STALE_TEMP_MS) continue;
      await fs.promises.unlink(entryPath);
      removed += 1;
    } catch { /* gone in the meantime, or locked: the next start tries again */ }
  }
  return removed;
}

module.exports = { atomicWriteFileSync, renameWithRetrySync, resolveLink, sweepStaleTempFiles, tempPathFor };
