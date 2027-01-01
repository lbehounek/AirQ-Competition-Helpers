// Which competitions may be offered for deletion, and how a confirmed bulk
// delete runs. Used by the start page and the photo editor. The Electron main
// process cannot load TypeScript without a build step, so it carries a copy in
// `desktop/lib/cleanupCandidates.js`; both are pinned to the same decision
// table, `__tests__/fixtures/cleanupCases.mjs`. Change them together.

import type { CleanupCandidate, CleanupOutcome, CompetitionMetadata, CompetitionsIndex } from './types';
import type { JsonReadResult } from './indexStore';
import { laterOf, VARIANTS_FILE, variantsChangedMs } from './corridorsContent';
import { MAX_AGE_DAYS, MAX_COMPETITIONS } from './constants';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DetectCleanupOptions {
  now?: number;
  maxAgeDays?: number;
  maxCount?: number;
}

/**
 * When a competition was last changed, in epoch ms, or `null` if unknown.
 *
 * Falls back to the creation date for entries whose `lastModified` is missing
 * or unparseable (the index is read back from disk, so it can be either).
 * `null` means "age unknown", and such a competition is never offered: we do
 * not suggest deleting something we cannot date.
 */
export function lastChangeMs(competition: CompetitionMetadata): number | null {
  const changed = Date.parse(competition.lastModified);
  if (!Number.isNaN(changed)) return changed;
  const created = Date.parse(competition.createdAt);
  return Number.isNaN(created) ? null : created;
}

/**
 * Pick the competitions to suggest for deletion, longest-untouched first.
 *
 * "Old" is measured from the LAST CHANGE, not from creation: organizers set an
 * event up weeks ahead and keep working on it, so its creation date says
 * nothing about whether it is still needed. The active competition is never
 * returned, which also means callers can trust the length of the result for
 * their banner text.
 *
 * @returns one entry per competition: `reason: 'age'` (with `daysOld`, days
 *   since the last change) for those past the age limit, then `'excess'` for
 *   the longest-untouched ones above the count limit.
 */
export function detectCleanupCandidates(
  index: CompetitionsIndex,
  options?: DetectCleanupOptions,
): CleanupCandidate[] {
  const now = options?.now ?? Date.now();
  const maxAgeDays = options?.maxAgeDays ?? MAX_AGE_DAYS;
  const maxCount = options?.maxCount ?? MAX_COMPETITIONS;

  // The active competition still counts towards the limit below; it just is
  // not a possible answer, so the next-oldest one is offered in its place.
  const deletable = index.competitions
    .filter((competition) => competition.id !== index.activeCompetitionId)
    .map((competition) => ({ competition, changedAt: lastChangeMs(competition) }))
    .filter((c): c is { competition: CompetitionMetadata; changedAt: number } => c.changedAt !== null)
    .sort((a, b) => a.changedAt - b.changedAt);

  const excessCount = Math.max(0, index.competitions.length - maxCount);

  // `deletable` is sorted oldest first, so the excess is its first
  // `excessCount` entries and the too-old ones are a prefix as well.
  return deletable.flatMap(({ competition, changedAt }, position): CleanupCandidate[] => {
    const ageMs = now - changedAt;
    if (ageMs > maxAgeDays * DAY_MS) {
      return [{ competition, changedAt, reason: 'age', daysOld: Math.floor(ageMs / DAY_MS) }];
    }
    return position < excessCount ? [{ competition, changedAt, reason: 'excess' }] : [];
  });
}

/**
 * The three storage calls needed to look inside a competition directory.
 * Structural, so this package needs no dependency on `@airq/shared-storage`;
 * its `StorageInterface` satisfies it.
 */
export interface CompetitionReader<Dir> {
  getDirectoryHandle(parent: Dir, name: string, options?: { create?: boolean }): Promise<Dir>;
  readJSONResult<T>(dir: Dir, name: string): Promise<JsonReadResult<T>>;
  listDirectory(dir: Dir): Promise<Array<{ name: string; isDirectory: boolean }>>;
}

/**
 * Correct one index entry with what is really on disk.
 *
 * The index alone would mislead a delete dialog twice: Map Corridors saves the
 * route to `corridors/session.json` and its variants to `variants.json` beside
 * it without touching the index, so a route edited yesterday can look untouched for months; and `photoCount` covers only
 * the photos placed in the editor grid, so a competition full of map photos
 * can read "0 photos". Anything that cannot be read keeps the index value (a
 * competition that was never opened in Map Corridors has no such folder), and
 * `photosRead` says whether that happened to the number of photos: a "0" nobody
 * counted, next to a Delete button, would be a lie (2026-12-29).
 *
 * @returns a copy of `competition`; the index itself is not modified.
 */
export async function withFactsFromDisk<Dir>(
  competition: CompetitionMetadata,
  storage: CompetitionReader<Dir>,
  competitionsDir: Dir,
): Promise<CompetitionMetadata> {
  return (await readFacts(competition, storage, competitionsDir)).competition;
}

/**
 * `withFactsFromDisk`, and `isDated`: false when the map or the variants are there and could not be read, so
 * the last change may be newer than the one given. A swap of the file by another tab is
 * enough for that, and the competition being worked on would be offered for deletion with
 * the old date of the list (2026-12-31).
 */
