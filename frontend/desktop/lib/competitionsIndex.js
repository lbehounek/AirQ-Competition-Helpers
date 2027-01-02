// The competitions index (`competitions-index.json`) on the desktop.
//
// THE RULE (STO-03, SEC-01): the index is a derived file. What the user must not
// lose are the competition folders, and the index is the only way the start page
// reaches them. So a new index is created only when the file is CONFIRMED
// missing; a damaged one is first copied aside and then rebuilt from the folders;
// and when it cannot be read at all, nothing is written and the caller gets an
// error to show.
//
// The web applies the same rule in `frontend/competitions/src/indexStore.ts`.
// That module is TypeScript for the bundler and asynchronous; the main process is
// plain CommonJS and needs the read-modify-write to be ONE SYNCHRONOUS segment
// (see lib/sampleCompetition.js), so it cannot simply load it.
// `__tests__/competitionsIndexParity.test.js` runs both over the same folders and
// fails when they disagree. Change the two together.

const fs = require('node:fs');
const path = require('node:path');
const {
  errorMessage,
  readJsonFileResult,
  backupPath,
  writeJsonWithBackup,
  ensureBackup,
  keepDamagedCopy,
} = require('./jsonFile');

const COMPETITIONS_INDEX_FILE = 'competitions-index.json';
/** Ids of competitions that are just being opened from a file; written by the page. */
const OPENING_PROJECTS_FILE = 'opening-projects.json';
const COMPETITION_DIR_PREFIX = 'comp-';

/** Return the value as an indexable object, or `undefined`. */
const asRecord = (value) => (typeof value === 'object' && value !== null ? value : undefined);
/** Return a non-blank string, or `undefined`. */
const asText = (value) => (typeof value === 'string' && value.trim().length > 0 ? value : undefined);
/** Return a string `Date` can parse, or `undefined`. */
const asDate = (value) =>
  (typeof value === 'string' && !Number.isNaN(new Date(value).getTime()) ? value : undefined);
/** Photos of one persisted set without its "no photo" cells, 0 for anything malformed. */
const countPhotos = (set) => {
  const photos = asRecord(set)?.photos;
  return Array.isArray(photos) ? photos.filter((photo) => !asRecord(photo)?.isPlaceholder).length : 0;
};
/** The same values as `DISCIPLINES` and `UL_CLASSES` of shared-discipline; competitionsIndexParity.test.js compares them. */
const isDiscipline = (value) => value === 'precision' || value === 'rally' || value === 'ul';
const isUlClass = (value) => value === 'A' || value === 'B';

/** Creation time encoded in a `comp-<ms>-<rand>` id, or `undefined`. */
const dateFromId = (id) => {
  const ms = Number(/^comp-(\d{12,14})-/.exec(id)?.[1]);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
};

/** Does the entry carry every field the start page reads without checking? */
const isUsableEntry = (entry) => {
  const c = asRecord(entry);
  return Boolean(
    c && typeof c.id === 'string' && c.id.length > 0 && typeof c.name === 'string'
    && asDate(c.createdAt) && typeof c.lastModified === 'string',
  );
};

/** Raw entries of an index, whatever its state. */
const rawEntries = (raw) => {
  const list = asRecord(raw)?.competitions;
  return Array.isArray(list) ? list : [];
};

/** Raw entries that at least say which competition they describe, as id pairs. */
const entriesById = (raw) => rawEntries(raw)
  .filter((entry) => asText(asRecord(entry)?.id))
  .map((entry) => [entry.id, entry]);

const isIntactIndex = (raw) =>
  Array.isArray(asRecord(raw)?.competitions) && rawEntries(raw).every(isUsableEntry);

/** The lists Map Corridors keeps the user's work in; the rest are settings. */
const CORRIDORS_CONTENT_LISTS = ['markers', 'groundMarkers', 'noGpsPhotos'];

/**
 * Is this the session Map Corridors creates by merely being opened: no route, no
 * unfinished drawing of one and nothing placed? A missing field counts as empty,
 * but a value of any unexpected type counts as content, because it may be damaged
 * work of the user.
 */
const isUntouchedCorridorsSession = (raw) => {
  const session = asRecord(raw);
  if (!session || Array.isArray(raw)) return false;
  const isMissing = (value) => value === undefined || value === null;
  const isEmptyList = (value) =>
    isMissing(value) || (Array.isArray(value) && value.length === 0);
  return isMissing(session.geojson)
    && isMissing(session.drawingDraft)
    && CORRIDORS_CONTENT_LISTS.every((key) => isEmptyList(session[key]));
};

