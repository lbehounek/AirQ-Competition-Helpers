/**
 * Competition versioning service for storage
 * Manages multiple competitions with photo isolation
 * Works with both OPFS (web) and native filesystem (Electron)
 */

import type {
  Competition,
  CompetitionMetadata,
  CompetitionsIndex,
  CleanupCandidate,
  CleanupOutcome,
  StorageStats
} from '../types/competition';
import type { ApiPhoto, ApiPhotoSession, ApiPhotoSet, CandidatePool } from '../types/api';
import {
  // Only `initStorage` — the service caches the returned instance on
  // `this.storage` and reads it from there; it never calls `getStorage()`.
  initStorage,
  createSerialQueue,
  type SerialQueue,
  type SafeReadStorage,
  type DirectoryHandle,
  type StorageHandles,
  wasCompetitionDeleted,
  withSessionLock,
} from '@airq/shared-storage';
import { PM_PHOTO_ID_PREFIX } from '@airq/shared-handoff';
import { photosKeptForMap } from './mapPhotoFiles';
// By path, not as `@airq/competitions`: declaring the workspace dependency
// means changing pnpm-lock.yaml (docs/TECH_DEBT.md #22).
import {
  CandidateSparedError,
  deleteCandidates,
  findCleanupCandidates,
  isStillCandidate,
  withFactsFromDisk,
} from '../../../competitions/src/cleanup';

const COMPETITIONS_INDEX_FILE = 'competitions-index.json';

/**
 * How stale `competitions-index.json`'s `lastModified` may get before a save
 * rewrites it anyway.
 *
 * WHY: the index carries only `name` / `lastModified` / `photoCount`. A canvas
 * edit (brightness, zoom, circle radius — the entire slider hot path) changes
 * NONE of them, so the read-modify-write of a second whole file on every save
 * was pure overhead. Name and photoCount changes still write immediately; only
 * `lastModified` is allowed to lag, by at most this long, and
 * `flushPendingWrites()` catches it up at every navigation choke point.
 */
const INDEX_REFRESH_MS = 10_000;

/**
 * The `{ set1, set2 }` pair shape. `ApiPhotoSession` spells it out inline
 * three times (`sets`, `setsTrack`, `setsTurning`); naming it here lets the
 * URL-stripping / photo-collecting / blob-loading helpers below be written
 * once and still be honest about what they take.
 */
type ModeSets = { set1: ApiPhotoSet; set2: ApiPhotoSet };

/** A photo whose image bytes could not be written, named so the user can find it. */
export interface UnsavedPhoto {
  id: string;
  filename: string;
}

/**
 * Every photo entry a session holds: the active sheets, BOTH mode buckets and
 * the candidate tray. One photo can appear several times (the active sheets are
 * mirrored in their bucket). Tolerates the missing containers of old records.
 */
const allSessionPhotos = (session: ApiPhotoSession): ApiPhoto[] => {
  const collect = (sets?: ModeSets): ApiPhoto[] =>
    sets ? [...(sets.set1?.photos || []), ...(sets.set2?.photos || [])] : [];
  return [
    ...collect(session.sets),
    ...collect(session.setsTrack),
    ...collect(session.setsTurning),
    ...(session.candidates?.photos || []),
  ];
};

/**
 * Narrow `unknown` to an indexable object, or `undefined`.
 *
 * Used only for `session.json` files read back off disk during index rebuild
 * (`rebuildIndexFromDirs`). Those are genuinely untrusted: they may predate
 * any current field, or be half-written by a save that was interrupted by a
 * tab close. Arrays pass the `typeof` check too, which is harmless — every
 * property we go on to read is simply absent on an array.
 */
const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;

/** Narrow `unknown` to a string, or `undefined` if it is anything else. */
const asString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/**
 * Photo count of one persisted set, tolerating a missing set, a missing
 * `photos` key, or a `photos` value that is not an array.
 */
const countPersistedPhotos = (set: unknown): number => {
  const photos = asRecord(set)?.photos;
  return Array.isArray(photos) ? photos.length : 0;
};

/**
 * Persistence for competitions, over OPFS (web) or the native filesystem
 * (Electron) — both behind `SafeReadStorage`.
 *
 * WRITE-PATH INVARIANTS (see docs/PERSISTENCE.md). Every writer of
 * `session.json` or `competitions-index.json` in this renderer goes through
 * ONE FIFO `writeQueue`, because `SafeReadStorage.writeJSON` promises no
 * ordering across overlapping calls and both files are whole-file snapshots.
 *
 *  1. PUBLIC mutators enqueue exactly once.
 *  2. PRIVATE helpers (`getCompetitionsIndex`, `saveCompetitionsIndex`,
 *     `writeSessionNow`, `writeIndexEntryNow`, `refreshIndexEntryIfNeeded`)
 *     NEVER enqueue. Re-entering the queue from inside a queued task
 *     deadlocks silently — the inner task waits on a tail that only completes
 *     when the outer one returns.
 *  3. Publish-before-enqueue: `updateCompetition` records the owed payload
 *     synchronously, before its first `await`, so a caller firing during
 *     `pagehide` has its snapshot registered even if the write never lands.
 *  4. Photo bytes are IMMUTABLE per id: written once, when the photo is new,
 *     and never again. On the web a `blob:` URL of a stored photo points at the
 *     live OPFS file, and rewriting that file kills the URL (PAR-PH-N01).
 *  5. Bytes go to disk BEFORE the `session.json` that names them, and a photo
 *     whose bytes failed is left out of it: a reference on disk always has a
 *     picture behind it (LPH-02).
 */
export class CompetitionService {
  private storage: SafeReadStorage | null = null;
  private handles: StorageHandles | null = null;
  private competitionsDir: DirectoryHandle | null = null;

