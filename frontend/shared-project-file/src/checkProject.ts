/**
 * First half of opening: read the whole file and find out whether it can be opened.
 * Writes nothing, so whatever is wrong with the file, the storage stays as it was.
 */
import type { Discipline, UlClass } from '@airq/shared-discipline';
import type { ByteSource } from './bytes';
import { CancelledError, stopIfCancelled, type ProjectProgress } from './cancel';
import {
  EDITOR_PATH,
  FORMAT_VERSION,
  MANIFEST_PATH,
  MAP_PATH,
  PROJECT_FORMAT,
  ROUTE_PATH,
  VARIANTS_PATH,
  editorDocument,
  manifestShape,
  mapDocument,
  photoIdOfPath,
  type EditorDocument,
  type Manifest,
  type MapDocument,
  type PhotoType,
} from './documents';
import { crcText, type Digest } from './crc32';
import { MAX_MANIFEST_BYTES, MAX_PHOTO_BYTES, MAX_TEXT_BYTES, MAX_TOTAL_BYTES } from './limits';
import { photoType, wantedPhotos, type PhotoProblem } from './photos';
import { messageOf } from './places';
import { newNotes, ShapeError, UnknownValueError, type ReadNotes, type Shape } from './shapes';
import { NO_VARIANTS, NOTHING_LOST, readVariants, type CourseVariants, type LostVariants } from './variants';
import { isFileReadError, listZip, readZipEntry, ZipError, type ReadBudget, type ZipEntry } from './zipReader';

/** A photo of the file that passed every check. */
export interface CheckedPhoto {
  photoId: string;
  type: PhotoType;
  entry: ZipEntry;
}

/** A saved competition that can be opened. Hand it over to `openProject`. */
export interface CheckedProject {
  name: string;
  /** Absent when it was never chosen; the apps show such a competition as rally. */
  discipline?: Discipline;
  /** Class of a competition of ultralights; absent = `DEFAULT_UL_CLASS`. */
  ulClass?: UlClass;
  savedAt: string;
  savedBy: Manifest['savedBy'];
  photoCount: number;
  /**
   * Photos that will be missing after opening, those missing at the time of saving
   * included. Empty means complete; otherwise the user decides.
   */
  photoProblems: PhotoProblem[];
  /** Variants of the course that are damaged and will be missing. Tell the user. */
  lostVariants: LostVariants;
  /** Space the content needs. */
  totalBytes: number;
  /** Fields this version of the app does not know. For the log. */
  leftBehind: string[];
  /** For `openProject` only. */
  content: {
    file: ByteSource;
    manifest: Manifest;
    editor: EditorDocument | null;
    map: MapDocument | null;
    route: string | null;
    variants: CourseVariants;
    photos: CheckedPhoto[];
  };
}

export type CheckProjectResult =
  | { status: 'ok'; project: CheckedProject }
  /** Something else: another ZIP, a picture, a document. */
  | { status: 'not-a-project' }
  /**
   * Saved by a newer version of the app, so this one has to be updated first. The format
   * may be the same one: also when the file uses a value this version does not know.
   */
  | { status: 'newer-format'; formatVersion: number; savedBy?: string }
  /** Ours, but not whole. `message` is for the log. */
  | { status: 'damaged'; message: string }
  /** More or larger content than any competition has. */
  | { status: 'too-large' }
  /** The file itself could not be read: moved, changed, or not downloaded yet. */
  | { status: 'unreadable'; message: string }
  /** An old browser which cannot unpack a file that was packed again. */
  | { status: 'unsupported-browser' }
  | { status: 'cancelled' };

export interface CheckProjectOptions {
  signal?: AbortSignal;
  onProgress?: (progress: ProjectProgress) => void;
}

/** Ends the check with an outcome that is not `ok`. */
class CheckError extends Error {
  readonly result: CheckProjectResult;
  constructor(result: CheckProjectResult) {
    super(result.status);
    this.result = result;
  }
}
const damaged = (message: string) => new CheckError({ status: 'damaged', message });

