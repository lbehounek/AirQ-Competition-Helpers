// Where the Windows app keeps the long-term token of Google, when the user asked it
// to stay signed in: one file of its own, encrypted by the operating system through
// Electron's `safeStorage` (electronjs.org/docs/latest/api/safe-storage, read 2027-01-01).
//
//  - Not in `config.json`: that file keeps copies of itself, and a token must be
//    gone from the disk the moment the user signs out.
//  - The asynchronous calls are used; Electron is retiring the older ones.
//  - It protects the token from other users of the computer. It does not protect it
//    from other programs running as the same user; hence "only on your own computer"
//    next to the tick box, which is off by default.
//  - Only the main process ever calls this. No page can read the file or the token.

const fs = require('fs');
const { atomicWriteFileSync } = require('./atomicWrite');

/** A token is short. Anything bigger in that file was not written by the app. */
const MAX_FILE_BYTES = 16 * 1024;

/**
 * @param {object} deps
 * @param {() => string} deps.getPath where the file is (known once the app is ready)
 * @param {object} deps.safeStorage Electron's
 */
function createDriveVault({ getPath, safeStorage }) {
  /**
   * Whether a token can really be kept encrypted here. On Linux without a keyring
   * Electron would store it as good as plain; that does not count.
   */
  async function available() {
    try {
      if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text') return false;
      return (await safeStorage.isAsyncEncryptionAvailable()) === true;
    } catch {
      return false;
    }
  }

  /** Remove the file. True when it is gone afterwards (also when it never was). */
  function clear() {
    try {
      fs.rmSync(getPath(), { force: true });
      return true;
    } catch {
      return false;
    }
  }

  /** Keep `token`. False, with nothing on the disk, when it cannot be kept encrypted. */
  async function save(token) {
    try {
      if (!(await available())) return clear() && false;
      atomicWriteFileSync(getPath(), await safeStorage.encryptStringAsync(token));
      return true;
    } catch {
      clear();
      return false;
    }
  }

  /**
   * The kept token, or null. A file that cannot be decrypted (another user, a
   * reinstalled system, a damaged disk) is removed: it will never be of use, and the
   * user simply signs in again.
   */
  async function load() {
    let bytes;
    try {
      const file = getPath();
      if (fs.statSync(file).size > MAX_FILE_BYTES) throw new Error('too big');
      bytes = fs.readFileSync(file);
    } catch (error) {
      if (error?.code !== 'ENOENT') clear();
      return null;
    }
    try {
      if (!(await available())) return null;
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(bytes);
      if (typeof result !== 'string' || result.length < 8 || result.length > 4096) throw new Error('not a token');
      // The system has a newer key: write the file again under it.
      if (shouldReEncrypt) await save(result);
      return result;
    } catch {
      clear();
      return null;
    }
  }

  return { available, save, load, clear };
}

module.exports = { createDriveVault };
