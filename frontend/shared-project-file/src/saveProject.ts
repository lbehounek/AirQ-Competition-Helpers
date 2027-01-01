/** Saving: from a stored competition to one file. Changes nothing in the storage. */
import { findCompetition } from '@airq/competitions';
import { MAP_PICKS_FILENAME } from '@airq/shared-handoff';
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage';
import type { ByteSource } from './bytes';
import { CancelledError, stopIfCancelled, type ProjectProgress } from './cancel';
import { crc32, crcText, digestBytes } from './crc32';
import {
  EDITOR_PATH,
  MANIFEST_PATH,
  MAP_PATH,
  PROJECT_FORMAT,
  ROUTE_PATH,
  VARIANTS_PATH,
  photoPath,
  storedListEntry,
  storedMapPicks,
  type EditorDocument,
  type LayoutMode,
  type Manifest,
  type MapDocument,
} from './documents';
import { editorDocumentFromSession } from './editorDocument';
import { layoutOfThisComputer } from './layout';
import { MAX_MANIFEST_BYTES, MAX_PHOTO_BYTES, MAX_TEXT_BYTES } from './limits';
import { formatVersionFor, mapDocumentFromSession, ORIGINAL_KML_FILE, ORIGINAL_KML_FILES } from './mapDocument';
import { projectFileName } from './names';
import { photoType, wantedPhotos, type PhotoProblem } from './photos';
import {
  COMPETITIONS_DIR,
  CORRIDORS_DIR,
  PHOTOS_DIR,
  SESSION_FILE,
  defaultLocks,
  existingDir,
  isNotFound,
  messageOf,
  type ProjectLocks,
} from './places';
import { newNotes, ShapeError, type PhotoName, type ReadNotes } from './shapes';
import { NO_VARIANTS, NOTHING_LOST, readStoredVariants, storedVariants, VARIANTS_FILE, type CourseVariants, type LostVariants } from './variants';
import { createZip, ZipTooLargeError, type ZipInput } from './zipWriter';

export interface SaveProjectOptions {
  /** What saves it, written into the file: `web` or `windows`, and the version. */
  savedBy: { platform: string; appVersion?: string };
  /**
   * The layout the editor shows, used when the session does not have one. The editor
   * has to pass it. On the web other pages may leave it out, it is then read from the
   * settings of the browser; on Windows they cannot know it (`layoutUnknown`).
   */
  layoutMode?: LayoutMode;
  signal?: AbortSignal;
  onProgress?: (progress: ProjectProgress) => void;
  now?: Date;
  locks?: ProjectLocks;
  /**
   * How to get at a stored photo; `getPhotoBlob` of the storage by default. The Windows
   * app reads photos in parts, see `bytes.ts`. Rejects like `getPhotoBlob`.
   */
  readPhoto?: (photosDir: DirectoryHandle, photoId: string) => Promise<ByteSource>;
}

/** A part of the competition that is there and cannot be read. */
export type UnreadablePart = 'editor' | 'map' | 'route' | 'map-picks' | 'variants';

/** A part of the competition that lost single values. */
export type LossyPart = 'editor' | 'map' | 'list';

export type SaveProjectResult =
  | {
      status: 'saved';
      /**
       * The finished file. It REFERS to the stored photos instead of copying them, so
       * the competition must stay unchanged until it has been written out. A real `Blob`
       * unless `readPhoto` gives something else.
       */
      file: ByteSource;
      /** Suggested name, `<competition> <date>.zip`. */
      fileName: string;
      photoCount: number;
      /** Photos that are not in the file. Never empty silently: tell the user. */
      photoProblems: PhotoProblem[];
      /**
       * Photos in the file whose crop, letter or another value was nonsense and is not
       * saved, each once. Tell the user: they will look different after opening.
       */
      editsLost: PhotoName[];
      /** The same for values that belong to no photo: which parts. Tell the user. */
      valuesLost: LossyPart[];
      /**
       * The sheets may be printed in the other layout after opening, because this page
       * cannot find out which one is used. Tell the user.
       */
      layoutUnknown: boolean;
      /** The route is there, but the text of the KML it came from is not. */
      originalRouteLost: boolean;
      /** Variants of the course that are damaged and not in the file. Tell the user. */
      lostVariants: LostVariants;
      /** Fields nobody decided about, or with nonsense in them. For the log. */
      leftBehind: string[];
    }
  /** Nothing was saved, because a part could not be read. Trying again may help for `io`. */
  | { status: 'unreadable'; part: UnreadablePart; reason: 'damaged' | 'io'; message: string }
  /** No such competition, or one without any content. */
  | { status: 'nothing-to-save' }
  /** Over 4 GB. */
  | { status: 'too-large' }
  | { status: 'cancelled' }
  | { status: 'failed'; message: string };