/** Variants of the course, next to the session of the map. */
const VARIANTS_FILE = 'variants.json';

/**
 * Does the content of that file hold a variant? Deleting the last one leaves an
 * empty list there. Anything unexpected counts as variants, because it may be
 * damaged work of the user.
 */
const hasVariants = (raw) => {
  const variants = asRecord(raw)?.variants;
  return !(Array.isArray(variants) && variants.length === 0);
};

/**
 * Build one index entry from a competition's own folder.
 *
 * `hint` is the entry an older index had for the same id. The folder wins for
 * everything it records itself; discipline and working folder exist only in the
 * index. Returns null for a folder with no content, which is a leftover and not
 * a competition. That includes a folder which Map Corridors created again after
 * the deletion, by merely being opened. A real competition is not affected:
 * creating one always writes its session.json.
 */
function describeCompetition(competitionsDir, id, hint, now) {
  const dir = path.join(competitionsDir, id);
  const sessionRead = readJsonFileResult(path.join(dir, 'session.json'));
  const corridorsDir = path.join(dir, 'corridors');
  const corridorsRead = readJsonFileResult(path.join(corridorsDir, 'session.json'));
  // Content whatever the map looks like: the user may have saved a variant and then
  // cleared the map, or the session may be lost.
  const variantsRead = readJsonFileResult(path.join(corridorsDir, VARIANTS_FILE));
  const withVariants = variantsRead.status === 'unreadable' || (variantsRead.status === 'ok' && hasVariants(variantsRead.data));
  // Any other file there is content: the original KML, or the copy kept of a
  // damaged map.
  const corridorsUntouched = corridorsRead.status === 'ok'
    && isUntouchedCorridorsSession(corridorsRead.data)
    && fs.readdirSync(corridorsDir).every((name) => name === 'session.json' || name === VARIANTS_FILE);

  // An UNREADABLE session still counts as content: the photos next to it are the
  // user's data, and hiding the competition would hide them.
  if (sessionRead.status === 'missing' && !withVariants && (corridorsRead.status === 'missing' || corridorsUntouched)) {
    const photosDir = path.join(dir, 'photos');
    if (!fs.existsSync(photosDir) || fs.readdirSync(photosDir).length === 0) return null;
  }

  const session = sessionRead.status === 'ok' ? asRecord(sessionRead.data) : undefined;
  const sets = asRecord(session?.sets);
  const corridors = corridorsRead.status === 'ok' ? asRecord(corridorsRead.data) : undefined;

  const createdAt =
    asDate(session?.createdAt) ?? asDate(hint?.createdAt) ?? dateFromId(id) ?? now;
  // Map Corridors writes `rally` as a default into every session, so there only
  // the other disciplines are evidence of a choice.
  const corridorsDiscipline = ['precision', 'ul'].find((one) => one === corridors?.discipline);
  const discipline = isDiscipline(hint?.discipline) ? hint.discipline : corridorsDiscipline;
  const ulClass = [hint?.ulClass, corridors?.ulClass].find(isUlClass);
  const workingDir = asText(hint?.workingDir);
  const hintedCount = typeof hint?.photoCount === 'number' ? hint.photoCount : 0;

  return {
    id,
    name: asText(session?.competition_name) ?? asText(hint?.name) ?? id,
    ...(discipline ? { discipline } : {}),
    ...(ulClass ? { ulClass } : {}),
    createdAt,
    lastModified: asDate(session?.updatedAt) ?? asDate(hint?.lastModified) ?? createdAt,
    photoCount: session ? countPhotos(sets?.set1) + countPhotos(sets?.set2) : hintedCount,
    isActive: false,
    ...(workingDir ? { workingDir } : {}),
  };
}

