/**
 * Loading and saving `competitions-index.json` without ever losing the list.
 *
 * THE RULE (STO-N02, SEC-N01, ARC-N02): the index is a derived file. What the
 * user must not lose are the competition directories, and the index is the only
 * way the UI reaches them. So:
 *   - an index file is created from nothing only when it is CONFIRMED missing;
 *   - a damaged index is first copied aside, then rebuilt from the directories;
 *   - when the index, or the storage, cannot be read at all, nothing is written
 *     and the caller gets `CompetitionsIndexUnavailableError` to show and retry.
 *
 * `frontend/desktop/lib/competitionsIndex.js` applies the same rule in the
 * Electron main process, which is plain CommonJS and cannot load this module.
 * `desktop/__tests__/competitionsIndexParity.test.js` runs both over the same
 * directories, so change the two together.
 */
import { isUlClass } from '@airq/shared-discipline';
import { COMPETITIONS_INDEX_FILE, OPENING_PROJECTS_FILE } from './constants';
import { hasVariants, isUntouchedCorridorsSession, VARIANTS_FILE } from './corridorsContent';
import { isCompetitionMetadata, isValidDiscipline, validateIndex } from './ops';
import type { CompetitionMetadata, CompetitionsIndex } from './types';

/** Last index that was read or written intact; the only record of a discipline. */
export const COMPETITIONS_INDEX_BACKUP_FILE = 'competitions-index.bak.json';

/** Directories the apps create for a competition are named `comp-<ms>-<rand>`. */
const COMPETITION_DIR_PREFIX = 'comp-';

/** Structural twin of `ReadJSONResult` in `@airq/shared-storage`. */
export type JsonReadResult<T> =
  | { status: 'ok'; data: T }
  | { status: 'missing' }
  | { status: 'unreadable'; reason: 'parse'; message: string; text: string }
  | { status: 'unreadable'; reason: 'io'; message: string; errorName?: string };

/**
 * The part of `SafeReadStorage` this module needs, generic in the directory
 * handle. Structural on purpose: this package stays free of a dependency on
 * `@airq/shared-storage`, and both real backends satisfy it as they are.
 */
export interface IndexStorage<TDir> {
  readJSONResult<T>(dir: TDir, name: string): Promise<JsonReadResult<T>>;
  writeJSON(dir: TDir, name: string, data: unknown): Promise<void>;
  getDirectoryHandle(parent: TDir, name: string, options?: { create?: boolean }): Promise<TDir>;
  listDirectory(dir: TDir): Promise<Array<{ name: string; isDirectory: boolean }>>;
}

/** Where the index and the competition directories live. */
export interface IndexLocation<TDir> {
  root: TDir;
  competitionsDir: TDir;
}

/** What the user has to be told after the list was rebuilt. */
export interface IndexRecovery {
  /**
   * `damaged`: the file was there but unusable. `missing`: there was no index,
   * or an empty one, although competitions exist. The empty one is what the old
   * landing page wrote after a failed read, so users may already have it.
   */
  cause: 'damaged' | 'missing';
  /** Name of the copy kept of the damaged file; null when there was none. */
  damagedCopy: string | null;
  /** How many competitions the list holds now. */
  competitionCount: number;
  /**
   * Names of recovered competitions whose discipline is recorded nowhere. The
   * UI shows those as rally, and a wrong discipline changes the printed sheets,
   * so the user must check them.
   */
  unknownDiscipline: string[];
}

export interface LoadedIndex {
  index: CompetitionsIndex;
  /** null when the index was fine (or this is a genuinely fresh storage). */
  recovery: IndexRecovery | null;
}

/** The index could not be read or repaired. Nothing was overwritten; retry. */
export class CompetitionsIndexUnavailableError extends Error {
  override name = 'CompetitionsIndexUnavailableError';
  /** Whether reading the stored data failed, or writing the list. */
  readonly step: 'read' | 'write';
  constructor(message: string, step: 'read' | 'write', cause: unknown) {
    super(message, { cause });
    this.step = step;
  }
}

/** Narrow `unknown` to an indexable object, or `undefined`. */
const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;

/** A non-blank string, or `undefined`. */
const asText = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim().length > 0 ? value : undefined;

