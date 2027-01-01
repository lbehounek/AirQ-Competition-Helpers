/**
 * Second half of opening: write a checked file into a NEW competition.
 *
 * Nothing that exists is changed. The list is written last, so a competition is either
 * complete or not there at all.
 */
import { countPhotosOnSheets, createMetadata, type CompetitionMetadata } from '@airq/competitions';
import { MAP_PICKS_FILENAME } from '@airq/shared-handoff';
import { isLockBusy, type DirectoryHandle, type SafeReadStorage } from '@airq/shared-storage';
import { CancelledError, stopIfCancelled, type ProjectProgress } from './cancel';
import type { CheckedProject } from './checkProject';
import { editorSessionFromDocument, emptyEditorDocument } from './editorDocument';
import { forgetOpening, listedEntry, noteOpening, removeOpening } from './interrupted';
import { SPACE_RESERVE_BYTES } from './limits';
import { mapSessionFromDocument, ORIGINAL_KML_FILE } from './mapDocument';
import { mapPicksFromDocument } from './mapPicks';
import { uniqueName } from './names';
import { photoFile, type PhotoProblem } from './photos';
import {
  COMPETITIONS_DIR,
  CORRIDORS_DIR,
  PHOTOS_DIR,
  SESSION_FILE,
  defaultLocks,
  messageOf,
  storedList,
  type ProjectList,
  type ProjectLocks,
} from './places';
import { storedVariants, VARIANTS_FILE } from './variants';
import { canReadEntry, zipEntryBlob } from './zipReader';

export interface OpenProjectOptions {
  /** Name for a file without one, in the language of the user. */
  fallbackName: string;
  /** The user has seen `photoProblems` and wants to go on without those photos. */
  acceptMissingPhotos?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: ProjectProgress) => void;
  /**
   * The competition goes into the list now, and `signal` is not looked at any more. Called
   * in one go with the last look at it, so a cancel comes either in time or after this:
   * the caller can switch its button off and never promises a cancel that does not happen.
   */
  onLastStep?: () => void;
  now?: Date;
  locks?: ProjectLocks;
  list?: ProjectList;
  /** Free bytes, where the storage cannot tell: on Windows the main process can. */
  freeSpace?: () => Promise<number | null>;
}

export type OpenProjectResult =
  | { status: 'opened'; competition: CompetitionMetadata; photoProblems: PhotoProblem[] }
  /** Nothing was written: ask the user, then call again with `acceptMissingPhotos`. */
  | { status: 'photos-missing'; photoProblems: PhotoProblem[] }
  /** `freeBytes` is null when the platform does not say. */
  | { status: 'not-enough-space'; neededBytes: number; freeBytes: number | null; cleanedUp: boolean }
  | { status: 'cancelled'; cleanedUp: boolean }
  /**
   * The list of competitions cannot be read, so nothing was written. `busy`, here and below:
   * only because another tab holds it.
   */
  | { status: 'list-unavailable'; message: string; busy?: true }
  /** The FILE could be read when it was checked and cannot be now. Trying again is no use. */
  | { status: 'unreadable'; message: string; cleanedUp: boolean }
  /**
   * `cleanedUp: false`: something stayed, and `cleanUpInterruptedOpenings` will try
   * again. Nothing that existed before was changed either way.
   */
  | { status: 'write-failed'; message: string; cleanedUp: boolean; busy?: true };

/** Says that another tab is in the way, and nothing for any other failure. */
const busyIfLocked = (error: unknown): { busy?: true } => (isLockBusy(error) ? { busy: true } : {});

/** Full disk. Through the bridge of Electron only the text of the error arrives. */
const isOutOfSpace = (error: unknown): boolean =>
  (error as { name?: string } | null)?.name === 'QuotaExceededError' || /ENOSPC|QuotaExceeded/.test(messageOf(error));

/**
 * The file has been overwritten, moved or deleted since it was checked. An error of our
 * own, because the storage reports it in the same words as a failure to write: a browser
 * reads a photo only while it is storing it (review of 2026-12-29).
 */
class SourceLostError extends Error {
  override name = 'SourceLostError';
}

