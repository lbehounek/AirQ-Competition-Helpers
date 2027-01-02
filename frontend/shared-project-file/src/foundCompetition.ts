/**
 * A competition of a map that belongs to none: one opened by the bare address of the map,
 * without a competition in it. Its session is kept apart from the competitions, so there are no
 * variants, no photos and no file for it, and nobody finds it from the start page (2027-01-02).
 *
 * It is made exactly as from a project file, by the same code: with the locks, the check of the
 * space, the clean-up after a failure and the list written last. The old session stays as it is.
 */
import type { Discipline } from '@airq/shared-discipline';
import type { SafeReadStorage } from '@airq/shared-storage';
import { PROJECT_FORMAT } from './documents';
import { mapDocumentFromSession } from './mapDocument';
import { openProject, type OpenProjectOptions, type OpenProjectResult } from './openProject';
import { newNotes } from './shapes';
import { NO_VARIANTS, NOTHING_LOST } from './variants';

export interface MapWithoutCompetition {
  /** The session of the map as it would be stored. */
  session: unknown;
  /** The KML its course came from; `expected` without a text means that it got lost. */
  originalKml: { text: string | null; expected: boolean };
  discipline: Discipline;
}

/**
 * Write the map into a new competition and make it the open one. Never rejects because of the
 * storage, see `openProject`; a session that makes no sense is a `ShapeError`.
 */
export async function foundCompetition(
  storage: SafeReadStorage,
  { session, originalKml: { text, expected }, discipline }: MapWithoutCompetition,
  options: Pick<OpenProjectOptions, 'fallbackName' | 'now' | 'locks' | 'list' | 'freeSpace'>,
): Promise<OpenProjectResult> {
  const notes = newNotes(true);
  // As on the disk: without the fields that are there and undefined.
  const stored: unknown = JSON.parse(JSON.stringify(session));
  const map = mapDocumentFromSession(stored, { picks: undefined, originalRoute: text !== null ? 'kept' : expected ? 'lost' : 'none' }, notes);
  const savedAt = (options.now ?? new Date()).toISOString(), savedBy = { platform: 'web' };
  return openProject(storage, {
    name: '', discipline, savedAt, savedBy, photoCount: 0, photoProblems: [], lostVariants: NOTHING_LOST,
    totalBytes: JSON.stringify(stored).length + (text?.length ?? 0),
    leftBehind: [...notes.leftBehind].sort(),
    content: {
      // No photo is read from it.
      file: new Blob([]),
      manifest: { format: PROJECT_FORMAT, formatVersion: 1, savedAt, savedBy, name: '', discipline, files: [], missingPhotos: [] },
      editor: null, map, route: text, variants: NO_VARIANTS, photos: [],
    },
  }, options);
}