/** A string `Date` can parse, or `undefined`; date maths downstream needs it. */
const asDate = (value: unknown): string | undefined =>
  typeof value === 'string' && !Number.isNaN(new Date(value).getTime()) ? value : undefined;

/** Photos of one persisted set without its "no photo" cells, 0 for anything malformed. */
const countPhotos = (set: unknown): number => {
  const photos = asRecord(set)?.photos;
  return Array.isArray(photos) ? photos.filter((photo) => !asRecord(photo)?.isPlaceholder).length : 0;
};

/**
 * How many photos lie on both sheets, for the list of competitions. A cell left without a
 * photo on purpose is no photo; the list counted it as one (2026-12-31).
 */
export const countPhotosOnSheets = (sets: unknown): number =>
  countPhotos(asRecord(sets)?.set1) + countPhotos(asRecord(sets)?.set2);

/**
 * Creation time encoded in a `comp-<ms>-<rand>` id, or `undefined`. Better than
 * "now" when session.json is gone: the age clean-up looks at `createdAt`.
 */
const dateFromId = (id: string): string | undefined => {
  const ms = Number(/^comp-(\d{12,14})-/.exec(id)?.[1]);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
};

/** Is this parsed value an index in which every entry is usable as it stands? */
const isIntactIndex = (raw: unknown): boolean => {
  const competitions = asRecord(raw)?.competitions;
  return Array.isArray(competitions) && competitions.every(isCompetitionMetadata);
};

/** Raw entries that at least say which competition they describe, keyed by id. */
const entriesById = (raw: unknown): Map<string, Record<string, unknown>> => {
  const list = asRecord(raw)?.competitions;
  const entries = Array.isArray(list) ? list : [];
  return new Map(
    entries.flatMap((entry) => {
      const record = asRecord(entry);
      const id = asText(record?.id);
      return record && id ? [[id, record] as const] : [];
    }),
  );
};

/** The error for the caller, with the original one as its cause. */
const unavailable = (what: string, step: 'read' | 'write', cause: unknown): CompetitionsIndexUnavailableError =>
  new CompetitionsIndexUnavailableError(`${what}: ${cause instanceof Error ? cause.message : String(cause)}`, step, cause);

/**
 * Build one index entry from what is stored in a competition's own directory.
 *
 * `hint` is the entry an older index had for the same id. The directory wins for
 * everything it records itself; discipline and working folder exist only in the
 * index, so they can come from the hint alone.
 *
 * Returns null for a directory with no content: deleting a competition on the
 * web empties its directory but cannot remove it, and such a leftover must not
 * come back as a competition (PAR-PH-04). The same goes for a directory that an
 * old Map Corridors tab or bookmark created again after the deletion. A real
 * competition is not affected: creating one always writes its session.json.
 */
