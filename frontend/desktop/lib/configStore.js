// The desktop settings file (`config.json`: map keys, language, open competition).
//
// SEC-N05: a file that did not parse used to read as `{}`, and the next change of
// any setting (merely creating a competition is one) saved that empty object over
// it, which erased the user's map keys. Nothing else records the keys, so unlike
// the competitions index they cannot be rebuilt; they are restored from the
// last-known-good copy written with every save.

const {
  errorMessage,
  readJsonFileResult,
  backupPath,
  writeJsonFile,
  writeJsonWithBackup,
  ensureBackup,
  keepDamagedCopy,
} = require('./jsonFile');

const isSettings = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Create the settings store over one file.
 *
 * @param {object} deps
 * @param {() => string} deps.getPath path of config.json (known once app is ready)
 * @param {(recovery: {restored: boolean, damagedCopy: string}) => void} deps.onRecovery
 *   called after a damaged file was set aside, so the user can be told.
 *   `restored` is false when there was no good copy and the settings are gone.
 * @param {() => string} [deps.now] ISO timestamp source
 * @param {object} [deps.log]
 */
function createConfigStore({ getPath, onRecovery, now = () => new Date().toISOString(), log = console }) {
  /**
   * Current settings. Repairs a damaged file first. Throws, having overwritten
   * nothing, when the file cannot be read or the damaged one cannot be kept.
   */
  function load() {
    const filePath = getPath();
    const read = readJsonFileResult(filePath);
    if (read.status === 'missing') return {};
    if (read.status === 'unreadable' && read.reason === 'io') throw new Error(read.message);
    if (read.status === 'ok' && isSettings(read.data)) {
      ensureBackup(filePath, read.data, log);
      return read.data;
    }

    const backup = readJsonFileResult(backupPath(filePath));
    const restored = backup.status === 'ok' && isSettings(backup.data);
    const settings = restored ? backup.data : {};
    const damagedCopy = keepDamagedCopy(filePath, now());
    writeJsonFile(filePath, settings);
    onRecovery({ restored, damagedCopy });
    return settings;
  }

  return {
    /** Value of one setting; undefined when unset or when the file is unreadable. */
    get(key) {
      try {
        return load()[key];
      } catch (err) {
        log.error('Failed to load config:', err);
        return undefined;
      }
    },

    /**
     * Change one setting. Returns whether it is safely on disk; callers that act
     * for the user must show a `false`.
     */
    set(key, value) {
      try {
        writeJsonWithBackup(getPath(), { ...load(), [key]: value }, log);
        return true;
      } catch (err) {
        log.error(`Failed to save config: ${errorMessage(err)}`);
        return false;
      }
    },
  };
}

module.exports = { createConfigStore };