  /**
   * The one FIFO shared by every writer of `session.json` and
   * `competitions-index.json`. Serializes; coalescing is this class's own
   * policy, implemented with the three maps below.
   */
  private readonly writeQueue: SerialQueue = createSerialQueue();

  /**
   * Newest payload still owed per competition id, published BEFORE the task is
   * enqueued. A burst of N saves therefore collapses to ONE write of the last
   * snapshot: the first task drains the entry, the rest find it gone and
   * no-op.
   */
  private pendingSessionWrites = new Map<string, { competition: Competition }>();

  /**
   * Photo ids whose bytes are known to be on disk, per competition: written by
   * this service or read back from storage. What decides whether a photo still
   * needs writing, so it can depend neither on which edit triggers the save nor
   * on a caller remembering to ask (LPH-N03, LPH-N11).
   */
  private storedPhotoIds = new Map<string, Set<string>>();

  /**
   * Photos whose bytes failed in the LAST write of each competition. Kept here,
   * not only returned, because a coalesced caller that finds nothing left to
   * write still has to learn that the write done on its behalf was incomplete.
   */
  private unsavedPhotos = new Map<string, UnsavedPhoto[]>();

  /**
   * What THIS service last wrote into the index for an id. Drives the
   * "does the index actually need rewriting?" decision without reading the
   * file back on every save.
   */
  private indexTouch = new Map<string, { photoCount: number; writtenAt: number }>();

  /** Ids whose index `lastModified` was skipped and is still owed. */
  private indexDirty = new Set<string>();

  async initialize(): Promise<void> {
    this.storage = await initStorage();
    this.handles = await this.storage.init();
    this.competitionsDir = await this.storage.getDirectoryHandle(
      this.handles.root,
      'competitions',
      { create: true }
    );
  }

  async ensureInitialized(): Promise<void> {
    if (!this.storage || !this.handles || !this.competitionsDir) {
      await this.initialize();
    }
  }

  // Competition Index Management
  async getCompetitionsIndex(): Promise<CompetitionsIndex> {
    await this.ensureInitialized();
    const existing = await this.storage!.readJSON<CompetitionsIndex>(
      this.handles!.root,
      COMPETITIONS_INDEX_FILE
    );

    if (existing) {
      // Validate: if index says empty but competition dirs exist, rebuild
      if (existing.competitions.length === 0) {
        const rebuilt = await this.rebuildIndexFromDirs();
        if (rebuilt && rebuilt.competitions.length > 0) {
          console.warn('Rebuilt competitions index from directories:', rebuilt.competitions.length, 'competitions');
          await this.saveCompetitionsIndex(rebuilt);
          return rebuilt;
        }
      }
      return existing;
    }

    // No index file — try to rebuild from existing directories
    const rebuilt = await this.rebuildIndexFromDirs();
    if (rebuilt && rebuilt.competitions.length > 0) {
      console.log('Created competitions index from existing directories:', rebuilt.competitions.length, 'competitions');
      await this.saveCompetitionsIndex(rebuilt);
      return rebuilt;
    }

    // Create empty index
    const newIndex: CompetitionsIndex = {
      competitions: [],
      activeCompetitionId: null,
      version: 1
    };

    await this.saveCompetitionsIndex(newIndex);
    return newIndex;
  }

  /**
   * Attempt to rebuild the index by scanning the competitions directory.
   * This recovers from cases where the index was lost or corrupted.
   *
   * A folder without a single file is a deleted competition and is skipped. A
   * folder with files but no readable `session.json` stays listed under its
   * folder name, so its photos and route can still be reached or deleted.
   */
  private async rebuildIndexFromDirs(): Promise<CompetitionsIndex | null> {
    try {
      await this.ensureInitialized();
      const entries = await this.storage!.listDirectory(this.competitionsDir!);
      const compDirs = entries.filter(e => e.isDirectory && e.name.startsWith('comp-'));

      if (compDirs.length === 0) return null;

      const competitions: CompetitionMetadata[] = [];
      const unreadable: CompetitionMetadata[] = [];
      for (const dir of compDirs) {
        try {
          const compDir = await this.storage!.getDirectoryHandle(
            this.competitionsDir!, dir.name, { create: false }
          );
          // Read as `unknown` rather than asserting `ApiPhotoSession`: this is
          // the recovery path for a lost/corrupt index, so the very files it
          // scans are the ones most likely to be malformed. Each field is
          // narrowed individually so a bad file degrades to the directory name
          // and "now" instead of writing a non-string into CompetitionMetadata.
          const raw = await this.storage!.readJSON<unknown>(compDir, 'session.json');
          const session = asRecord(raw);
          // On the web a deleted competition leaves its emptied folder behind
          // (the storage layer cannot remove it), and listing that folder here
          // brought deleted competitions back as "comp-…" entries. `readJSON`
          // answers null for a missing and for a damaged file alike, so only
          // the absence of ANY file tells the two apart.
          if (!session && !(await this.holdsFiles(compDir))) continue;
          const sets = asRecord(session?.sets);
          const name = asString(session?.competition_name) || dir.name;
          // "Now" also keeps an entry of unknown age out of clean-up offers.
          const createdAt = asString(session?.createdAt) || new Date().toISOString();
          const lastModified = asString(session?.updatedAt) || createdAt;
          const photoCount = countPersistedPhotos(sets?.set1) + countPersistedPhotos(sets?.set2);

          const entry: CompetitionMetadata = {
            id: dir.name,
            name,
            createdAt,
            lastModified,
            photoCount,
            isActive: false
          };
          if (session) {
            competitions.push(entry);
          } else {
            console.warn(`Competition ${dir.name} has files but no readable session.json; listing it by folder name`);
            // The session cannot say how many photos there are; the folder can.
            unreadable.push(await withFactsFromDisk(entry, this.storage!, this.competitionsDir!));
          }
        } catch (err) {
          console.warn(`Competition folder ${dir.name} could not be read, leaving it out of the index:`, err);
        }
      }

      // Mark the most recently modified as active. Unreadable ones go last
      // whatever their date: the editor cannot open them, and an active
      // competition that does not open makes it start a new empty one.
      competitions.sort((a, b) => new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime());
      competitions.push(...unreadable);
      if (competitions.length === 0) return null;
      competitions[0].isActive = true;

      return {
        competitions,
        activeCompetitionId: competitions[0].id,
        version: 1
      };
    } catch {
      return null;
    }
  }

