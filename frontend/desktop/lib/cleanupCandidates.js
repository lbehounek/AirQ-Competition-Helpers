// Which competitions the launcher may offer for deletion.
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

/**
 * Correct one index entry from its folder: Map Corridors saves the route
 * without touching the index, and the index counts only the photos placed in
 * the editor grid. Whatever cannot be read keeps the index value.
 *
 * @returns a corrected copy of `competition`.
 */
async function withFactsFromDisk(competition, competitionsDir) {
  // Same directory naming as the create / delete handlers in main.js.
  const dir = path.join(competitionsDir, sanitizeFileName(competition.id));

  const routeChangedAt = await fs.promises
    .readFile(path.join(dir, 'corridors', 'session.json'), 'utf8')
    .then((text) => Date.parse(JSON.parse(text).updatedAt))
    .catch(() => NaN); // never opened in Map Corridors, or unreadable
  // `photos/` also holds the `thumbs/` directory, which is not a photo.
  const photoCount = await fs.promises
    .readdir(path.join(dir, 'photos'), { withFileTypes: true })
    .then((entries) => entries.filter((e) => !e.isDirectory()).length)
    .catch(() => competition.photoCount);

  const indexChangedAt = lastChangeMs(competition);
  const routeIsNewer =
    !Number.isNaN(routeChangedAt) && (indexChangedAt === null || routeChangedAt > indexChangedAt);
  return {
    ...competition,
    photoCount,
    lastModified: routeIsNewer ? new Date(routeChangedAt).toISOString() : competition.lastModified,
  };
}

/**
 * `detectCleanupCandidates` with every entry first corrected from disk.
 * The disk can only make a competition look newer, so an empty first pass is
 * final and an ordinary start of the launcher reads nothing extra.
 */
async function findCleanupCandidates(index, competitionsDir, options) {
  if (detectCleanupCandidates(index, options).length === 0) return [];
  const competitions = await Promise.all(
    index.competitions.map((c) => withFactsFromDisk(c, competitionsDir)),
  );
  return detectCleanupCandidates({ ...index, competitions }, options);
}

module.exports = { detectCleanupCandidates, findCleanupCandidates };