/** Carries `unreadable` out of the nested reads. */
class UnreadableError extends Error {
  readonly part: UnreadablePart;
  readonly reason: 'damaged' | 'io';
  constructor(part: UnreadablePart, reason: 'damaged' | 'io', message: string) {
    super(message);
    this.part = part;
    this.reason = reason;
  }
}

/** One stored JSON file; undefined when there is none. Damaged is never "none". */
async function readPart(storage: SafeReadStorage, dir: DirectoryHandle, name: string, part: UnreadablePart): Promise<unknown> {
  const read = await storage.readJSONResult<unknown>(dir, name);
  if (read.status === 'missing') return undefined;
  if (read.status === 'ok') return read.data;
  throw new UnreadableError(part, read.reason === 'io' ? 'io' : 'damaged', read.message);
}

/** Convert a session; one that has not even the basic form is damaged. */
function convert<T>(part: UnreadablePart, run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof ShapeError) throw new UnreadableError(part, 'damaged', error.message);
    throw error;
  }
}

/** The text the route was imported from, and whether it should have been there. */
async function readRoute(storage: SafeReadStorage, dir: DirectoryHandle, session: unknown) {
  const { originalKmlFile, geojson } = session as { originalKmlFile?: unknown; geojson?: unknown };
  if (originalKmlFile === null || !geojson) return { state: 'none' as const, text: null };
  // An unknown name is treated like a session from before the second file existed.
  const name = ORIGINAL_KML_FILES.find((file) => file === originalKmlFile) ?? ORIGINAL_KML_FILE;
  const stored = await readPart(storage, dir, name, 'route').catch((error: unknown) => {
    // Damaged for good: a backup without it is better than no backup.
    if (error instanceof UnreadableError && error.reason === 'damaged') return undefined;
    throw error;
  });
  const text = (stored as { text?: unknown } | null | undefined)?.text;
  // Versions before the field `originalKmlFile` stored an empty text for a GPX. In a
  // named file an empty text is a lost one. The map tells them apart in the same way.
  if (text === '' && originalKmlFile === undefined) return { state: 'none' as const, text: null };
  return typeof text === 'string' && text !== '' ? { state: 'kept' as const, text } : { state: 'lost' as const, text: null };
}

/**
 * The variants of the course. Damaged ones must not stop a backup of the rest, but the user
 * has to hear about them; a file that only cannot be read now stops it, like every other.
 */
async function readVariantsPart(
  storage: SafeReadStorage,
  dir: DirectoryHandle,
  notes: ReadNotes,
): Promise<{ content: CourseVariants; lost: LostVariants }> {
  const stored = await readPart(storage, dir, VARIANTS_FILE, 'variants').catch((error: unknown) => {
    if (error instanceof UnreadableError && error.reason === 'damaged') return null; // not an object, so damaged below
    throw error;
  });
  if (stored === undefined) return { content: NO_VARIANTS, lost: NOTHING_LOST };
  const read = readStoredVariants(stored);
  if (read.status === 'ok') {
    for (const problem of read.problems) notes.leftBehind.add(problem);
    return { content: read.content, lost: read.lost };
  }
  notes.leftBehind.add(VARIANTS_FILE);
  return { content: NO_VARIANTS, lost: { all: true, names: [] } };
}

interface StoredCompetition {
  editor: EditorDocument | null;
  map: MapDocument | null;
  route: string | null;
  variants: CourseVariants;
  lostVariants: LostVariants;
  /** Name inside the editor's session, for a competition the list has lost. */
  nameInSession: string | undefined;
}

/** Read both sessions and what belongs to them. */
async function readCompetition(
  storage: SafeReadStorage,
  dir: DirectoryHandle,
  notes: Record<LossyPart, ReadNotes>,
): Promise<StoredCompetition> {
  const editorSession = await readPart(storage, dir, SESSION_FILE, 'editor');
  const editor = editorSession === undefined ? null : convert('editor', () => editorDocumentFromSession(editorSession, notes.editor));
  const name = (editorSession as { competition_name?: unknown } | undefined)?.competition_name;
  const nameInSession = typeof name === 'string' && name.trim() ? name : undefined;

  const mapDir = await existingDir(storage, dir, CORRIDORS_DIR);
  const mapSession = mapDir ? await readPart(storage, mapDir, SESSION_FILE, 'map') : undefined;
  const { content: variants, lost: lostVariants } = mapDir
    ? await readVariantsPart(storage, mapDir, notes.map)
    : { content: NO_VARIANTS, lost: NOTHING_LOST };
  const common = { editor, variants, lostVariants, nameInSession };
  if (!mapDir || mapSession === undefined) return { ...common, map: null, route: null };

  // The shape first: the route is looked up by a field of the session.
  convert('map', () => mapDocumentFromSession(mapSession, { picks: undefined, originalRoute: 'none' }, newNotes(true)));
  const route = await readRoute(storage, mapDir, mapSession);
  const picks = await readPart(storage, dir, MAP_PICKS_FILENAME, 'map-picks').then((stored) => {
    // Valid JSON of a wrong shape is damaged as well (2026-12-30). The notes are thrown
    // away: the reading below makes them again.
    if (stored !== undefined) convert('map-picks', () => storedMapPicks.read(stored, 'map-picks', newNotes(true)));
    return stored;
  }).catch((error: unknown) => {
    // The map writes this file again by itself, so a damaged one must not stop a backup.
    if (!(error instanceof UnreadableError) || error.reason === 'io') throw error;
    notes.map.leftBehind.add(MAP_PICKS_FILENAME);
    return { picks: [] };
  });
  const map = convert('map', () => mapDocumentFromSession(mapSession, { picks, originalRoute: route.state }, notes.map));
  return { ...common, map, route: route.text };
}