/**
 * Files the systems add on their own when a folder is packed again. `Icon` with a
 * carriage return is how macOS keeps the icon of a folder, and really is a file name.
 */
const isSystemFile = (path: string): boolean =>
  path.startsWith('__MACOSX/') || /(?:^|\/)(?:\.DS_Store|\._[^/]*|Icon\r|Thumbs\.db|desktop\.ini)$/i.test(path);

/**
 * A path that could lead out of a folder. We never use a path of the archive for
 * writing, but nobody who packs a competition creates one, so the file is refused.
 */
const isUnsafePath = (path: string): boolean =>
  // eslint-disable-next-line no-control-regex
  /^\/|^[A-Za-z]:|[\u0000-\u001f]/.test(path) || path.split('/').some((part) => part === '..');

/**
 * The files of the project by their path. Finds the folder somebody may have wrapped
 * around them: the manifest is at the top, or in exactly one folder at the top.
 */
function projectFiles(entries: readonly ZipEntry[]): Map<string, ZipEntry> {
  const files = entries
    .map((entry) => ({ entry, path: entry.name.replace(/^(?:\.\/)+/, '') }))
    .filter(({ path }) => path && !path.endsWith('/') && !isSystemFile(path));

  const manifests = files.map(({ path }) => path).filter((path) => /^(?:[^/]+\/)?manifest\.json$/.test(path));
  const manifest = manifests.includes(MANIFEST_PATH) ? MANIFEST_PATH : manifests[0];
  if (manifest === undefined || (manifest !== MANIFEST_PATH && manifests.length > 1)) {
    throw new CheckError({ status: 'not-a-project' });
  }
  const folder = manifest.slice(0, -MANIFEST_PATH.length);

  const byPath = new Map<string, ZipEntry>();
  const seen = new Set<string>();
  for (const { entry, path } of files) {
    if (isUnsafePath(path)) throw damaged('The archive contains an unsafe path');
    if (!path.startsWith(folder)) continue;
    // Two files of one name: which one counts would depend on the program. Windows does
    // not tell upper and lower case apart, so neither does this.
    const name = path.slice(folder.length);
    if (seen.has(name.toLowerCase())) throw damaged(`${name} is in the archive twice`);
    seen.add(name.toLowerCase());
    byPath.set(name, entry);
  }
  return byPath;
}

/** What a file says about its own origin, as the result `newer-format`. */
type NewerFormat = Extract<CheckProjectResult, { status: 'newer-format' }>;

/**
 * Parse and check one JSON file of the project. `newer` is the answer when it has a
 * value this version does not know.
 */
function parse<T>(name: string, text: string, shape: Shape<T>, { notes, newer }: { notes: ReadNotes; newer: NewerFormat }): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw damaged(`${name} is not JSON`);
  }
  try {
    return shape.read(value, '', notes);
  } catch (error) {
    if (error instanceof UnknownValueError) throw new CheckError(newer);
    if (error instanceof ShapeError) throw damaged(`${name}: ${error.message}`);
    throw error;
  }
}

/**
 * Whether the file is ours and of a version we understand. Asked before the rest of
 * the manifest is checked, because a newer version may have changed everything else.
 * Returns the answer for a file that turns out to be newer in a detail.
 */
function checkVersion(text: string): NewerFormat {
  let head: { format?: unknown; formatVersion?: unknown; savedBy?: { appVersion?: unknown } | null } | null;
  try {
    head = JSON.parse(text);
  } catch {
    throw damaged(`${MANIFEST_PATH} is not JSON`);
  }
  if (head?.format !== PROJECT_FORMAT) throw new CheckError({ status: 'not-a-project' });
  const version = head.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw damaged('No version of the format');
  const savedBy = head.savedBy?.appVersion;
  const newer: NewerFormat = {
    status: 'newer-format',
    formatVersion: version,
    ...(typeof savedBy === 'string' ? { savedBy: savedBy.slice(0, 40) } : {}),
  };
  if (version > FORMAT_VERSION) throw new CheckError(newer);
  // Each version so far only has more in it than the one before, so there is nothing to
  // convert. A later version converts older files here, step by step, before anything else looks at them.
  return newer;
}

