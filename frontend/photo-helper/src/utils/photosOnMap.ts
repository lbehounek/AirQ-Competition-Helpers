import { isMapSession, isPickFlag, whereEditorHolds } from '@airq/shared-handoff';
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage';

/** Property `key` of anything; `undefined` for what is not an object. */
const at = (value: unknown, key: string): unknown =>
  (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined);

/**
 * Photos on the map nobody has decided about yet: neither chosen for a sheet, those come
 * here by themselves, nor rejected, those are not to come. With a place or without one.
 * The session belongs to the map and may be from an older version, so it is read as
 * `unknown`.
 */
export function undecidedOnMap(mapSession: unknown): string[] {
  if (!isMapSession(mapSession)) return [];
  const listed = [at(mapSession, 'markers'), at(mapSession, 'noGpsPhotos')].filter(Array.isArray).flat() as unknown[];
  const ids = listed.flatMap(entry => {
    const [id, flag] = [at(entry, 'photoId'), at(entry, 'flag')];
    return typeof id === 'string' && flag !== 'reject' && !isPickFlag(flag) ? [id] : [];
  });
  return [...new Set(ids)];
}

/** Of these, the ones this editor has nowhere. */
export const notInEditor = (ids: readonly string[], session: unknown): string[] =>
  ids.filter(id => whereEditorHolds(session, id) === null);

/**
 * Read the map's stored session of this competition. A competition without a map, or a
 * file that cannot be read, gives an empty list: this only makes an offer.
 */
export async function readUndecidedOnMap(
  storage: Pick<SafeReadStorage, 'getDirectoryHandle' | 'readJSONResult'>, competitionDir: DirectoryHandle,
): Promise<string[]> {
  try {
    const corridors = await storage.getDirectoryHandle(competitionDir, 'corridors', { create: false });
    const read = await storage.readJSONResult<unknown>(corridors, 'session.json');
    return read.status === 'ok' ? undecidedOnMap(read.data) : [];
  } catch {
    return [];
  }
}
