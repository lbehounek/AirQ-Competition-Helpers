/**
 * Upper limits of a project file. The file can come from anybody, so reading stops
 * at these, counted on the bytes really read and never on what a header promises.
 * Saving keeps to them as well: whatever we save must open again.
 */

const MB = 1024 * 1024;

/** Entries in the archive, helper files of macOS included. A big rally has about 400. */
export const MAX_ENTRIES = 10_000;

/** `editor.json`, `map.json` or the original route, each. Real ones have a few MB. */
export const MAX_TEXT_BYTES = 64 * MB;

/** `manifest.json`; with `MAX_ENTRIES` photos it has about 1 MB. */
export const MAX_MANIFEST_BYTES = 4 * MB;

/** One photo. The editor takes 20 MB at most, the map does not check. */
export const MAX_PHOTO_BYTES = 200 * MB;

/** The archive, and everything read out of it. Above this a ZIP needs another format. */
export const MAX_TOTAL_BYTES = 0xffff_fffe;

/** Free space asked for on top of the content: the browser writes through a second copy. */
export const SPACE_RESERVE_BYTES = 20 * MB;