/** The files the manifest lists, by path. */
function listedFiles(manifest: Manifest): Map<string, Manifest['files'][number]> {
  const listed = new Map(manifest.files.map((file) => [file.path, file]));
  if (listed.size !== manifest.files.length) throw damaged('The manifest lists a file twice');
  return listed;
}

/**
 * The variants of the course from `readText`, the text of their file or null without one.
 * They are an addition: whatever is wrong with them, the course and the photos open, and the
 * user hears what is missing. Only something of a newer app still ends the check.
 */
async function checkVariants(
  readText: () => Promise<string | null>,
  { notes, newer }: { notes: ReadNotes; newer: NewerFormat },
): Promise<{ content: CourseVariants; lost: LostVariants }> {
  try {
    const text = await readText();
    return text === null ? { content: NO_VARIANTS, lost: NOTHING_LOST } : readVariants(JSON.parse(text), 'variants', notes);
  } catch (error) {
    if (error instanceof UnknownValueError) throw new CheckError(newer);
    const isDamaged = error instanceof SyntaxError || error instanceof ShapeError
      || (error instanceof CheckError && error.result.status === 'damaged')
      || (error instanceof ZipError && error.problem === 'damaged');
    if (!isDamaged) throw error;
    notes.leftBehind.add(VARIANTS_PATH);
    return { content: NO_VARIANTS, lost: { all: true, names: [] } };
  }
}

