// Creating, renaming, deleting and saving competitions, extracted from the
// `competition-*` IPC handlers in `main.js` so they can be tested on a real
// directory without Electron.
//
// Every function reads the index FIRST. When it cannot be read that throws, and
// nothing has been created, renamed or deleted yet.

const fs = require('node:fs');
const path = require('node:path');
const { sanitizeFileName, validateStoragePath, validateUserDir } = require('./pathValidation');
const { lastWorkedOnMs } = require('./cleanupCandidates');
const { readJsonFileResult, writeJsonFile } = require('./jsonFile');
const { OPENING_PROJECTS_FILE, isDiscipline, isUlClass } = require('./competitionsIndex');

/**
 * Folder of one competition. Validated on the joined path and strictly below the
 * `competitions` directory, because callers delete it recursively (SEC-10).
 */
function competitionDir(rootPath, id) {
  const competitionsDir = path.join(rootPath, 'competitions');
  return validateStoragePath(
    path.join(competitionsDir, sanitizeFileName(id)),
    competitionsDir,
    { allowRoot: false },
  );
}

/** The empty photo-helper session every new competition starts with. */
function buildEmptySession(name, now) {
  return {
    id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    version: 1,
    createdAt: now,
    updatedAt: now,
    mode: 'track',
    competition_name: name,
    sets: {
      set1: { title: 'SP - TPX', photos: [] },
      set2: { title: 'TPX - FP', photos: [] },
    },
    setsTrack: {
      set1: { title: 'SP - TPX', photos: [] },
      set2: { title: 'TPX - FP', photos: [] },
    },
    setsTurning: {
      set1: { title: '', photos: [] },
      set2: { title: '', photos: [] },
    },
  };
}

/** Ids given to competitions by the apps. Checked where an id comes with a new entry. */
const COMPETITION_ID = /^comp-[A-Za-z0-9-]{1,100}$/;
/** The longest name the forms accept. */
const MAX_NAME_LENGTH = 60;

const isDate = (value) => typeof value === 'string' && value.length < 40 && !Number.isNaN(Date.parse(value));

/**
 * The index entry of an opened competition, made of the fields we know and nothing else.
 * Throws for a value the start page could not show.
 */
function openedEntry(entry) {
  const { id, name, discipline, ulClass, createdAt, lastModified, photoCount } = entry && typeof entry === 'object' ? entry : {};
  if (typeof id !== 'string' || !COMPETITION_ID.test(id)) throw new Error('Invalid competition id');
  if (typeof name !== 'string' || !name.trim() || name.length > MAX_NAME_LENGTH) throw new Error('Invalid competition name');
  // Missing is allowed: the file may not say it, and the start page then asks.
  if (discipline !== undefined && !isDiscipline(discipline)) throw new Error(`Invalid discipline: ${discipline}`);
  if (ulClass !== undefined && !isUlClass(ulClass)) throw new Error(`Invalid class: ${ulClass}`);
  if (!isDate(createdAt) || !isDate(lastModified)) throw new Error('Invalid date');
  if (!Number.isInteger(photoCount) || photoCount < 0) throw new Error('Invalid photo count');
  return { id, name, ...(discipline ? { discipline } : {}), ...(ulClass ? { ulClass } : {}), createdAt, lastModified, photoCount, isActive: true };
}

/** Find a competition in the index; throws when it is not there. */
function requireCompetition(index, id) {
  const target = index.competitions.find((c) => c.id === id);
  if (!target) throw new Error(`Competition not found: ${id}`);
  return target;
}

/**
 * Create the operations.
 *
 * @param {object} deps
 * @param {() => string} deps.getRoot      the photo-sessions directory
 * @param {() => object} deps.readIndex    current index; throws when unreadable
 * @param {(index: object) => void} deps.writeIndex
 */
