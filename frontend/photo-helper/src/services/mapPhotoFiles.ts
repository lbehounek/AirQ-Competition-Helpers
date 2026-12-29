import { DAMAGED_MAP_SESSION_PREFIX, PM_PHOTO_ID_PREFIX, isMapSession, mapHolds } from '@airq/shared-handoff';
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage';

/**
 * Of these photos, the ones whose file must stay because the map still needs it, or
 * because that cannot be told.
 *
 * WHY: photos from the map share one file with it. The editor never deleted such a
 * file, and the map always did, also under a photo on the editor's sheet (STO-12,
 * LPH-06, 2026-12-29). Now the last of the two deletes it. A missing or unreadable
 * session of the map proves nothing, and a file kept in vain only takes up space. Nor
 * does a map that was started over: its old photos are in the copy of the damaged one.
 */
export async function photosKeptForMap(
  storage: Pick<SafeReadStorage, 'getDirectoryHandle' | 'readJSONResult' | 'listDirectory'>,
  competitionDir: DirectoryHandle,
  photoIds: readonly string[],
): Promise<ReadonlySet<string>> {
  const fromMap = photoIds.filter(id => id.startsWith(PM_PHOTO_ID_PREFIX));
  if (fromMap.length === 0) return new Set();
  try {
    const corridors = await storage.getDirectoryHandle(competitionDir, 'corridors', { create: false });
    const files = await storage.listDirectory(corridors);
    if (files.some(file => file.name.startsWith(DAMAGED_MAP_SESSION_PREFIX))) return new Set(fromMap);
    const read = await storage.readJSONResult<unknown>(corridors, 'session.json');
    if (read.status === 'ok' && isMapSession(read.data)) {
      return new Set(fromMap.filter(id => mapHolds(read.data, id)));
    }
  } catch {
    // No folder of the map, or it cannot be opened: the same as an unreadable session.
  }
  return new Set(fromMap);
}