/** A text as an entry of the archive. */
async function textEntry(name: string, content: string, limit = MAX_TEXT_BYTES): Promise<ZipInput> {
  const data = new Blob([content]);
  // What we save has to open again, and opening stops at the same limit.
  if (data.size > limit) throw new ZipTooLargeError(`${name} is larger than allowed`);
  return { name, data, crc32: crc32(new Uint8Array(await data.arrayBuffer())) };
}

/** One photo as an entry, or why it cannot be in the file. */
async function photoEntry(
  readPhoto: NonNullable<SaveProjectOptions['readPhoto']>,
  dir: DirectoryHandle | null,
  { photoId, storedId }: { photoId: string; storedId: string },
  signal: AbortSignal | undefined,
): Promise<ZipInput | PhotoProblem['reason']> {
  if (!dir) return 'missing';
  let data: ByteSource;
  try {
    data = await readPhoto(dir, storedId);
  } catch (error) {
    if (error instanceof CancelledError) throw error;
    return isNotFound(error) ? 'missing' : 'unreadable';
  }
  try {
    if (data.size > MAX_PHOTO_BYTES) return 'too-large';
    const { crc32: crc, head } = await digestBytes(data, signal);
    const type = photoType(head);
    return type ? { name: photoPath(photoId, type), data, crc32: crc } : 'not-a-photo';
  } catch (error) {
    if (error instanceof CancelledError) throw error;
    return 'unreadable'; // it was there, whatever the error is called
  }
}

/** What was lost while reading, sorted for the user and for the log. */
function losses(notes: Record<LossyPart, ReadNotes>) {
  const parts = Object.entries(notes) as Array<[LossyPart, ReadNotes]>;
  const lost = parts.flatMap(([, note]) => note.lost);
  return {
    editsLost: [...new Map(lost.flatMap(({ photo }) => (photo ? [[photo.photoId, photo]] : []))).values()],
    valuesLost: parts.filter(([, note]) => note.lost.some(({ photo }) => !photo)).map(([part]) => part),
    leftBehind: [...new Set(parts.flatMap(([, note]) => [...note.leftBehind]))].sort(),
  };
}

/**
 * A short mark of what saving would put into the file now, without reading a single photo:
 * the documents, the name and discipline, and which photos belong to it. Two equal marks
 * mean two equal files, apart from the time of saving. Null when there is nothing to save
 * or a part cannot be read. Never rejects.
 *
 * WHY: a backup has to know whether the competition changed since it was sent. The date
 * in the list is written by some changes only, and reading the photos to compare them
 * would take as long as the backup itself. Photos never change once stored.
 */
export async function contentMark(storage: SafeReadStorage, id: string, locks: ProjectLocks = defaultLocks): Promise<string | null> {
  const notes = { editor: newNotes(true), map: newNotes(true), list: newNotes(true) };
  try {
    const { root } = await storage.init();
    const all = await existingDir(storage, root, COMPETITIONS_DIR);
    const dir = all && (await existingDir(storage, all, id));
    if (!dir) return null;
    const stored = await locks.withCompetition(id, () => readCompetition(storage, dir, notes));
    if (!stored.editor && !stored.map && stored.variants.variants.length === 0) return null;
    const listed = await findCompetition(storage, root, id);
    const content = JSON.stringify([
      listed?.name || stored.nameInSession || id,
      listed?.discipline ?? null,
      stored.editor,
      stored.map,
      stored.route,
      storedVariants(stored.variants),
      [...wantedPhotos(stored.editor, stored.map).keys()].sort(),
    ]);
    return crcText(crc32(new TextEncoder().encode(content)));
  } catch {
    return null;
  }
}