async function readFacts<Dir>(
  competition: CompetitionMetadata,
  storage: CompetitionReader<Dir>,
  competitionsDir: Dir,
): Promise<{ competition: CompetitionMetadata; isDated: boolean }> {
  const openSubdir = async (name: string): Promise<Dir> =>
    storage.getDirectoryHandle(
      await storage.getDirectoryHandle(competitionsDir, competition.id, { create: false }),
      name,
      { create: false },
    );

  let routeChangedAt = NaN;
  let isDated = true;
  try {
    const corridors = await openSubdir('corridors');
    const route = await storage.readJSONResult<{ updatedAt?: unknown } | null>(corridors, 'session.json');
    const variants = await storage.readJSONResult<unknown>(corridors, VARIANTS_FILE);
    routeChangedAt = laterOf(
      route.status === 'ok' ? Date.parse(String(route.data?.updatedAt)) : NaN,
      variants.status === 'ok' ? variantsChangedMs(variants.data) : NaN,
    );
    // A file with just `null` tells no more than a damaged one; Windows sees it the same way.
    isDated = [route, variants].every((read) => read.status === 'missing' || (read.status === 'ok' && read.data !== null));
  } catch (e) {
    // Without the folder the competition was never opened on the map.
    isDated = (e as { name?: string } | null)?.name === 'NotFoundError';
  }
  // `photos/` also holds the `thumbs/` directory, which is not a photo.
  const counted: number | null = await openSubdir('photos')
    .then((dir) => storage.listDirectory(dir))
    .then((entries) => entries.filter((e) => !e.isDirectory).length, () => null);

  const indexChangedAt = lastChangeMs(competition);
  const routeIsNewer = !Number.isNaN(routeChangedAt) && (indexChangedAt === null || routeChangedAt > indexChangedAt);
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
 * `detectCleanupCandidates` with every entry first corrected from disk (see
 * `withFactsFromDisk`). This is what a UI should call. One whose last change could not be
 * found out is not offered; it still counts towards the limit.
 *
 * @returns the candidates, carrying the corrected last change and photo count.
 */
export async function findCleanupCandidates<Dir>(
  index: CompetitionsIndex,
  storage: CompetitionReader<Dir>,
  competitionsDir: Dir,
  options?: DetectCleanupOptions,
): Promise<CleanupCandidate[]> {
  // The disk can only make a competition look NEWER, never older, so an empty
  // first pass is final and the common start-up costs no extra reads.
  if (detectCleanupCandidates(index, options).length === 0) return [];

  const facts = await Promise.all(index.competitions.map((c) => readFacts(c, storage, competitionsDir)));
  const undated = new Set(facts.filter((f) => !f.isDated).map((f) => f.competition.id));
  return detectCleanupCandidates({ ...index, competitions: facts.map((f) => f.competition) }, options)
    .filter((c) => !undated.has(c.competition.id));
}

/**
 * Whether a competition the user confirmed may still be deleted.
 *
 * The confirmation is about what the dialog showed, and that list is as old as
 * the dialog. Another tab may since have opened the competition, edited it, or
 * made it no longer a candidate. `index` must therefore be read just before
 * the delete. An OLDER last change is fine: a first attempt that failed half
 * way may have removed the route file the listed date came from.
 *
 * @returns `false` when it must be spared.
 */
export async function isStillCandidate<Dir>(
  listed: CleanupCandidate,
  index: CompetitionsIndex,
  storage: CompetitionReader<Dir>,
  competitionsDir: Dir,
): Promise<boolean> {
  const current = (await findCleanupCandidates(index, storage, competitionsDir))
    .find((c) => c.competition.id === listed.competition.id);
  if (!current) return false;
  const [shownAt, changedAt] = [lastChangeMs(listed.competition), lastChangeMs(current.competition)];
  return shownAt !== null && changedAt !== null && changedAt <= shownAt;
}

/**
 * Thrown by a `deleteOne` callback that refuses to delete, because
 * `isStillCandidate` said no. Told apart from a real failure: pressing "delete"
 * again compares with the same old list and would be refused every time.
 */
export class CandidateSparedError extends Error {
  constructor(id: string) {
    super(`Competition ${id} is in use or changed since it was listed`);
    this.name = 'CandidateSparedError';
  }
}

/**
 * Delete confirmed candidates one after another.
 *
 * Sequential because every delete rewrites the same index file. One failure
 * must not abandon the rest, so it is logged and collected instead of thrown.
 *
 * @param onProgress called before each delete with its 1-based position.
 * @returns the candidates that were NOT deleted, split by whether a retry helps.
 */
export async function deleteCandidates(
  candidates: CleanupCandidate[],
  deleteOne: (candidate: CleanupCandidate) => Promise<unknown>,
  onProgress?: (candidate: CleanupCandidate, position: number) => void,
): Promise<CleanupOutcome> {
  const outcome: CleanupOutcome = { failed: [], spared: [] };
  for (const [i, candidate] of candidates.entries()) {
    onProgress?.(candidate, i + 1);
    try {
      await deleteOne(candidate);
    } catch (error) {
      if (error instanceof CandidateSparedError) {
        outcome.spared.push(candidate);
        continue;
      }
      console.error('Cleanup failed for', candidate.competition.id, error);
      outcome.failed.push(candidate);
    }
  }
  return outcome;
}