  /** Whether any file exists in `dir` or below it; empty folders do not count. */
  private async holdsFiles(dir: DirectoryHandle): Promise<boolean> {
    const entries = await this.storage!.listDirectory(dir);
    if (entries.some((e) => !e.isDirectory)) return true;
    for (const { name } of entries) {
      if (await this.holdsFiles(await this.storage!.getDirectoryHandle(dir, name, { create: false }))) return true;
    }
    return false;
  }

  async saveCompetitionsIndex(index: CompetitionsIndex): Promise<void> {
    await this.ensureInitialized();
    await this.storage!.writeJSON(this.handles!.root, COMPETITIONS_INDEX_FILE, index);
  }

  // Competition CRUD Operations
  async createCompetition(name: string, session: ApiPhotoSession): Promise<Competition> {
    await this.ensureInitialized();

    const id = `comp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();

    const competition: Competition = {
      id,
      name,
      createdAt: now,
      lastModified: now,
      photoCount: this.calculatePhotoCount(session),
      session: this.sanitizeSessionForStorage(session)
    };

    // Create competition directory and save session
    const competitionDir = await this.storage!.getDirectoryHandle(
      this.competitionsDir!,
      id,
      { create: true }
    );
    const photosDir = await this.storage!.getDirectoryHandle(
      competitionDir,
      'photos',
      { create: true }
    );

    // Bytes first, as in `writeSessionNow`.
    const unsaved = await this.saveNewPhotos(id, session, photosDir);
    competition.session = this.withoutPhotos(competition.session, unsaved);
    await this.storage!.writeJSON(competitionDir, 'session.json', competition.session);

    // Update index — through the write queue, so a save still in flight for
    // another competition cannot read-modify-write over our new entry.
    await this.writeQueue(async () => {
      const index = await this.getCompetitionsIndex();
      const metadata: CompetitionMetadata = {
        id: competition.id,
        name: competition.name,
        createdAt: competition.createdAt,
        lastModified: competition.lastModified,
        photoCount: competition.photoCount,
        isActive: true // New competition becomes active
      };

      // On an empty index the read above rebuilds it from the directories, and
      // ours already exists: without this filter the very first competition was
      // listed twice (STO-14, 2026-12-23).
      index.competitions = index.competitions.filter(comp => comp.id !== id);

      // Set all others to inactive
      index.competitions.forEach(comp => comp.isActive = false);
      index.competitions.push(metadata);
      index.activeCompetitionId = id;

      await this.saveCompetitionsIndex(index);
    });
    return competition;
  }

  /**
   * Whether the start page deleted this competition meanwhile. If so, whatever
   * is still owed to it is dropped: there is nowhere to write it.
   */
  async wasDeleted(id: string): Promise<boolean> {
    await this.ensureInitialized();
    if (!await wasCompetitionDeleted(this.storage!, this.handles!.root, id)) return false;
    this.pendingSessionWrites.delete(id);
    this.unsavedPhotos.delete(id);
    this.indexDirty.delete(id);
    this.indexTouch.delete(id);
    return true;
  }

  async getCompetition(id: string): Promise<Competition | null> {
    await this.ensureInitialized();

    try {
      const competitionDir = await this.storage!.getDirectoryHandle(
        this.competitionsDir!,
        id,
        { create: false }
      );
      const session = await this.storage!.readJSON<ApiPhotoSession>(competitionDir, 'session.json');

      if (!session) {
        return null;
      }

      const index = await this.getCompetitionsIndex();
      const metadata = index.competitions.find(c => c.id === id);

      if (!metadata) {
        return null;
      }

      // Load photos with blob URLs
      const photosDir = await this.storage!.getDirectoryHandle(
        competitionDir,
        'photos',
        // Created when missing: an empty photo folder must not make an
        // otherwise readable competition look damaged.
        { create: true }
      );
      const sessionWithUrls = await this.loadSessionPhotos(id, session, photosDir);

      return {
        id,
        name: metadata.name,
        createdAt: metadata.createdAt,
        lastModified: metadata.lastModified,
        photoCount: metadata.photoCount,
        // The index is where a rename on the start page lands; the copy in
        // session.json is written there only when that file can be read. The PDF
        // prints this field, so it must not say something else than the bar.
        session: { ...sessionWithUrls, competition_name: metadata.name }
      };
    } catch {
      return null;
    }
  }

  /**
   * Persist a competition: coalescing and serialized (see the class-head
   * invariants).
   *
   * A burst of saves for the same id — a slider drag, a pan, an apply-to-all
   * fan-out — collapses into ONE `session.json` write carrying the newest
   * snapshot. Every call still resolves only once the write that superseded
   * it has settled, so `await updateCompetition(...)` keeps meaning "it is on
   * disk" and existing callers need no change.
   *
   * Resolves with the photos whose bytes could NOT be written; they are left
   * out of `session.json` and every later save tries them again. Rejects with
   * the underlying storage error when `session.json` itself failed. A call whose
   * payload was superseded before its task ran resolves without writing anything.
   */
  async updateCompetition(competition: Competition): Promise<{ unsavedPhotos: UnsavedPhoto[] }> {
    const id = competition.id;
    // Everything up to the enqueue is synchronous on purpose: a `pagehide`
    // caller must have its payload OWED before the first await, so a later
    // `flushPendingWrites()` can still find and write it.
    this.pendingSessionWrites.set(id, { competition });

    await this.writeQueue(async () => {
      await this.ensureInitialized();
      const pending = this.pendingSessionWrites.get(id);
      // Nothing owed: an earlier task in this burst already wrote the newest
      // snapshot on our behalf (or the competition was deleted meanwhile).
      if (!pending) return;

      const written = await this.writeSessionNow(pending.competition);
      // Clear only on success AND identity — a newer publish that landed while
      // we were writing stays owed and is picked up by the next task.
      if (this.pendingSessionWrites.get(id) === pending) {
        this.pendingSessionWrites.delete(id);
      }
      await this.refreshIndexEntryIfNeeded(written);
    });
    return { unsavedPhotos: this.unsavedPhotos.get(id) ?? [] };
  }

  /**
   * Write one competition: the bytes of photos not stored yet, then
   * `session.json`. Never enqueues — it is only ever called from inside a
   * queued task.
   *
   * Returns the competition as it is now on disk, i.e. without the photos whose
   * bytes failed, so the index counts what a reload would really show.
   */
  private async writeSessionNow(competition: Competition): Promise<Competition> {
    const competitionDir = await this.storage!.getDirectoryHandle(
      this.competitionsDir!,
      competition.id,
      { create: false }
    );
    await this.assertNotDeleted(competition.id, competitionDir);
    const photosDir = await this.storage!.getDirectoryHandle(
      competitionDir,
      'photos',
      { create: true }
    );

    const unsaved = await this.saveNewPhotos(competition.id, competition.session, photosDir);
    const session = this.withoutPhotos(this.sanitizeSessionForStorage(competition.session), unsaved);
    await withSessionLock(competition.id, async () => {
      // Again: storing the photos may have taken long enough for the user to go
      // to the start page and delete the competition (review of 2026-12-28).
      await this.assertNotDeleted(competition.id, competitionDir);
      await this.storage!.writeJSON(competitionDir, 'session.json', session);
    });
    return { ...competition, session };
  }

  /**
   * Reject with a `NotFoundError` when the start page deleted this competition.
   *
   * Deleting on the web empties the folder but cannot remove it, and a file
   * written into it would bring the competition back (2026-12-28). The missing
   * file alone does not mean that: after a delete that failed half way the
   * competition is still listed, and the save has to write the file again. The
   * folder is looked at first because it is much shorter to read than the list;
   * one that cannot be listed is left to the write that follows.
   */
  private async assertNotDeleted(id: string, competitionDir: DirectoryHandle): Promise<void> {
    const entries = await this.storage!.listDirectory(competitionDir).catch(() => null);
    if (entries && !entries.some(e => e.name === 'session.json')
      && await wasCompetitionDeleted(this.storage!, this.handles!.root, id)) {
      throw Object.assign(new Error(`Competition ${id} was deleted`), { name: 'NotFoundError' });
    }
  }

  /**
   * Rewrite this competition's index entry — but only when it would actually
   * say something new, or when its `lastModified` has gone stale.
   *
   * Returns nothing. Marks the id dirty FIRST so that a skipped (or failed)
   * write leaves `flushPendingWrites()` a note to catch up later; the mark is
   * cleared again only once the entry really has been written. Never enqueues.
   */
  private async refreshIndexEntryIfNeeded(competition: Competition): Promise<void> {
    const id = competition.id;
    const photoCount = this.calculatePhotoCount(competition.session);
    const now = Date.now();
    const touch = this.indexTouch.get(id);

    this.indexDirty.add(id);

    const needsWrite = !touch
      || touch.photoCount !== photoCount
      || now - touch.writtenAt >= INDEX_REFRESH_MS;
    if (!needsWrite) return;

    await this.writeIndexEntryNow(id, {
      photoCount,
      lastModified: new Date(now).toISOString(),
    });
    this.indexTouch.set(id, { photoCount, writtenAt: now });
    this.indexDirty.delete(id);
  }

  /**
   * Patch one entry of `competitions-index.json` in place (read → splice →
   * write). A missing entry is a no-op: the competition was deleted, or the
   * index was rebuilt without it. Never enqueues.
   *
   * The name is deliberately not part of the patch. Only the start page renames;
   * an editor left open in another tab would otherwise put the old name back
   * with its next save (2026-12-28).
   */
  private async writeIndexEntryNow(
    id: string,
    patch: Pick<CompetitionMetadata, 'photoCount' | 'lastModified'>
  ): Promise<void> {
    const index = await this.getCompetitionsIndex();
    const metadataIndex = index.competitions.findIndex(c => c.id === id);
    if (metadataIndex < 0) return;

    index.competitions[metadataIndex] = { ...index.competitions[metadataIndex], ...patch };
    await this.saveCompetitionsIndex(index);
  }

  /**
   * Drain everything still owed: first retry session payloads left behind by
   * FAILED writes, then apply the index `lastModified` patches that the
   * throttle skipped.
   *
   * Best-effort but honest — per-entry isolation means one competition's
   * failure never blocks the others, and the FIRST error is rethrown once the
   * whole pass is done. A `NotFoundError` (the competition directory is gone)
   * drops that payload for good rather than retrying it forever.
   *
   * Returns nothing. Fired at every navigation choke point: pagehide,
   * visibility-hidden, desktop goHome / switch-app, and before
   * create / switch / delete / mode-switch.
   */
  async flushPendingWrites(): Promise<void> {
    await this.writeQueue(async () => {
      await this.ensureInitialized();
      let firstError: unknown;
      // What the retry loop below actually landed on disk, per id. The payload
      // is dropped from `pendingSessionWrites` the moment it is written, so
      // without this note the index loop would fall back to `indexTouch` — the
      // values of the last SUCCESSFUL index write, which PREDATE the payload
      // just flushed. A photo added by the retried write would then
      // be patched away again (and, with no `indexTouch` at all, the id would be
      // dropped from `indexDirty` and never refreshed).
      const written = new Map<string, number>();

      // Snapshot the maps: the loops below await, and a concurrent publish may
      // add entries we must not visit twice in this pass.
      for (const [id, pending] of [...this.pendingSessionWrites]) {
        try {
          const persisted = await this.writeSessionNow(pending.competition);
          if (this.pendingSessionWrites.get(id) === pending) {
            this.pendingSessionWrites.delete(id);
          }
          written.set(id, this.calculatePhotoCount(persisted.session));
          // The session file moved; its index entry is now behind.
          this.indexDirty.add(id);
        } catch (err) {
          if ((err as { name?: string } | null)?.name === 'NotFoundError') {
            // The directory is gone — this payload can never be written.
            this.pendingSessionWrites.delete(id);
            this.indexDirty.delete(id);
            this.indexTouch.delete(id);
          }
          firstError ??= err;
        }
      }

      for (const id of [...this.indexDirty]) {
        try {
          const touch = this.indexTouch.get(id);
          const pending = this.pendingSessionWrites.get(id);
          // Newest truth first: a payload still owed (one the retry loop failed
          // on, or a publish that landed mid-pass), then what the retry loop
          // just wrote, and only then the last index write. With none of the
          // three there is nothing to say.
          const fresh = pending
            ? this.calculatePhotoCount(pending.competition.session)
            : written.get(id);
          const photoCount = fresh ?? touch?.photoCount;
          if (photoCount === undefined) {
            this.indexDirty.delete(id);
            continue;
          }
          const now = Date.now();
          await this.writeIndexEntryNow(id, {
            photoCount,
            lastModified: new Date(now).toISOString(),
          });
          this.indexTouch.set(id, { photoCount, writtenAt: now });
          this.indexDirty.delete(id);
        } catch (err) {
          firstError ??= err;
        }
      }

      if (firstError) throw firstError;
    });
  }

  /**
   * Deletion of specific photo files from a competition's `photos/`
   * directory. Used to reclaim OPFS storage for culled candidate photos —
   * `saveNewPhotos` deliberately never prunes (to protect non-active mode
   * buckets), so per-photo deletes must be explicit (PR #62 review C3).
   *
   * Returns `{ failed }` listing ids whose individual delete operation
   * threw. Callers that surface partial failures to the user (e.g., the
   * cleanup dialog, see PR #62 review CRIT-3) inspect this list; callers
   * doing background per-photo cleanup ignore it. A missing competition
   * directory is treated as success (the files are gone by definition).
   *
   * Files of photos the map still has are left alone and not reported, see
   * `photosKeptForMap`.
   */
  async deletePhotosByIds(competitionId: string, photoIds: string[]): Promise<{ failed: string[] }> {
    if (photoIds.length === 0) return { failed: [] };
    await this.ensureInitialized();
    let competitionDir: DirectoryHandle;
    let photosDir: DirectoryHandle;
    try {
      competitionDir = await this.storage!.getDirectoryHandle(
        this.competitionsDir!,
        competitionId,
        { create: false }
      );
      photosDir = await this.storage!.getDirectoryHandle(
        competitionDir,
        'photos',
        { create: false }
      );
    } catch (err) {
      // Competition (or its photos/) doesn't exist — treat as already-cleaned.
      // ONLY `NotFoundError` qualifies; anything else (transient OPFS error,
      // lock contention from a concurrent tab, quota, permission) must be
      // reported back to the caller as a partial failure or orphan files
      // accumulate while the cleanup dialog claims success (PR #62 review I3).
      const name = (err as { name?: string } | null)?.name;
      if (name === 'NotFoundError') {
        return { failed: [] };
      }
      console.error(`deletePhotosByIds: cannot open photos dir for ${competitionId}:`, err);
      return { failed: photoIds };
    }
    const failed: string[] = [];
    const kept = await photosKeptForMap(this.storage!, competitionDir, photoIds);
    for (const id of photoIds) {
      if (kept.has(id)) continue;
      try {
        await this.storage!.deletePhotoFile(photosDir, id);
        this.storedPhotoIds.get(competitionId)?.delete(id);
      } catch (err) {
        // No file is what the caller wanted: a photo whose bytes never made it
        // to disk (full storage) can still be deleted without a false alarm.
        if ((err as { name?: string } | null)?.name !== 'NotFoundError') {
          console.warn(`deletePhotosByIds: failed to delete ${id}:`, err);
          failed.push(id);
        }
      }
      // Tray thumbnails live at `photos/thumbs/{id}.jpg` (written by the
      // candidate thumbnail tier and by map-corridors' import). Best-effort and
      // deliberately NOT counted in `failed`: the cleanup dialog reports how
      // much PHOTO storage was reclaimed, and a stranded ~20 KB thumb must not
      // make a successful photo delete look like a failure. `deletePhotoThumb`
      // is already idempotent for a missing thumb / missing `thumbs/` dir.
      try {
        await this.storage!.deletePhotoThumb(photosDir, id);
      } catch (err) {
        console.warn(`deletePhotosByIds: thumb delete failed for ${id}:`, err);
      }
    }
    return { failed };
  }

  async deleteCompetition(id: string): Promise<void> {
    await this.writeQueue(async () => {
      await this.ensureInitialized();

      try {
        // Delete competition directory by clearing it and then removing
        const competitionDir = await this.storage!.getDirectoryHandle(
          this.competitionsDir!,
          id,
          { create: false }
        );

        // Clear the directory contents first
        await this.storage!.clearDirectory(competitionDir);

        // OPFS swallows a file it could not remove (locked by another tab), so
        // look at what is left. Dropping the entry anyway would report success
        // while the photos kept taking up space with nothing pointing at them.
        const left = await this.storage!.listDirectory(competitionDir);
        if (left.length > 0) {
          throw new Error(`Competition ${id} was not fully deleted: ${left.length} item(s) left`);
        }

        // Tombstone, INSIDE the queued task: FIFO guarantees every earlier task
        // for this id has already finished, and any task enqueued after us finds
        // nothing owed and no-ops. Dropping these outside the task would let a
        // queued stale snapshot re-create session.json in a deleted directory.
        //
        // Only once the folder is really empty: after a failed delete the
        // competition stays listed and open, so an edit made meanwhile is still
        // owed. Dropped here, its save would report success without writing.
        this.pendingSessionWrites.delete(id);
        this.indexDirty.delete(id);
        this.indexTouch.delete(id);
        this.storedPhotoIds.delete(id);
        this.unsavedPhotos.delete(id);

        // Note: For OPFS, we need to use a different approach
        // The storage abstraction handles directory deletion
        // For now, we'll use the parent to remove the entry
        try {
          // Try to get competitions directory entries and remove
          const entries = await this.storage!.listDirectory(this.competitionsDir!);
          if (entries.find(e => e.name === id && e.isDirectory)) {
            // Use a workaround: re-get the directory and clear it
            // The directory should be empty now, attempting removal
            // For OPFS this requires removeEntry on parent
            // For Electron this is handled by the IPC

            // This is a limitation of the abstraction - we need direct parent access
            // For now, just ensure it's empty which effectively "deletes" it
          }
        } catch {
          // Ignore errors during cleanup
        }

        // Update index
        const index = await this.getCompetitionsIndex();
        index.competitions = index.competitions.filter(c => c.id !== id);

        // If this was the active competition, set another as active
        if (index.activeCompetitionId === id) {
          index.activeCompetitionId = index.competitions.length > 0 ? index.competitions[0].id : null;
          if (index.competitions.length > 0) {
            index.competitions[0].isActive = true;
          }
        }

        await this.saveCompetitionsIndex(index);
      } catch (error) {
        console.error('Failed to delete competition:', error);
        // Here and not at the check above, because on Windows a locked file
        // makes `clearDirectory` itself throw, with part of the files gone.
        await this.forgetRemovedPhotos(id);
        throw new Error(`Failed to delete competition: ${id}`);
      }
    });
  }

  async setActiveCompetition(id: string): Promise<void> {
    // Queued: this is a read-modify-write of competitions-index.json, the same
    // file `refreshIndexEntryIfNeeded` patches, so it must not interleave.
    await this.writeQueue(async () => {
      const index = await this.getCompetitionsIndex();

      // Set all to inactive
      index.competitions.forEach(comp => comp.isActive = false);

      // Set target as active
      const target = index.competitions.find(c => c.id === id);
      if (target) {
        target.isActive = true;
        index.activeCompetitionId = id;
        await this.saveCompetitionsIndex(index);
      } else {
        throw new Error(`Competition not found: ${id}`);
      }
    });
  }

  async getActiveCompetition(): Promise<Competition | null> {
    const index = await this.getCompetitionsIndex();

    if (!index.activeCompetitionId) {
      return null;
    }

    return this.getCompetition(index.activeCompetitionId);
  }

  // Cleanup Detection
  /**
   * Competitions to suggest for deletion, each with a rough size estimate.
   *
   * The rule itself (age by last change, count limit, never the active one)
   * lives in `@airq/competitions`, shared with the start page and mirrored by
   * the desktop launcher, so the surfaces cannot offer different ones.
   */
  async detectCleanupCandidates(): Promise<CleanupCandidate[]> {
    const index = await this.getCompetitionsIndex();
    const candidates = await findCleanupCandidates(index, this.storage!, this.competitionsDir!);
    return Promise.all(
      candidates.map(async (candidate) => ({
        ...candidate,
        estimatedSizeMB: await this.estimateCompetitionSize(candidate.competition.id),
      })),
    );
  }

  /**
   * Delete the confirmed candidates; one failure does not stop the others.
   *
   * Each one is checked again right before its delete, because a second tab can
   * open or edit a competition while this one still shows the dialog. The open
   * competition is refused even if another tab made a different one active.
   *
   * @returns the candidates that were NOT deleted: `failed` ones are worth a
   *   retry, `spared` ones were refused by that check (both empty on success).
   */
  async performCleanup(
    candidates: CleanupCandidate[],
    openCompetitionId?: string,
  ): Promise<CleanupOutcome> {
    return deleteCandidates(candidates, async (candidate) => {
      const { id } = candidate.competition;
      const index = await this.getCompetitionsIndex();
      // Deleted by another tab meanwhile: the user has what they asked for.
      if (!index.competitions.some((c) => c.id === id)) return;
      if (
        id === openCompetitionId ||
        !(await isStillCandidate(candidate, index, this.storage!, this.competitionsDir!))
      ) {
        throw new CandidateSparedError(id);
      }
      await this.deleteCompetition(id);
    });
  }

  // Migration from existing session
  async migrateExistingSession(session: ApiPhotoSession, defaultName: string): Promise<Competition> {
    // Create first competition from existing session
    return this.createCompetition(defaultName, session);
  }

  // Storage monitoring
  async getStorageStats(): Promise<StorageStats> {
    try {
      await this.ensureInitialized();
      const estimate = await this.storage!.getStorageEstimate();
      const usage = estimate?.usage || null;
      const quota = estimate?.quota || null;

      let percentUsed = null;
      let isLow = false;
      let isCritical = false;

      if (usage !== null && quota !== null && quota > 0) {
        percentUsed = Math.round((usage / quota) * 100);
        isLow = percentUsed >= 80;
        isCritical = percentUsed >= 95;
      }

      return {
        usedBytes: usage,
        quotaBytes: quota,
        percentUsed,
        isLow,
        isCritical
      };
    } catch {
      return {
        usedBytes: null,
        quotaBytes: null,
        percentUsed: null,
        isLow: false,
        isCritical: false
      };
    }
  }

  // Estimate competition size
  private async estimateCompetitionSize(competitionId: string): Promise<number> {
    try {
      await this.ensureInitialized();
      const competitionDir = await this.storage!.getDirectoryHandle(
        this.competitionsDir!,
        competitionId,
        { create: false }
      );
      const photosDir = await this.storage!.getDirectoryHandle(
        competitionDir,
        'photos',
        { create: false }
      );

      let totalSize = 0;

      // Estimate session.json size (usually small)
      totalSize += 0.01; // ~10KB for session metadata

      // Estimate photos size by counting entries
      const entries = await this.storage!.listDirectory(photosDir);
      const photoCount = entries.filter(e => !e.isDirectory).length;
      totalSize += photoCount * 2; // ~2MB per photo estimate

      return Math.round(totalSize * 10) / 10; // Round to 1 decimal
    } catch {
      // Fallback estimation based on photo count
      const index = await this.getCompetitionsIndex();
      const comp = index.competitions.find(c => c.id === competitionId);
      return comp ? comp.photoCount * 2 : 0; // 2MB per photo estimate
    }
  }

  // Utility methods
  private calculatePhotoCount(session: ApiPhotoSession): number {
    return session.sets.set1.photos.length + session.sets.set2.photos.length;
  }

  private sanitizeSessionForStorage(session: ApiPhotoSession): ApiPhotoSession {
    // Overloaded so `sets` (required on ApiPhotoSession) keeps a non-optional
    // result while the optional per-mode buckets may still hand back
    // `undefined`. The `!sets` guard is kept rather than pushed onto callers:
    // an in-memory session that somehow lost `sets` must degrade the same way
    // it always has, not start throwing.
    function clearUrls(sets: ModeSets): ModeSets;
    function clearUrls(sets: ModeSets | undefined): ModeSets | undefined;
    function clearUrls(sets?: ModeSets): ModeSets | undefined {
      if (!sets) return undefined;
      return {
        set1: {
          ...sets.set1,
          photos: (sets.set1?.photos || []).map((p) => ({ ...p, url: '' }))
        },
        set2: {
          ...sets.set2,
          photos: (sets.set2?.photos || []).map((p) => ({ ...p, url: '' }))
        }
      };
    }

    // Candidate pool uses the same URL-stripping pass. The pool is a flat
    // `{ photos: [] }` shape so it's not symmetric with `{ set1, set2 }` and
    // can't share the helper above.
    const clearCandidateUrls = (pool: CandidatePool): CandidatePool =>
      ({ photos: (pool.photos || []).map((p) => ({ ...p, url: '' })) });

    return {
      ...session,
      sets: clearUrls(session.sets),
      ...(session.setsTrack ? { setsTrack: clearUrls(session.setsTrack) } : {}),
      ...(session.setsTurning ? { setsTurning: clearUrls(session.setsTurning) } : {}),
      ...(session.candidates ? { candidates: clearCandidateUrls(session.candidates) } : {})
    };
  }

  /**
   * Copy of `session` with the given photos taken out of every container.
   * Returns the same reference when there is nothing to take out.
   */
  private withoutPhotos(session: ApiPhotoSession, photos: UnsavedPhoto[]): ApiPhotoSession {
    if (photos.length === 0) return session;
    const ids = new Set(photos.map((p) => p.id));
    const keep = <T extends { photos: ApiPhoto[] }>(holder: T): T =>
      ({ ...holder, photos: holder.photos.filter((p) => !ids.has(p.id)) });
    const keepSets = (sets: ModeSets): ModeSets => ({ set1: keep(sets.set1), set2: keep(sets.set2) });
    return {
      ...session,
      sets: keepSets(session.sets),
      ...(session.setsTrack ? { setsTrack: keepSets(session.setsTrack) } : {}),
      ...(session.setsTurning ? { setsTurning: keepSets(session.setsTurning) } : {}),
      ...(session.candidates ? { candidates: keep(session.candidates) } : {}),
    };
  }

  /** The (live, mutable) set of photo ids known to be on disk for a competition. */
  private storedIdsFor(competitionId: string): Set<string> {
    const known = this.storedPhotoIds.get(competitionId) ?? new Set<string>();
    this.storedPhotoIds.set(competitionId, known);
    return known;
  }

  /**
   * After a delete that failed part-way, keep as stored only the photos whose
   * files are still there. Returns nothing and never throws or enqueues: it runs
   * inside the failing delete, whose own error is the one to report.
   *
   * Both directions matter, because the competition stays open and editable. A
   * survivor that is forgotten gets rewritten by the next save, which kills its
   * picture on screen (class-head invariant 4; review R2-1 of PR #152,
   * 2026-12-23). A removed photo still counted as stored would be named in
   * `session.json` with no file behind it (invariant 5).
   *
   * It only narrows the known ids, never adds from the listing: a write that
   * failed can leave an empty file behind, and that photo is still owed.
   */
  private async forgetRemovedPhotos(competitionId: string): Promise<void> {
    const known = this.storedPhotoIds.get(competitionId);
    if (!known) return;
    let names = new Set<string>();
    try {
      const competitionDir = await this.storage!.getDirectoryHandle(
        this.competitionsDir!, competitionId, { create: false }
      );
      const photosDir = await this.storage!.getDirectoryHandle(competitionDir, 'photos', { create: false });
      const files = (await this.storage!.listDirectory(photosDir)).filter((e) => !e.isDirectory);
      // A file is named by its photo id, on Windows plus one image extension.
      names = new Set(files.flatMap(({ name }) => [name, name.replace(/\.[^.]+$/, '')]));
    } catch (err) {
      // No `photos/` left, or it cannot be listed: count nothing as stored.
      // Writing a picture once too often loses no bytes, a missing file does.
      if ((err as { name?: string } | null)?.name !== 'NotFoundError') {
        console.warn(`Could not list the photos left in ${competitionId}:`, err);
      }
    }
    for (const id of [...known]) {
      if (!names.has(id)) known.delete(id);
    }
  }

  /**
   * Write the bytes of every photo in the session that is not on disk yet.
   * Returns (and remembers) the ones that failed; it never throws for a single
   * photo, so one unreadable file cannot keep the rest of the session unsaved.
   *
   * Skipped on purpose:
   *  - ids already stored — bytes are immutable, and rewriting them breaks the
   *    picture on screen (see the class-head invariant 4);
   *  - `pm-` photos — Map Corridors wrote and owns those files;
   *  - photos without a `blob:` URL — placeholders, and photos whose file could
   *    not be read when the competition was opened. There is nothing to write,
   *    and they are NOT reported: their entry on disk must survive.
   *
   * Nothing is ever pruned here, so files used only by the other mode are safe.
   */
  private async saveNewPhotos(
    competitionId: string,
    session: ApiPhotoSession,
    photosDir: DirectoryHandle,
  ): Promise<UnsavedPhoto[]> {
    const stored = this.storedIdsFor(competitionId);
    const isNew = (p: ApiPhoto): boolean =>
      Boolean(p?.id) && Boolean(p.url?.startsWith('blob:'))
      && !stored.has(p.id) && !p.id.startsWith(PM_PHOTO_ID_PREFIX);
    // Keyed by id: the same photo is usually listed in `sets` and its bucket.
    const newPhotos = new Map(allSessionPhotos(session).filter(isNew).map((p) => [p.id, p]));

    const unsaved: UnsavedPhoto[] = [];
    for (const photo of newPhotos.values()) {
      try {
        const response = await fetch(photo.url);
        const blob = await response.blob();
        const file = new File([blob], photo.filename, { type: blob.type });
        await this.storage!.savePhotoFile(photosDir, photo.id, file);
        stored.add(photo.id);
      } catch (error) {
        console.warn(`Failed to save photo ${photo.id}:`, error);
        unsaved.push({ id: photo.id, filename: photo.filename });
      }
    }
    this.unsavedPhotos.set(competitionId, unsaved);
    return unsaved;
  }

  /**
   * Read one stored photo as a fresh `blob:` URL, or `''` when it cannot be
   * read. A successful read also proves the bytes are on disk.
   */
  private async readPhotoUrl(competitionId: string, photosDir: DirectoryHandle, photoId: string): Promise<string> {
    try {
      const blob = await this.storage!.getPhotoBlob(photosDir, photoId);
      this.storedIdsFor(competitionId).add(photoId);
      return URL.createObjectURL(blob);
    } catch {
      return '';
    }
  }

  /**
   * Fresh `blob:` URLs for the given photos, keyed by id; unreadable photos are
   * simply absent. Used when a mode switch reveals photos stored without a URL.
   */
  async loadPhotoUrls(competitionId: string, photoIds: string[]): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    if (photoIds.length === 0) return urls;
    await this.ensureInitialized();
    const competitionDir = await this.storage!.getDirectoryHandle(
      this.competitionsDir!, competitionId, { create: false }
    );
    const photosDir = await this.storage!.getDirectoryHandle(competitionDir, 'photos', { create: true });
    for (const id of photoIds) {
      const url = await this.readPhotoUrl(competitionId, photosDir, id);
      if (url) urls.set(id, url);
    }
    return urls;
  }

  private async loadSessionPhotos(
    competitionId: string,
    session: ApiPhotoSession,
    photosDir: DirectoryHandle,
  ): Promise<ApiPhotoSession> {
    await this.ensureInitialized();

    const loadPhotoUrls = async (photos: ApiPhoto[]): Promise<ApiPhoto[]> => {
      const updatedPhotos: ApiPhoto[] = [];
      for (const photo of photos) {
        updatedPhotos.push({ ...photo, url: await this.readPhotoUrl(competitionId, photosDir, photo.id) });
      }
      return updatedPhotos;
    };

    // Load blob URLs for mode-specific sets as well
    const loadModeSpecificSets = async (sets: ModeSets | undefined): Promise<ModeSets | undefined> => {
      if (!sets) return undefined;
      return {
        set1: {
          ...sets.set1,
          photos: await loadPhotoUrls(sets.set1.photos || [])
        },
        set2: {
          ...sets.set2,
          photos: await loadPhotoUrls(sets.set2.photos || [])
        }
      };
    };

    // Candidates pool — flat array, not the {set1, set2} shape. Reuses the
    // same blob-load helper as slot photos. Missing pool stays missing
    // (older sessions on disk have no candidates field).
    const loadCandidates = async (pool: CandidatePool | undefined): Promise<CandidatePool | undefined> => {
      if (!pool) return undefined;
      return { photos: await loadPhotoUrls(pool.photos || []) };
    };

    return {
      ...session,
      sets: {
        set1: {
          ...session.sets.set1,
          photos: await loadPhotoUrls(session.sets.set1.photos)
        },
        set2: {
          ...session.sets.set2,
          photos: await loadPhotoUrls(session.sets.set2.photos)
        }
      },
      setsTrack: await loadModeSpecificSets(session.setsTrack),
      setsTurning: await loadModeSpecificSets(session.setsTurning),
      candidates: await loadCandidates(session.candidates)
    };
  }
}

// Singleton instance
export const competitionService = new CompetitionService();