async function describeCompetition<TDir>(
  storage: IndexStorage<TDir>,
  competitionsDir: TDir,
  id: string,
  hint: Record<string, unknown> | undefined,
  now: string,
): Promise<CompetitionMetadata | null> {
  const dir = await storage.getDirectoryHandle(competitionsDir, id, { create: false });
  const entries = await storage.listDirectory(dir);
  const has = (name: string) => entries.some((e) => e.name === name);

  const sessionRead = await storage.readJSONResult<unknown>(dir, 'session.json');
  const corridorsDir = has('corridors')
    ? await storage.getDirectoryHandle(dir, 'corridors', { create: false })
    : null;
  const corridorsRead: JsonReadResult<unknown> = corridorsDir
    ? await storage.readJSONResult<unknown>(corridorsDir, 'session.json')
    : { status: 'missing' };
  const variantsRead: JsonReadResult<unknown> = corridorsDir
    ? await storage.readJSONResult<unknown>(corridorsDir, VARIANTS_FILE)
    : { status: 'missing' };
  // Content whatever the map looks like: the user may have saved a variant and then
  // cleared the map, or the session may be lost.
  const withVariants = variantsRead.status === 'unreadable' || (variantsRead.status === 'ok' && hasVariants(variantsRead.data));
  // Any other file there is content: the original KML, or the copy kept of a
  // damaged map.
  const corridorsUntouched =
    corridorsDir !== null &&
    corridorsRead.status === 'ok' &&
    isUntouchedCorridorsSession(corridorsRead.data) &&
    (await storage.listDirectory(corridorsDir)).every((e) => e.name === 'session.json' || e.name === VARIANTS_FILE);

  // An UNREADABLE session still counts as content: the photos next to it are
  // the user's data, and hiding the competition would hide them.
  if (sessionRead.status === 'missing' && !withVariants && (corridorsRead.status === 'missing' || corridorsUntouched)) {
    const photos = has('photos')
      ? await storage.listDirectory(await storage.getDirectoryHandle(dir, 'photos', { create: false }))
      : [];
    if (photos.length === 0) return null;
  }

  const session = sessionRead.status === 'ok' ? asRecord(sessionRead.data) : undefined;
  const sets = asRecord(session?.sets);
  const corridors = corridorsRead.status === 'ok' ? asRecord(corridorsRead.data) : undefined;

  const createdAt =
    asDate(session?.createdAt) ?? asDate(hint?.createdAt) ?? dateFromId(id) ?? now;
  // Map Corridors writes `rally` as a default into every session, so there only
  // the other disciplines are evidence of a choice.
  const discipline = isValidDiscipline(hint?.discipline)
    ? hint.discipline
    : corridors?.discipline === 'precision' || corridors?.discipline === 'ul'
      ? corridors.discipline
      : undefined;
  const ulClass = [hint?.ulClass, corridors?.ulClass].find(isUlClass);
  const workingDir = asText(hint?.workingDir);

  return {
    id,
    name: asText(session?.competition_name) ?? asText(hint?.name) ?? id,
    ...(discipline ? { discipline } : {}),
    ...(ulClass ? { ulClass } : {}),
    createdAt,
    lastModified: asDate(session?.updatedAt) ?? asDate(hint?.lastModified) ?? createdAt,
    photoCount: session
      ? countPhotosOnSheets(sets)
      : typeof hint?.photoCount === 'number'
        ? hint.photoCount
        : 0,
    isActive: false,
    ...(workingDir ? { workingDir } : {}),
  };
}

/**
 * Ids of competitions that are only half written: a file is being opened right now, maybe
 * in another tab, or the opening was interrupted. Listed, one would look finished with
 * photos missing (2026-12-29).
 *
 * Noted AND without the editor's session, which is written last. A note alone is not
 * enough: when removing it has failed, the user may have worked in that competition for
 * hours, and a rebuilt list must not hide it. A note that cannot be read hides nothing.
 */
async function halfOpenedIds<TDir>(storage: IndexStorage<TDir>, location: IndexLocation<TDir>, ids: string[]): Promise<Set<string>> {
  const note = await storage.readJSONResult<unknown>(location.root, OPENING_PROJECTS_FILE);
  const noted = note.status === 'ok' ? asRecord(note.data)?.ids : undefined;
  const half = new Set<string>();
  if (!Array.isArray(noted)) return half;
  for (const id of ids.filter((candidate) => noted.includes(candidate))) {
    const dir = await storage.getDirectoryHandle(location.competitionsDir, id, { create: false });
    const session = await storage.readJSONResult<unknown>(dir, 'session.json');
    // An empty file is what a browser leaves when it dies while creating one.
    const empty = session.status === 'unreadable' && session.reason === 'parse' && session.text === '';
    if (session.status === 'missing' || empty) half.add(id);
  }
  return half;
}

/**
 * Rebuild the index from the competition directories.
 *
 * `damaged` is the parsed content of an index with some unusable entries (or
 * undefined): its good entries are kept untouched and the rest is recovered.
 * Rejects when a directory cannot be listed, because "could not look" must not
 * be mistaken for "nothing there".
 */
