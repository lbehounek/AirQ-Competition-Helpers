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
  return {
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
     * and trying again would make another one.
     */
    create(name, workingDir, discipline = 'rally') {
      if (discipline !== 'precision' && discipline !== 'rally') {
        throw new Error(`Invalid discipline: ${discipline}`);
      }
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
     * that is active afterwards, or null. After the active one is deleted that is
     * the one worked on last, not the first of the list, which is usually the oldest.
     */
    remove(id) {
      const index = readIndex();
      requireCompetition(index, id);
      fs.rmSync(competitionDir(getRoot(), id), { recursive: true, force: true });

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
    },
  };
}

module.exports = { createCompetitionLibrary, requireCompetition };
