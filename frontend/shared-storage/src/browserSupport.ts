// Whether this browser can store competitions at all.

/** The two parts of the browser that every write in `opfsStorage.ts` stands on. */
export type StorageApi = 'getDirectory' | 'createWritable';

/**
 * The part this browser does not have, or null when it has both.
 *
 * WHY both: Safari has had `getDirectory` since 15.2 and `createWritable`, our only way of
 * writing a file, only since 26 (MDN browser-compat-data, 2026-12-31). An iPhone in between
 * opened the storage, could not write the first list and said "could not be loaded, try
 * again", which never helped.
 *
 * Looks only whether the parts exist. That the browser refuses to open the storage, in a
 * private window for example, shows when it is opened.
 */
export function missingStorageApi(): StorageApi | null {
  if (typeof navigator === 'undefined' || typeof navigator.storage?.getDirectory !== 'function') return 'getDirectory';
  const canWrite = typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype;
  return canWrite ? null : 'createWritable';
}