/** Everything `checkProjectFile` does; ends early by throwing. */
async function check(file: ByteSource, { signal, onProgress }: CheckProjectOptions): Promise<CheckedProject> {
  stopIfCancelled(signal);
  // The usual result of an interrupted download, not some other kind of file.
  if (file.size === 0) throw damaged('The file is empty');
  const files = projectFiles(await listZip(file));
  const budget: ReadBudget = { left: MAX_TOTAL_BYTES };
  const notes = newNotes(false);
  /** Content of one file as text. Broken UTF-8 is damage, not something to replace. */
  const readText = async (name: string, entry: ZipEntry, limit: number): Promise<{ text: string } & Digest> => {
    const { bytes, ...digest } = await readZipEntry(file, entry, { limit, budget, signal });
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(await bytes.arrayBuffer()), ...digest };
    } catch (error) {
      if (error instanceof TypeError) throw damaged(`${name} is not a text`);
      throw error;
    }
  };

  const { text: manifestText } = await readText(MANIFEST_PATH, files.get(MANIFEST_PATH)!, MAX_MANIFEST_BYTES);
  const newer = checkVersion(manifestText);
  const manifest = parse(MANIFEST_PATH, manifestText, manifestShape, { notes, newer });
  const listed = listedFiles(manifest);

  /** A document the manifest lists; null when the competition does not have it. */
  const document = async (path: string): Promise<string | null> => {
    const expected = listed.get(path);
    if (!expected) return null;
    const entry = files.get(path);
    if (!entry) throw damaged(`${path} is missing`);
    const { text, crc32 } = await readText(path, entry, MAX_TEXT_BYTES);
    if (crcText(crc32) !== expected.crc32 || entry.size !== expected.size) throw damaged(`${path} was changed`);
    return text;
  };
  const editorText = await document(EDITOR_PATH);
  const mapText = await document(MAP_PATH);
  const route = await document(ROUTE_PATH);
  const { content: variants, lost: lostVariants } = await checkVariants(() => document(VARIANTS_PATH), { notes, newer });
  if (editorText === null && mapText === null && variants.variants.length === 0) throw damaged('There is no content');
  const editor = editorText === null ? null : parse(EDITOR_PATH, editorText, editorDocument, { notes, newer });
  const map = mapText === null ? null : parse(MAP_PATH, mapText, mapDocument, { notes, newer });
  if ((map?.originalRoute === 'kept') !== (route !== null)) throw damaged('The original route does not match the map');

  const pathOfPhoto = new Map<string, string>();
  for (const path of listed.keys()) {
    const photoId = photoIdOfPath(path);
    if (photoId === null) continue; // a kind of file a later version may add
    if (pathOfPhoto.has(photoId)) throw damaged('One photo is listed twice');
    pathOfPhoto.set(photoId, path);
  }

  const wanted = wantedPhotos(editor, map);
  const photos: CheckedPhoto[] = [];
  const photoProblems: PhotoProblem[] = [];
  // Not what was read: damaged photos were read too and are not going to be written.
  let totalBytes = MAX_TOTAL_BYTES - budget.left;
  let done = 0;
  onProgress?.({ phase: 'checking', done, total: wanted.size });
  for (const [photoId, filename] of wanted) {
    stopIfCancelled(signal);
    const path = pathOfPhoto.get(photoId);
    const entry = path === undefined ? undefined : files.get(path);
    if (path === undefined || !entry) {
      photoProblems.push({ photoId, filename, reason: 'missing' });
    } else {
      try {
        const { crc32, head } = await readZipEntry(file, entry, { limit: MAX_PHOTO_BYTES, budget, signal });
        const expected = listed.get(path)!;
        const type = photoType(head);
        if (crcText(crc32) !== expected.crc32 || entry.size !== expected.size) {
          photoProblems.push({ photoId, filename, reason: 'damaged' });
        } else if (!type) {
          photoProblems.push({ photoId, filename, reason: 'not-a-photo' });
        } else {
          photos.push({ photoId, type, entry });
          totalBytes += entry.size;
        }
      } catch (error) {
        // One damaged photo must not take the whole competition with it. Anything else
        // (too large, cancelled, the file is gone) ends the check.
        if (!(error instanceof ZipError && error.problem === 'damaged')) throw error;
        photoProblems.push({ photoId, filename, reason: 'damaged' });
      }
    }
    onProgress?.({ phase: 'checking', done: ++done, total: wanted.size });
  }

  return {
    name: manifest.name,
    ...(manifest.discipline ? { discipline: manifest.discipline } : {}),
    ...(manifest.ulClass ? { ulClass: manifest.ulClass } : {}),
    savedAt: manifest.savedAt,
    savedBy: manifest.savedBy,
    photoCount: photos.length,
    photoProblems,
    lostVariants,
    totalBytes,
    leftBehind: [...notes.leftBehind].sort(),
    content: { file, manifest, editor, map, route, variants, photos },
  };
}

/** Outcome of a problem with the archive itself. */
function zipResult({ problem, message }: ZipError): CheckProjectResult {
  switch (problem) {
    case 'not-a-zip': return { status: 'not-a-project' };
    case 'too-large': return { status: 'too-large' };
    case 'unsupported': return { status: 'unsupported-browser' };
    case 'damaged': return { status: 'damaged', message };
  }
}

/** Check a file the user chose. Never rejects; every outcome is a result. */
export async function checkProjectFile(file: ByteSource, options: CheckProjectOptions = {}): Promise<CheckProjectResult> {
  try {
    return { status: 'ok', project: await check(file, options) };
  } catch (error) {
    if (error instanceof CancelledError) return { status: 'cancelled' };
    if (error instanceof CheckError) return error.result;
    if (error instanceof ZipError) return zipResult(error);
    if (isFileReadError(error)) return { status: 'unreadable', message: messageOf(error) };
    return { status: 'damaged', message: messageOf(error) };
  }
}