/**
 * Save the competition `id` into one file. Never rejects; every outcome is a result.
 *
 * The apps keep the last changes in memory for a moment, so whoever calls this from
 * the map or the editor has to let them save first.
 */
export async function saveProject(storage: SafeReadStorage, id: string, options: SaveProjectOptions): Promise<SaveProjectResult> {
  const { savedBy, signal, onProgress, now = new Date(), locks = defaultLocks } = options;
  const readPhoto = options.readPhoto ?? ((dir: DirectoryHandle, photoId: string) => storage.getPhotoBlob(dir, photoId));
  const notes = { editor: newNotes(true), map: newNotes(true), list: newNotes(true) };
  try {
    stopIfCancelled(signal);
    const { root } = await storage.init();
    const all = await existingDir(storage, root, COMPETITIONS_DIR);
    const dir = all && (await existingDir(storage, all, id));
    if (!dir) return { status: 'nothing-to-save' };

    // Only the short reads are locked. The photos never change once stored, and saving
    // in the editor must not wait for gigabytes.
    const stored = await locks.withCompetition(id, () => readCompetition(storage, dir, notes));
    const hasVariants = stored.variants.variants.length > 0;
    if (!stored.editor && !stored.map && !hasVariants) return { status: 'nothing-to-save' };

    // Null also when the list cannot be read: a backup is needed most of all then.
    const listed = await findCompetition(storage, root, id);
    const entry = storedListEntry.read({ ...listed, name: listed?.name || stored.nameInSession || id }, 'list', notes.list);
    const layoutMode = stored.editor?.layoutMode ?? options.layoutMode ?? layoutOfThisComputer();

    const entries = [
      ...(stored.editor ? [await textEntry(EDITOR_PATH, JSON.stringify({ ...stored.editor, layoutMode }))] : []),
      ...(stored.map ? [await textEntry(MAP_PATH, JSON.stringify(stored.map))] : []),
      ...(stored.route !== null ? [await textEntry(ROUTE_PATH, stored.route)] : []),
      ...(hasVariants ? [await textEntry(VARIANTS_PATH, JSON.stringify(storedVariants(stored.variants)))] : []),
    ];
    const documents = entries.length;

    const photosDir = await existingDir(storage, dir, PHOTOS_DIR);
    const wanted = wantedPhotos(stored.editor, stored.map);
    const storedIds = new Map([...notes.editor.renamed, ...notes.map.renamed]);
    const photoProblems: PhotoProblem[] = [];
    // A photo whose record on the map is of no use, and which is nowhere else either.
    for (const photo of [...notes.editor.dropped, ...notes.map.dropped]) {
      if (!wanted.has(photo.photoId)) photoProblems.push({ ...photo, reason: 'unusable' });
    }
    let done = 0;
    onProgress?.({ phase: 'reading', done, total: wanted.size });
    for (const [photoId, filename] of wanted) {
      stopIfCancelled(signal);
      const result = await photoEntry(readPhoto, photosDir, { photoId, storedId: storedIds.get(photoId) ?? photoId }, signal);
      if (typeof result === 'string') photoProblems.push({ photoId, filename, reason: result });
      else entries.push(result);
      onProgress?.({ phase: 'reading', done: ++done, total: wanted.size });
    }
    stopIfCancelled(signal);

    const manifest: Manifest = {
      format: PROJECT_FORMAT,
      formatVersion: formatVersionFor(stored.map, stored.variants),
      savedAt: now.toISOString(),
      savedBy,
      name: entry.name,
      ...(entry.discipline ? { discipline: entry.discipline } : {}),
      ...(entry.createdAt ? { createdAt: entry.createdAt } : {}),
      files: entries.map(({ name, data, crc32: crc }) => ({ path: name, size: data.size, crc32: crcText(crc) })),
      missingPhotos: photoProblems.map((problem) => problem.photoId),
    };
    // First, so that anybody who looks inside sees what the file is.
    const first = await textEntry(MANIFEST_PATH, JSON.stringify(manifest, null, 2), MAX_MANIFEST_BYTES);
    return {
      status: 'saved',
      file: createZip([first, ...entries], now),
      fileName: projectFileName(entry.name, now),
      photoCount: entries.length - documents,
      photoProblems,
      originalRouteLost: stored.map?.originalRoute === 'lost',
      lostVariants: stored.lostVariants,
      layoutUnknown: stored.editor !== null && layoutMode === undefined,
      ...losses(notes),
    };
  } catch (error) {
    if (error instanceof CancelledError) return { status: 'cancelled' };
    if (error instanceof ZipTooLargeError) return { status: 'too-large' };
    if (error instanceof UnreadableError) {
      return { status: 'unreadable', part: error.part, reason: error.reason, message: error.message };
    }
    return { status: 'failed', message: messageOf(error) };
  }
}