/** Bytes the browser still gives us; null when unknown, as always for the storage on Windows. */
async function freeSpace(storage: SafeReadStorage): Promise<number | null> {
  try {
    const { usage, quota } = await storage.getStorageEstimate();
    return usage === null || quota === null ? null : Math.max(0, quota - usage);
  } catch {
    return null; // only a forecast: the write itself reports a full disk
  }
}

/** Write the session of the editor. It holds the name as well, for a list that gets lost. */
async function writeEditorSession(
  storage: SafeReadStorage,
  dir: DirectoryHandle,
  { content }: CheckedProject,
  { name, now }: { name: string; now: string },
): Promise<void> {
  const sessionId = `session-${Date.parse(now)}-${Math.random().toString(36).slice(2, 8)}`;
  await storage.writeJSON(dir, SESSION_FILE, editorSessionFromDocument(content.editor ?? emptyEditorDocument(), { sessionId, name, now }));
}

/** Write every file of the competition; the editor's session, which makes it one, last. */
async function writeFiles(
  storage: SafeReadStorage,
  dir: DirectoryHandle,
  project: CheckedProject,
  { competitionId, name, now }: { competitionId: string; name: string; now: string },
  { signal, onProgress }: Pick<OpenProjectOptions, 'signal' | 'onProgress'>,
): Promise<void> {
  const { content } = project;
  const photosDir = await storage.getDirectoryHandle(dir, PHOTOS_DIR, { create: true });
  const total = content.photos.length;
  let done = 0;
  onProgress?.({ phase: 'writing', done, total });
  for (const { photoId, type, entry } of content.photos) {
    stopIfCancelled(signal);
    try {
      const blob = await zipEntryBlob(content.file, entry, signal);
      await storage.savePhotoFile(photosDir, photoId, photoFile(photoId, blob, type));
    } catch (error) {
      if (error instanceof CancelledError || (await canReadEntry(content.file, entry))) throw error;
      throw new SourceLostError(messageOf(error), { cause: error });
    }
    onProgress?.({ phase: 'writing', done: ++done, total });
  }
  stopIfCancelled(signal);

  const hasVariants = content.variants.variants.length > 0;
  const mapDir = content.map || hasVariants ? await storage.getDirectoryHandle(dir, CORRIDORS_DIR, { create: true }) : null;
  if (mapDir && hasVariants) await storage.writeJSON(mapDir, VARIANTS_FILE, storedVariants(content.variants));
  if (mapDir && content.map) {
    if (content.route !== null) await storage.writeJSON(mapDir, ORIGINAL_KML_FILE, { text: content.route });
    await storage.writeJSON(mapDir, SESSION_FILE, mapSessionFromDocument(content.map, { competitionId, now }));
    if (content.map.handedOver) await storage.writeJSON(dir, MAP_PICKS_FILENAME, mapPicksFromDocument(content.map, now));
  }
  await writeEditorSession(storage, dir, project, { name, now });
  stopIfCancelled(signal);
}

/** The entry in the list. */
function listEntry({ content }: CheckedProject, name: string, now: string): CompetitionMetadata {
  const { discipline, createdAt } = content.manifest;
  // `createMetadata` makes rally of an unknown discipline. Here unknown stays unknown:
  // the user has never chosen it, and it decides what the printed sheets look like.
  const { discipline: _default, ...entry } = createMetadata({ name, now });
  return {
    ...entry,
    ...(discipline ? { discipline } : {}),
    ...(createdAt && !Number.isNaN(Date.parse(createdAt)) ? { createdAt } : {}),
    photoCount: countPhotosOnSheets(content.editor?.sets),
  };
}

/**
 * After `list.add` has failed: is the finished competition in the list all the same? It
 * may have been written although the answer got lost, and then deleting its files would
 * destroy it. Name and discipline are compared because the entry can also be one another
 * page made from the folder: before the name was there, and always without the
 * discipline, which decides about the sheets. `null` when the list cannot be read.
 */