async function rebuildIndex<TDir>(
  storage: IndexStorage<TDir>,
  location: IndexLocation<TDir>,
  damaged: unknown,
  now: string,
): Promise<CompetitionsIndex> {
  const backupRead = await storage.readJSONResult<unknown>(
    location.root,
    COMPETITIONS_INDEX_BACKUP_FILE,
  );
  const backup = backupRead.status === 'ok' ? backupRead.data : undefined;
  // The backup wins: whatever is hinted from `damaged` is an unusable entry.
  const hints = new Map([...entriesById(damaged), ...entriesById(backup)]);

  const kept = validateIndex(damaged).competitions;
  const keptIds = new Set(kept.map((c) => c.id));
  const ids = (await storage.listDirectory(location.competitionsDir))
    .filter((e) => e.isDirectory && !keptIds.has(e.name))
    .map((e) => e.name)
    // A known id is accepted whatever it is called (the desktop sample).
    .filter((name) => name.startsWith(COMPETITION_DIR_PREFIX) || hints.has(name));

  const halfOpened = await halfOpenedIds(storage, location, ids);
  const recovered: CompetitionMetadata[] = [];
  for (const id of ids.filter((candidate) => !halfOpened.has(candidate))) {
    const entry = await describeCompetition(
      storage,
      location.competitionsDir,
      id,
      hints.get(id),
      now,
    );
    if (entry) recovered.push(entry);
  }

  const competitions = [...kept, ...recovered].sort(
    (a, b) => new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime(),
  );
  // Keep the user's open competition if either old index still names it;
  // otherwise the one worked on last is the best guess.
  const activeCompetitionId =
    [asRecord(damaged)?.activeCompetitionId, asRecord(backup)?.activeCompetitionId]
      .map(asText)
      .find((id) => id !== undefined && competitions.some((c) => c.id === id)) ??
    competitions[0]?.id ??
    null;

  return {
    competitions: competitions.map((c) => ({ ...c, isActive: c.id === activeCompetitionId })),
    activeCompetitionId,
    version: 1,
  };
}

/**
 * Write the index, then its backup copy.
 *
 * The backup is best effort: the index itself is safely stored by then, so a
 * failed second write must not be reported as a failed save.
 */
export async function saveCompetitionsIndex<TDir>(
  storage: IndexStorage<TDir>,
  location: IndexLocation<TDir>,
  index: CompetitionsIndex,
): Promise<void> {
  await storage.writeJSON(location.root, COMPETITIONS_INDEX_FILE, index);
  try {
    await storage.writeJSON(location.root, COMPETITIONS_INDEX_BACKUP_FILE, index);
  } catch (e) {
    console.warn('Could not update the competitions index backup:', e);
  }
}

/**
 * Give an installation that predates the backup file its first one, so the
 * disciplines chosen so far are recoverable before anything is edited again.
 */
async function ensureBackup<TDir>(
  storage: IndexStorage<TDir>,
  location: IndexLocation<TDir>,
  index: CompetitionsIndex,
): Promise<void> {
  const existing = await storage.readJSONResult<unknown>(
    location.root,
    COMPETITIONS_INDEX_BACKUP_FILE,
  );
  if (existing.status === 'ok') return;
  try {
    await storage.writeJSON(location.root, COMPETITIONS_INDEX_BACKUP_FILE, index);
  } catch (e) {
    console.warn('Could not create the competitions index backup:', e);
  }
}

/**
 * Load the competitions index, repairing it when needed (see the module header).
 *
 * Resolves with the index and, when it had to be rebuilt, what to tell the user.
 * Rejects with `CompetitionsIndexUnavailableError`, having overwritten nothing,
 * when the index file or the competition directories cannot be read, or when the
 * repair cannot be stored.
 */
export async function loadCompetitionsIndex<TDir>(
  storage: IndexStorage<TDir>,
  location: IndexLocation<TDir>,
  options?: { now?: string },
): Promise<LoadedIndex> {
  const now = options?.now ?? new Date().toISOString();
  const read = await storage.readJSONResult<unknown>(location.root, COMPETITIONS_INDEX_FILE);

  if (read.status === 'unreadable' && read.reason === 'io') {
    // The storage hands the failure over as text; an error again, so that its name is not lost.
    const cause = Object.assign(new Error(read.message), { name: read.errorName ?? 'Error' });
    throw unavailable('The competitions index could not be read', 'read', cause);
  }

  const intact = read.status === 'ok' && isIntactIndex(read.data);
  if (intact && validateIndex(read.data).competitions.length > 0) {
    const index = validateIndex(read.data);
    await ensureBackup(storage, location, index);
    return { index, recovery: null };
  }

  const raw = read.status === 'ok' ? read.data : undefined;
  let index: CompetitionsIndex;
  try {
    index = await rebuildIndex(storage, location, raw, now);
  } catch (e) {
    throw unavailable('The competitions could not be listed', 'read', e);
  }

  const damaged = !intact && read.status !== 'missing';
  if (!damaged && index.competitions.length === 0) {
    // Genuinely nothing there: a fresh storage, or everything was deleted.
    if (read.status === 'missing') {
      try {
        await saveCompetitionsIndex(storage, location, index);
      } catch (e) {
        throw unavailable('The first competitions index could not be saved', 'write', e);
      }
    }
    return { index, recovery: null };
  }

  try {
    const damagedCopy = damaged
      ? COMPETITIONS_INDEX_FILE.replace('.json', `.damaged-${now.replace(/[:.]/g, '-')}.json`)
      : null;
    if (damagedCopy) {
      // Before the overwrite, and not best effort: without the copy the damaged
      // file stays where it is and the user gets an error instead.
      const original = read.status === 'unreadable' && read.reason === 'parse' ? read.text : raw;
      await storage.writeJSON(location.root, damagedCopy, original);
    }
    await saveCompetitionsIndex(storage, location, index);
    const before = new Set(validateIndex(raw).competitions.map((c) => c.id));
    return {
      index,
      recovery: {
        cause: damaged ? 'damaged' : 'missing',
        damagedCopy,
        competitionCount: index.competitions.length,
        unknownDiscipline: index.competitions
          .filter((c) => !before.has(c.id) && !c.discipline)
          .map((c) => c.name),
      },
    };
  } catch (e) {
    throw unavailable('The rebuilt competitions index could not be saved', 'write', e);
  }
}

