/**
 * Boot-time discipline resolution for the editor.
 *
 * The discipline decides NUMBERED vs LETTERED photo labels and whether a
 * second answer sheet is printed — it changes the printed deliverable, so
 * getting it wrong is a real-world failure, not a cosmetic one.
 *
 * ORDER: the list of competitions (`competitions-index.json`), the address, the map's
 * session, rally. The list comes first since 2026-12-30: it is what the start page
 * changes, and an address can be older than the last change, for example a bookmark or
 * the page behind the Back button. Not every competition has a record there. The Windows
 * app does not read the list here: its main process puts the discipline into the
 * address from the same list each time it opens the editor.
 *
 * SOURCE OF TRUTH for the last fallback: map-corridors' per-competition session,
 * `competitions/{id}/corridors/session.json` -> `.discipline`. That is where
 * the rally/precision toggle already persists (see map-corridors'
 * `useCorridorSessionOPFS.setDiscipline`), so this adds NO new persistence
 * layer — the editor simply reads the record the map app already owns.
 * photo-helper's own `competitions/{id}/session.json` carries no discipline.
 *
 * WHAT ELSE RELIES ON IT: `isSurelyPrecision` in `useCompetitionSystem` accepts the
 * value read here as evidence when it returns photos from precision's set 2 to the
 * tray and the list records no discipline.
 *
 * WHY THIS RUNS BEFORE REACT MOUNTS (from `main.tsx`) rather than inside a
 * hook: every consumer reads the discipline once at mount —
 * `LabelingProvider` in a `useState` initializer, `AppApi` in a `useMemo`
 * with an empty dep array, and `useCompetitionSystem` in
 * `migrateLegacyPrecisionTitles`, which WRITES the migrated track-set
 * titles back to disk. Resolving asynchronously after mount would relabel a
 * grid the user is already looking at AND could persist rally titles into a
 * precision competition before the correction arrived. A boot gate keeps
 * every consumer synchronous, consistent, and correct on the first frame.
 */
import { initStorage, type SafeReadStorage, type StorageInterface } from '@airq/shared-storage';
import { isWindowsApp } from '@airq/shared-platform';
import { isDiscipline, isNewerDiscipline, parseDisciplineFromSearch, type Discipline } from '@airq/shared-discipline';
// By path, not as `@airq/competitions`: see TECH_DEBT #22.
import { findCompetition } from '../../../competitions/src/indexStore';
import { competitionToOpen, NEW_COMPETITION } from './competitionToOpen';

/** Where map-corridors keeps its per-competition session, relative to `competitions/{id}/`. */
const CORRIDORS_DIR = 'corridors';
const CORRIDORS_SESSION_FILE = 'session.json';

/**
 * Read the discipline map-corridors persisted for `competitionId`.
 * Returns `Discipline | null`; `null` means "we do not know", which the
 * caller turns into the historical rally default. Every failure mode
 * collapses to `null` on purpose:
 *   - no corridors session yet (the user never opened the map app for this
 *     competition) -> `getDirectoryHandle({create:false})` rejects
 *   - OPFS unavailable / private browsing -> `initStorage` rejects
 *   - corrupt or hand-edited value -> fails the shared `isDiscipline`
 *     allowlist (stricter than map-corridors' own load path, which casts)
 *
 * `storage` is injectable so tests can drive it without mocking the module
 * graph — same dependency-injection shape as `syncMapPicksOnce`.
 */
export async function readPersistedDiscipline(
  competitionId: string,
  storage?: StorageInterface,
): Promise<Discipline | null> {
  try {
    // `initStorage`, not `getStorage`: at boot nothing has initialized the
    // singleton yet and `getStorage` throws in that state. `initStorage` is
    // idempotent and is what competitionService uses moments later anyway.
    const store = storage ?? (await initStorage());
    const handles = await store.init();
    // `create: false` on every hop — a read-only boot probe must never
    // materialise directories for a competition that may not exist.
    const competitionsDir = await store.getDirectoryHandle(handles.root, 'competitions', { create: false });
    const compDir = await store.getDirectoryHandle(competitionsDir, competitionId, { create: false });
    const corridorsDir = await store.getDirectoryHandle(compDir, CORRIDORS_DIR, { create: false });
    const session = await store.readJSON<Record<string, unknown>>(corridorsDir, CORRIDORS_SESSION_FILE);
    const raw = session?.discipline;
    return isDiscipline(raw) ? raw : null;
  } catch {
    // A missing directory is the common, expected case (competition created
    // in the editor and never opened on the map). Deliberately silent: this
    // runs on every editor boot, so logging here would cry wolf constantly.
    return null;
  }
}

/**
 * What the list of competitions records as the discipline of `competitionId`, as it is on the
 * disk and unchecked; `undefined` when it records none or cannot be read. Never rejects and
 * never writes; repairing the list is up to the start page.
 */
async function readRecorded(competitionId: string, storage?: SafeReadStorage): Promise<unknown> {
  try {
    const store = storage ?? (await initStorage());
    const { root } = await store.init();
    return (await findCompetition(store, root, competitionId))?.discipline;
  } catch {
    return undefined; // The editor has its own screen for a storage that does not open.
  }
}

/** The discipline to start with, or that a later version of the app set one this version does not know. */
export type BootDiscipline = Discipline | null | 'newer-version';

/**
 * Full boot resolution. The list of competitions wins (on the web), then the URL when
 * present and valid; otherwise fall back to the persisted map-corridors session;
 * otherwise return `null` and let `resolveDiscipline` apply the single rally default.
 *
 * Note the invalid-value path: `parseDisciplineFromSearch` still
 * `console.error`s a bad `?discipline=Precision` (that QA signal is
 * preserved) and returns null, after which we consult the persisted session
 * — strictly better than the previous silent rally.
 *
 * An address without a competition (a shortened bookmark) opens the active one, so its
 * discipline is looked up too. It used to open a precision competition by the rules of
 * rally (2026-12-30).
 */
export async function resolveBootDiscipline(
  search: string,
  storage?: SafeReadStorage,
): Promise<Discipline | null> {
  const found = await resolveBoot(search, storage);
  return found === 'newer-version' ? null : found;
}

/**
 * The same, and it also says when the competition must not be opened at all: its discipline
 * was set by a later version of the app. The editor used to fall to rally then, with letters
 * on the photos, and its first save wrote the sheet titles of a rally into the competition.
 * On the web the list decides; in the Windows app the address, which is made from its list.
 */
export async function resolveBoot(search: string, storage?: SafeReadStorage): Promise<BootDiscipline> {
  // On Windows the main process always names the competition, so nothing is read for it here.
  const opened = isWindowsApp()
    ? new URLSearchParams(search).get('competitionId')
    : await competitionToOpen(search, storage);
  const competitionId = opened === NEW_COMPETITION ? null : opened;
  const recorded = competitionId && !isWindowsApp() ? await readRecorded(competitionId, storage) : undefined;
  if (isDiscipline(recorded)) return recorded;
  if (isNewerDiscipline(recorded)) return 'newer-version';

  // On Windows with a valid param: zero storage I/O, zero added boot latency.
  const fromUrl = parseDisciplineFromSearch(search);
  if (fromUrl) return fromUrl;
  // Only with a competition: a bare address with a mistyped discipline opens nothing of a newer version.
  if (competitionId && isNewerDiscipline(new URLSearchParams(search).get('discipline'))) return 'newer-version';

  // The editor is about to create its first competition: nothing to look up, and no
  // competition whose discipline we could get wrong.
  if (!competitionId) return null;

  return readPersistedDiscipline(competitionId, storage);
}