async function wasAdded(storage: SafeReadStorage, root: DirectoryHandle, { id, name, discipline }: CompetitionMetadata): Promise<boolean | null> {
  const listed = await listedEntry(storage, root, id).catch(() => null);
  return listed === null ? null : listed !== undefined && listed.name === name && listed.discipline === discipline;
}

/**
 * Write the checked file into a new competition and make it the open one. Never
 * rejects; every outcome is a result, and all but `opened` leave the list as it was.
 */
export async function openProject(storage: SafeReadStorage, project: CheckedProject, options: OpenProjectOptions): Promise<OpenProjectResult> {
  const { fallbackName, acceptMissingPhotos = false, signal, now = new Date(), locks = defaultLocks } = options;
  const { photoProblems } = project;
  if (photoProblems.length > 0 && !acceptMissingPhotos) return { status: 'photos-missing', photoProblems };
  if (signal?.aborted) return { status: 'cancelled', cleanedUp: true };

  const list = options.list ?? storedList(storage, locks);
  let root: DirectoryHandle;
  let taken: string[];
  try {
    ({ root } = await storage.init());
    // Before anything is written: files nobody could list would only take up space.
    taken = (await list.load()).map((c) => c.name);
  } catch (error) {
    return { status: 'list-unavailable', message: messageOf(error), ...busyIfLocked(error) };
  }

  const neededBytes = project.totalBytes + SPACE_RESERVE_BYTES;
  const freeBytes = await (options.freeSpace?.() ?? freeSpace(storage)).catch(() => null);
  if (freeBytes !== null && freeBytes < neededBytes) {
    return { status: 'not-enough-space', neededBytes, freeBytes, cleanedUp: true };
  }

  const savedNow = now.toISOString();
  const name = uniqueName(project.name, taken, fallbackName);
  let competition = listEntry(project, name, savedNow);
  const { id } = competition;
  let cleanedUp = true; // as long as nothing has been written
  try {
    await locks.withCompetition(id, async () => {
      // Inside the lock: a clean-up of another page would otherwise find a note about a
      // competition nobody holds, and take it for one left by a crash.
      await noteOpening(storage, root, id, locks);
      let complete = false;
      try {
        const all = await storage.getDirectoryHandle(root, COMPETITIONS_DIR, { create: true });
        const dir = await storage.getDirectoryHandle(all, id, { create: true });
        await writeFiles(storage, dir, project, { competitionId: id, name, now: savedNow }, options);
        complete = true;
        await list.add(competition, async (takenNow) => {
          // Another tab may have opened the same file while the photos were being written,
          // and both would have the same name (2026-12-30). The session first: with the
          // list written last, a crash in between leaves what it always has.
          const freeName = uniqueName(project.name, takenNow, fallbackName);
          if (freeName !== competition.name) {
            await writeEditorSession(storage, dir, project, { name: freeName, now: savedNow });
            competition = { ...competition, name: freeName };
          }
          stopIfCancelled(signal);
          options.onLastStep?.();
          return competition;
        });
      } catch (error) {
        // Being in the list proves something only once all is written: before that it was
        // another page that took the half-written folder in (review of 2026-12-29). And a
        // cancel comes before the list is written.
        const added = complete && !(error instanceof CancelledError) ? await wasAdded(storage, root, competition) : false;
        if (added) {
          console.warn('The competition is in the list, but adding it reported:', error);
          return;
        }
        // Not knowing is no reason to delete a whole competition; the next start decides.
        cleanedUp = added === false && (await removeOpening(storage, root, list, id));
        throw error;
      }
    });
    await forgetOpening(storage, root, id, locks);
    return { status: 'opened', competition, photoProblems };
  } catch (error) {
    // The note stays while files do: the next start tries again.
    if (cleanedUp) await forgetOpening(storage, root, id, locks);
    if (error instanceof CancelledError) return { status: 'cancelled', cleanedUp };
    if (error instanceof SourceLostError) return { status: 'unreadable', message: messageOf(error), cleanedUp };
    if (isOutOfSpace(error)) return { status: 'not-enough-space', neededBytes, freeBytes, cleanedUp };
    return { status: 'write-failed', message: messageOf(error), cleanedUp, ...busyIfLocked(error) };
  }
}
