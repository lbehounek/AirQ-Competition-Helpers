// The ONE decision table for "which competitions may be offered for deletion".
//
// WHY a shared table: the rule exists twice on purpose. The web apps use the
// TypeScript in `src/cleanup.ts`; the Electron main process is plain CommonJS
// that ships without a build step, so it carries `desktop/lib/cleanupCandidates.js`.
// Both test suites run every case below, so a change to one copy that is not
// made in the other fails (ARC-N08: the copies had silently drifted apart).

const DAY_MS = 24 * 60 * 60 * 1000;

export const NOW_MS = Date.parse('2026-12-23T12:00:00.000Z');

/** ISO timestamp `days` days before NOW_MS. */
export const daysAgo = (days) => new Date(NOW_MS - days * DAY_MS).toISOString();

/** One index entry; `created` and `changed` are ages in days. */
export const entry = (id, created, changed, overrides = {}) => ({
  id,
  name: `Competition ${id}`,
  createdAt: daysAgo(created),
  lastModified: daysAgo(changed),
  photoCount: 3,
  isActive: false,
  ...overrides,
});

const index = (competitions, activeCompetitionId = null) => ({
  competitions,
  activeCompetitionId,
  version: 1,
});

/** `n` entries `c0..c(n-1)`, created together, changed 0..n-1 days ago. */
const series = (n) => Array.from({ length: n }, (_, i) => entry(`c${i}`, 20, i));

/** `expected` is `[id, reason, daysOld]` in the order the rule must return. */
export const CLEANUP_CASES = [
  {
    name: 'offers a competition nobody changed for more than 30 days',
    index: index([entry('stale', 45, 31), entry('fresh', 5, 5)]),
    expected: [['stale', 'age', 31]],
  },
  {
    name: 'keeps a competition created long ago but changed yesterday',
    index: index([entry('prepared-early', 45, 1)]),
    expected: [],
  },
  {
    name: 'never offers the active competition, however old',
    index: index([entry('open', 90, 90), entry('stale', 90, 60)], 'open'),
    expected: [['stale', 'age', 60]],
  },
  {
    name: 'offers nothing when only the active competition is old',
    index: index([entry('open', 90, 90)], 'open'),
    expected: [],
  },
  {
    name: 'does not offer a competition changed exactly 30 days ago',
    index: index([entry('edge', 60, 30)]),
    expected: [],
  },
  {
    name: 'over the limit, offers the ones left alone the longest',
    index: index(series(12)),
    expected: [['c11', 'excess', undefined], ['c10', 'excess', undefined]],
  },
  {
    name: 'over the limit, skips the active one and takes the next oldest',
    index: index(series(12), 'c11'),
    expected: [['c10', 'excess', undefined], ['c9', 'excess', undefined]],
  },
  {
    name: 'offers a competition that is both old and over the limit once',
    index: index([...series(10), entry('old', 80, 70)]),
    expected: [['old', 'age', 70]],
  },
  {
    name: 'falls back to the creation date when the last change is unreadable',
    index: index([entry('legacy', 50, 0, { lastModified: undefined })]),
    expected: [['legacy', 'age', 50]],
  },
  {
    name: 'never offers a competition whose age cannot be told',
    index: index([
      ...series(10),
      entry('broken', 0, 0, { createdAt: 'nonsense', lastModified: 'nonsense' }),
    ]),
    expected: [['c9', 'excess', undefined]],
  },
  { name: 'handles an empty index', index: index([]), expected: [] },
];

/** Reduce rule output to the `[id, reason, daysOld]` rows used in `expected`. */
export const summarize = (candidates) =>
  candidates.map((c) => [c.competition.id, c.reason, c.daysOld]);
