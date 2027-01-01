// Which competitions the start page may offer for deletion.
//
// WHY this is a copy: the rule's home is `frontend/competitions/src/cleanup.ts`,
// used by the web apps. The main process is plain CommonJS that is packaged
// without a build step (and without `../competitions`), so it cannot load that
// TypeScript. `__tests__/cleanupCandidates.test.js` runs both implementations
// against one decision table; change them together.

const fs = require('fs');
const path = require('path');
const { sanitizeFileName } = require('./pathValidation');

const MAX_AGE_DAYS = 30;
const MAX_COMPETITIONS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When a competition was last changed, in epoch ms, or `null` if unknown.
 * Falls back to the creation date; a competition of unknown age is never
 * offered for deletion.
 */
function lastChangeMs(competition) {
  const changed = Date.parse(competition.lastModified);
  if (!Number.isNaN(changed)) return changed;
  const created = Date.parse(competition.createdAt);
  return Number.isNaN(created) ? null : created;
}

/**
 * Pick the competitions to suggest for deletion, longest-untouched first.
 * Age counts from the LAST CHANGE and the active competition is never
 * returned, although it does count towards the limit. `changedAt` (epoch ms) is
 * the last change to show: the entry's own `lastModified` may be unreadable.
 *
 * @returns {Array<{competition: object, changedAt: number, reason: 'age'|'excess', daysOld?: number}>}
 */
function detectCleanupCandidates(index, options = {}) {
  const { now = Date.now(), maxAgeDays = MAX_AGE_DAYS, maxCount = MAX_COMPETITIONS } = options;
  const deletable = index.competitions
    .filter((competition) => competition.id !== index.activeCompetitionId)
    .map((competition) => ({ competition, changedAt: lastChangeMs(competition) }))
    .filter((c) => c.changedAt !== null)
    .sort((a, b) => a.changedAt - b.changedAt);
  const excessCount = Math.max(0, index.competitions.length - maxCount);

  return deletable.flatMap(({ competition, changedAt }, position) => {
    const ageMs = now - changedAt;
    if (ageMs > maxAgeDays * DAY_MS) {
      return [{ competition, changedAt, reason: 'age', daysOld: Math.floor(ageMs / DAY_MS) }];
    }
    return position < excessCount ? [{ competition, changedAt, reason: 'excess' }] : [];
  });
}

/** A file Map Corridors keeps for a competition. */
const mapFile = (competitionsDir, id, name) =>
  path.join(competitionsDir, sanitizeFileName(id), 'corridors', name);

/** When the route was last saved, from the text of its file; NaN when it does not say. */
const routeChangedMs = (text) => Date.parse(JSON.parse(text).updatedAt);

/**
 * When a variant of the course was last saved, from the text of their file; NaN when it
 * does not say. Saving one does not touch the file of the route.
 */
const variantsChangedMs = (text) => {
  const { variants } = JSON.parse(text);
  return (Array.isArray(variants) ? variants : [])
    .map((variant) => Date.parse(String(variant?.savedAt)))
    .reduce(laterOf, NaN);
};

/** The later of two times in epoch ms; NaN stands for an unknown one and loses. */
const laterOf = (a, b) => (Number.isNaN(a) || b > a ? b : a);

/** The files that tell when somebody worked on the course, and how each of them does. */
const DATED_FILES = [['session.json', routeChangedMs], ['variants.json', variantsChangedMs]];

/**
 * When a competition was last WORKED ON, in epoch ms, or `null` if unknown: the
 * newest of the index, the route and its variants, as in `withFactsFromDisk`. Synchronous, for
 * the callers that change the index: a read-modify-write of the index must not be
 * interrupted (see `sampleCompetition.js`).
 */
function lastWorkedOnMs(competition, competitionsDir) {
  const route = DATED_FILES.map(([name, changedMs]) => {
    try {
      return changedMs(fs.readFileSync(mapFile(competitionsDir, competition.id, name), 'utf8'));
    } catch {
      return NaN; // Never opened in Map Corridors, or unreadable: the others decide.
    }
  }).reduce(laterOf);
  const indexed = lastChangeMs(competition);
  if (Number.isNaN(route)) return indexed;
  return indexed === null ? route : Math.max(indexed, route);
}

/**
 * Correct one index entry from its folder: Map Corridors saves the route
 * without touching the index, and the index counts only the photos placed in
 * the editor grid. Whatever cannot be read keeps the index value; `photosRead`
 * says whether that happened to the number of photos, so that nobody is shown a
 * "0" that was never counted (2026-12-29).
 *
 * @returns a corrected copy of `competition`.
 */
async function withFactsFromDisk(competition, competitionsDir) {
  return (await readFacts(competition, competitionsDir)).competition;
}

/**
 * `withFactsFromDisk`, and `isDated`: false when the map or the variants are there and could not be read (a
 * file locked by another program), so the last change may be newer than the one given.
 */
async function readFacts(competition, competitionsDir) {
  // Same directory naming as the create / delete handlers in main.js.
  const dir = path.join(competitionsDir, sanitizeFileName(competition.id));

  let isDated = true;
  const routeChangedAt = (await Promise.all(DATED_FILES.map(([name, changedMs]) => fs.promises
    .readFile(mapFile(competitionsDir, competition.id, name), 'utf8')
    .then(changedMs)
    .catch((error) => {
      if (error.code !== 'ENOENT') isDated = false; // otherwise never opened in Map Corridors
      return NaN;
    })))).reduce(laterOf);
  // `photos/` also holds the `thumbs/` directory, which is not a photo.
  const counted = await fs.promises
    .readdir(path.join(dir, 'photos'), { withFileTypes: true })
    .then((entries) => entries.filter((e) => !e.isDirectory()).length)
    .catch(() => null);

  const indexChangedAt = lastChangeMs(competition);
  const routeIsNewer =
    !Number.isNaN(routeChangedAt) && (indexChangedAt === null || routeChangedAt > indexChangedAt);
  return {
    competition: {
      ...competition,
      photoCount: counted ?? competition.photoCount,
      photosRead: counted !== null,
      lastModified: routeIsNewer ? new Date(routeChangedAt).toISOString() : competition.lastModified,
    },
    isDated,
  };
}

/**
 * `detectCleanupCandidates` with every entry first corrected from disk.
 * The disk can only make a competition look newer, so an empty first pass is
 * final and an ordinary start of the start page reads nothing extra. One whose last
 * change could not be found out is not offered; it still counts towards the limit.
 */
async function findCleanupCandidates(index, competitionsDir, options) {
  if (detectCleanupCandidates(index, options).length === 0) return [];
  const facts = await Promise.all(index.competitions.map((c) => readFacts(c, competitionsDir)));
  const undated = new Set(facts.filter((f) => !f.isDated).map((f) => f.competition.id));
  return detectCleanupCandidates({ ...index, competitions: facts.map((f) => f.competition) }, options)
    .filter((c) => !undated.has(c.competition.id));
}

module.exports = { detectCleanupCandidates, findCleanupCandidates, lastWorkedOnMs, withFactsFromDisk };