/** The list when its file is intact and names some competition; null in every other case. */
async function readIntactIndex<TDir>(
  storage: Pick<IndexStorage<TDir>, 'readJSONResult'>,
  root: TDir,
): Promise<CompetitionsIndex | null> {
  const read = await storage.readJSONResult<unknown>(root, COMPETITIONS_INDEX_FILE);
  if (read.status !== 'ok' || !isIntactIndex(read.data)) return null;
  const index = validateIndex(read.data);
  return index.competitions.length > 0 ? index : null;
}

/**
 * Load the list only to SHOW it. An intact one is read without the lock, at once and
 * without writing anything; `withLock` is asked for only when the list has to be repaired.
 *
 * WHY (2026-12-31): a tab that hung or was stopped with the lock kept everybody out of
 * competitions that were in perfect order, after 10 s of waiting.
 *
 * WHY it is safe: a write swaps the whole file in at its end, so a read gets the old list
 * or the new one, never a mixture. During the swap itself a read can FAIL, in Chromium also
 * with an error that says "not found" (2026-12-31); the storage then tries again and never
 * calls such a file missing. A file that is only being created is empty and one cut short is
 * no valid JSON. None of these counts as intact, so the lock is asked for. An empty list
 * does not either: it may have to be rebuilt.
 *
 * The result may be a moment older than what another tab is just writing. So never change
 * or delete anything by it: a change reads again inside the lock (STO-10), by
 * `loadCompetitionsIndex`.
 */
export async function loadCompetitionsIndexToShow<TDir>(
  storage: IndexStorage<TDir>,
  location: IndexLocation<TDir>,
  withLock: <T>(run: () => Promise<T>) => Promise<T>,
): Promise<LoadedIndex> {
  const index = await readIntactIndex(storage, location.root);
  if (!index) return withLock(() => loadCompetitionsIndex(storage, location));

  const backup = await storage.readJSONResult<unknown>(location.root, COMPETITIONS_INDEX_BACKUP_FILE);
  if (backup.status !== 'ok') {
    // A write, so inside the lock and from the list as it is then. Nobody waits for it:
    // the list is on the screen meanwhile, and the next load or change tries again.
    void withLock(async () => {
      const current = await readIntactIndex(storage, location.root);
      if (current) await ensureBackup(storage, location, current);
    }).catch((e: unknown) => console.warn('The backup of the competitions index has to wait:', e));
  }
  return { index, recovery: null };
}

/**
 * One competition as the list has it, or null when it is not there or the list
 * cannot be read. For a page that only wants to SHOW the name: unlike
 * `loadCompetitionsIndex` it never repairs or writes anything.
 */
export async function findCompetition<TDir>(
  storage: Pick<IndexStorage<TDir>, 'readJSONResult'>,
  root: TDir,
  id: string,
): Promise<CompetitionMetadata | null> {
  const read = await storage.readJSONResult<unknown>(root, COMPETITIONS_INDEX_FILE);
  if (read.status !== 'ok') return null;
  return validateIndex(read.data).competitions.find((c) => c.id === id) ?? null;
}