function createCompetitionLibrary({ getRoot, readIndex, writeIndex }) {
  /** Is the editor's session there? It is written last, so without it nothing is finished. */
  const isWhole = (id) => {
    const session = readJsonFileResult(path.join(competitionDir(getRoot(), id), 'session.json'));
    return session.status !== 'missing' && !(session.reason === 'parse' && session.text === '');
  };

  /**
   * Take one entry out of the index and store it. Returns the id of the competition that
   * is active afterwards, or null. After the active one that is the one worked on last,
   * not the first of the list, which is usually the oldest.
   */
  const dropEntry = (index, id) => {
    index.competitions = index.competitions.filter((c) => c.id !== id);
    if (index.activeCompetitionId === id) {
      const competitionsDir = path.join(getRoot(), 'competitions');
      const [next] = index.competitions
        .map((c) => ({ c, at: lastWorkedOnMs(c, competitionsDir) ?? -Infinity }))
        .sort((a, b) => (a.at === b.at ? 0 : b.at - a.at)) // two unknown dates: Infinity - Infinity is NaN
        .map(({ c }) => c);
      if (next) next.isActive = true;
      index.activeCompetitionId = next ? next.id : null;
    }
    writeIndex(index);
    return index.activeCompetitionId;
  };

  return {
    /**
     * Put a competition the page has opened from a file into the index and make it the
     * active one. The page has written its files; this only lists it, and only when it is
     * finished. Returns its entry.
     */
    addOpened(entry) {
      const added = openedEntry(entry);
      const index = readIndex();
      if (!isWhole(added.id)) throw new Error('The competition is not finished');
      // Listed already when the index was rebuilt from the folders just now.
      index.competitions = index.competitions.filter((c) => c.id !== added.id);
      index.competitions.forEach((c) => { c.isActive = false; });
      index.competitions.push(added);
      index.activeCompetitionId = added.id;
      writeIndex(index);
      return added;
    },

    /**
     * Take a competition out of the index whose opening was given up. Refuses any other
     * one, so that a mistake of the page can never make a real competition disappear.
     * Returns the id that is active afterwards, or null.
     */
    removeUnfinished(id) {
      if (typeof id !== 'string' || !COMPETITION_ID.test(id)) throw new Error('Invalid competition id');
      const note = readJsonFileResult(path.join(getRoot(), OPENING_PROJECTS_FILE));
      const noted = note.status === 'ok' && Array.isArray(note.data?.ids) && note.data.ids.includes(id);
      if (!noted || isWhole(id)) throw new Error('The competition is not one that is being opened');
      const index = readIndex();
      return index.competitions.some((c) => c.id === id) ? dropEntry(index, id) : index.activeCompetitionId;
    },

    /**
     * Create an empty competition and make it the active one.
     *
     * Returns its index entry. If the optional working folder is rejected (UNC,
     * device namespace, length cap, vanished between pick and create) the
     * competition is still created, and `workingDirRejected: true` lets the
     * start page say so instead of the user's pick disappearing silently (round-5
     * follow-up to feedback 2026-05-03).
     *
     * The discipline is stored with the rest in one write. Set by a second call,
     * a failure in between would report an error over a competition that exists,
     * and trying again would make another one. So is the class, which only the
     * ultralight discipline has.
     */
    create(name, workingDir, discipline = 'rally', ulClass = undefined) {
      if (!isDiscipline(discipline)) {
        throw new Error(`Invalid discipline: ${discipline}`);
      }
      // Over the bridge `undefined` can arrive as null.
      if (ulClass != null && !isUlClass(ulClass)) throw new Error(`Invalid class: ${ulClass}`);
      const id = `comp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const now = new Date().toISOString();
      const index = readIndex();

      const compDir = competitionDir(getRoot(), id);
      // Defensive scrub (feedback 2026-05-03): the user expects a brand-new
      // competition to start with zero photos / corridors / markers. The id is
      // freshly generated, so a collision is astronomically unlikely, but a
      // crashed run could have left files behind under the same id. `force`
      // makes this a no-op on a non-existent path.
      fs.rmSync(compDir, { recursive: true, force: true });
      // Empty `photos/` so photo-helper's first save lands in a clean slot grid.
      // `corridors/` is intentionally NOT pre-created: `useCorridorSessionOPFS`
      // initialises it the first time the map is opened for this competition.
      fs.mkdirSync(path.join(compDir, 'photos'), { recursive: true });
      writeJsonFile(path.join(compDir, 'session.json'), buildEmptySession(name, now));

      const metadata = {
        id,
        name,
        discipline,
        ...(discipline === 'ul' && ulClass ? { ulClass } : {}),
        createdAt: now,
        lastModified: now,
        photoCount: 0,
        isActive: true,
      };
      // Same UNC + length validation as `competition-set-working-dir`, so a
      // poisoned path can't ride in via the create call instead of the setter.
      if (typeof workingDir === 'string' && workingDir.trim()) {
        const abs = validateUserDir(workingDir);
        if (abs) metadata.workingDir = abs;
        else metadata.workingDirRejected = true;
      }
      index.competitions.forEach((c) => { c.isActive = false; });
      index.competitions.push(metadata);
      index.activeCompetitionId = id;
      writeIndex(index);
      return metadata;
    },

    /** Change the class of a competition of ultralights. Returns its entry. */
    setUlClass(id, ulClass) {
      if (!isUlClass(ulClass)) throw new Error(`Invalid class: ${ulClass}`);
      const index = readIndex();
      const target = requireCompetition(index, id);
      target.ulClass = ulClass;
      target.lastModified = new Date().toISOString();
      writeIndex(index);
      return target;
    },

    /**
     * Note in the index that a competition was saved with `photoCount` photos on its
     * sheets. Returns false when it is not listed: it was deleted meanwhile, which is
     * no error for an editor that is just closing.
     */
    reportSaved(id, photoCount) {
      if (typeof id !== 'string' || !id) throw new Error('Invalid competition id');
      if (!Number.isInteger(photoCount) || photoCount < 0) throw new Error('Invalid photo count');
      const index = readIndex();
      const target = index.competitions.find((c) => c.id === id);
      if (!target) return false;
      target.photoCount = photoCount;
      target.lastModified = new Date().toISOString();
      writeIndex(index);
      return true;
    },

    /**
     * Rename a competition in the index and, when present, in its session.json,
     * so photo-helper's internal copy stays in sync. Returns the index entry.
     */
    rename(id, name) {
      if (typeof id !== 'string' || !id) throw new Error('Invalid competition id');
      if (typeof name !== 'string') throw new Error('Invalid competition name');
      // Mirror the create form's constraints: non-empty after trim, capped at the
      // same 60 chars the name input enforces (maxlength="60").
      const trimmed = name.trim().slice(0, 60);
      if (!trimmed) throw new Error('Competition name must not be empty');

      const index = readIndex();
      const target = requireCompetition(index, id);
      target.name = trimmed;
      target.lastModified = new Date().toISOString();
      writeIndex(index);

      // Best effort: the index is the source of truth for the displayed name, so
      // a missing or damaged session must not fail the rename. A damaged one is
      // left exactly as it is.
      try {
        const sessionPath = path.join(competitionDir(getRoot(), id), 'session.json');
        const session = readJsonFileResult(sessionPath);
        if (session.status === 'ok' && session.data && typeof session.data === 'object') {
          writeJsonFile(sessionPath, {
            ...session.data,
            competition_name: trimmed,
            updatedAt: new Date().toISOString(),
          });
        } else if (session.status !== 'missing') {
          console.error('competition-rename: session.json is unusable:', session.message);
        }
      } catch (e) {
        console.error('competition-rename: failed to sync session.json name:', e);
      }
      return target;
    },

    /**
     * Delete a competition with its folder. Returns the id of the competition
     * that is active afterwards, or null.
     */
    remove(id) {
      const index = readIndex();
      requireCompetition(index, id);
      fs.rmSync(competitionDir(getRoot(), id), { recursive: true, force: true });

      return dropEntry(index, id);
    },
  };
}

module.exports = { createCompetitionLibrary, requireCompetition };