/** List the folder; empty only when it is confirmed missing, otherwise throws. */
function listDirectories(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

/**
 * Is this competition only half written: noted as being opened from a file, and still
 * without the editor's session, which is written last? Listed, it would look finished
 * with photos missing (2026-12-29). The note alone is not enough: when removing it has
 * failed, the user may have worked in that competition for hours. Returns a predicate.
 */
function halfOpened(rootPath, competitionsDir) {
  const note = readJsonFileResult(path.join(rootPath, OPENING_PROJECTS_FILE));
  const noted = note.status === 'ok' ? asRecord(note.data)?.ids : undefined;
  if (!Array.isArray(noted)) return () => false;
  return (id) => {
    if (!noted.includes(id)) return false;
    const session = readJsonFileResult(path.join(competitionsDir, id, 'session.json'));
    return session.status === 'missing' || (session.reason === 'parse' && session.text === '');
  };
}

/**
 * Rebuild the index from the competition folders. `damaged` is the parsed content
 * of an index with some unusable entries (or undefined): its good entries are
 * kept untouched and the rest is recovered.
 */
function rebuildIndex(rootPath, damaged, now) {
  const competitionsDir = path.join(rootPath, 'competitions');
  const backupRead = readJsonFileResult(backupPath(path.join(rootPath, COMPETITIONS_INDEX_FILE)));
  const backup = backupRead.status === 'ok' ? backupRead.data : undefined;
  // The backup wins: whatever is hinted from `damaged` is an unusable entry.
  const hints = new Map([...entriesById(damaged), ...entriesById(backup)]);

  const kept = rawEntries(damaged).filter(isUsableEntry);
  const keptIds = new Set(kept.map((c) => c.id));
  const isHalfOpened = halfOpened(rootPath, competitionsDir);
  const recovered = listDirectories(competitionsDir)
    // A known id is accepted whatever it is called (the bundled sample).
    .filter((id) => !keptIds.has(id) && (id.startsWith(COMPETITION_DIR_PREFIX) || hints.has(id)))
    .filter((id) => !isHalfOpened(id))
    .map((id) => describeCompetition(competitionsDir, id, hints.get(id), now))
    .filter(Boolean);

  const competitions = [...kept, ...recovered].sort(
    (a, b) => new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime(),
  );
  // Keep the user's open competition if either old index still names it;
  // otherwise the one worked on last is the best guess.
  const activeCompetitionId =
    [damaged, backup]
      .map((raw) => asText(asRecord(raw)?.activeCompetitionId))
      .find((id) => id !== undefined && competitions.some((c) => c.id === id))
    ?? competitions[0]?.id
    ?? null;

  return {
    competitions: competitions.map((c) => ({ ...c, isActive: c.id === activeCompetitionId })),
    activeCompetitionId,
    version: 1,
  };
}

/** Store the index and its last-known-good copy, both atomically. */
function saveCompetitionsIndex(rootPath, index, log = console) {
  fs.mkdirSync(rootPath, { recursive: true });
  writeJsonWithBackup(path.join(rootPath, COMPETITIONS_INDEX_FILE), index, log);
}

/**
 * Load the competitions index, repairing it when needed (see the file header).
 *
 * Returns `{ index, recovery }`. `recovery` is null when the index was fine, else
 * `{ cause: 'damaged'|'missing', damagedCopy, competitionCount,
 * unknownDiscipline }` for the start page to show. Throws, having overwritten
 * nothing, when the index or the folders cannot be read, or when the repair
 * cannot be stored.
 *
 * @param {string} rootPath the photo-sessions directory
 * @param {{now?: string, log?: object}} [options]
 */
function loadCompetitionsIndex(rootPath, options = {}) {
  const { now = new Date().toISOString(), log = console } = options;
  const indexPath = path.join(rootPath, COMPETITIONS_INDEX_FILE);
  const read = readJsonFileResult(indexPath);

  if (read.status === 'unreadable' && read.reason === 'io') {
    throw new Error(`The competitions index could not be read: ${read.message}`);
  }

  const raw = read.status === 'ok' ? read.data : undefined;
  const intact = isIntactIndex(raw);
  if (intact && raw.competitions.length > 0) {
    ensureBackup(indexPath, raw, log);
    return { index: raw, recovery: null };
  }

  try {
    const index = rebuildIndex(rootPath, raw, now);
    const damaged = !intact && read.status !== 'missing';
    // Genuinely nothing there: a fresh installation, or everything was deleted.
    if (!damaged && index.competitions.length === 0) return { index, recovery: null };

    // Before the overwrite, and not best effort: without the copy the damaged
    // file stays where it is and the user gets an error instead.
    const damagedCopy = damaged ? keepDamagedCopy(indexPath, now) : null;
    saveCompetitionsIndex(rootPath, index, log);
    const keptIds = new Set(rawEntries(raw).filter(isUsableEntry).map((c) => c.id));
    return {
      index,
      recovery: {
        cause: damaged ? 'damaged' : 'missing',
        damagedCopy,
        competitionCount: index.competitions.length,
        unknownDiscipline: index.competitions
          .filter((c) => !keptIds.has(c.id) && !c.discipline)
          .map((c) => c.name),
      },
    };
  } catch (err) {
    throw new Error(`The competitions index could not be repaired: ${errorMessage(err)}`, { cause: err });
  }
}

module.exports = { COMPETITIONS_INDEX_FILE, OPENING_PROJECTS_FILE, isDiscipline, isUlClass, loadCompetitionsIndex, saveCompetitionsIndex };
