/**
 * Competition management hook - integrates competition versioning with photo sessions
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import type { 
  Competition, 
  CompetitionMetadata, 
  StorageStats
} from '../types/competition';
import type { ApiPhotoSession, ApiPhoto, ApiPhotoSet, CandidateFlag, AddPhotosResult } from '../types/api';
import type { ShellSaveStatus } from '@airq/shared-shell';
import { countBucket, track } from '@airq/shared-usage';
import { reportMode } from '../usageReports';
import { competitionService, type UnsavedPhoto } from '../services/competitionService';
import { migrationService } from '../services/migrationService';
import { watchPageReturn } from '@airq/shared-shell';
import { useI18n } from '../contexts/I18nContext';
import { applyLabelPositionToAllInSession, applySettingToAllInSession, type CanvasSetting, type LabelPosition } from '../utils/canvasStatePatch';
import { distributeRallyDrop } from '../utils/distributeRallyDrop';
import { getGridCapacity } from '../utils/getGridCapacity';
import { resolveDiscipline } from '../utils/parseDiscipline';
import { routeDrop } from '../utils/smartDropRoute';
import { isPhotoReferencedInSession } from '../utils/sessionRefs';
import {
  promoteCandidateToSlot as promoteCandidateToSlotPure,
  demoteSlotToCandidate as demoteSlotToCandidatePure,
  setCandidateFlag as setCandidateFlagPure,
  removeCandidate as removeCandidatePure,
  // NOTE: `clearAllCandidates` (the pure helper) is deliberately NOT imported.
  // This hook's `clearAllCandidates` routes through `deleteCandidates` so the
  // OPFS files are freed and per-id failures are rethrown (PR #62 CRIT-3);
  // the pure session-only variant would silently orphan the photo bytes.
  updateCandidateCanvasState as updateCandidateCanvasStatePure,
  routeImportedPickIntoSets,
  insertPlaceholderIntoSet,
  flagOnReturn,
} from '../utils/candidateTransitions';
import { applyMapLabels as applyMapLabelsPure, type MapLabels } from '../utils/applyMapLabels';
import {
  applyMapPicks as applyMapPicksPure,
  isRemovedMapPhoto,
  rememberRemovedPhoto,
  removedMapPhotos,
  returnRemovedPhotos,
  settlePlacement,
  type MapPickWish,
} from '../utils/mapSyncRules';
import { invalidateCandidateThumb } from '../utils/candidateThumbs';
import { createPlaceholderPhoto, PLACEHOLDER_ID_PREFIX } from '../utils/placeholderPhoto';
import { collectSessionContentHashes, partitionFilesByContentHash } from '../utils/contentHash';
// Only the resolver is needed here — it already picks the right per-discipline
// constants internally, so importing them individually just duplicated that
// knowledge at the call site.
import { defaultTrackSetTitles } from '../utils/defaultTrackSetTitles';
import { migrateLegacyPrecisionTitles } from '../utils/migrateLegacyPrecisionTitles';
import { returnSet2ToTray } from '../utils/returnSet2ToTray';
import { collectOrphanedBlobUrls, photoIdsMissingUrl, switchSessionMode } from '../utils/switchSessionMode';
import { samePhotoIds } from '../utils/samePhotoIds';
import { deriveSet2FromSet1 } from '../utils/autoPrefillSetTitle';

/**
 * Slot-occupancy summary for the header / progress UI.
 *
 * `set1Available` / `set2Available` are remaining slots against the CURRENT
 * grid capacity (`getGridCapacity`, which depends on mode AND layout), so they
 * are NOT derivable from the photo counts alone — a portrait track sheet holds
 * 10 per set, landscape 9, turning-point 10 in both (9 in precision). Precision
 * has no set 2: its `set2Available` is 0 and only set 1 decides `isComplete`.
 */
export interface SessionStats {
  set1Photos: number;
  set2Photos: number;
  totalPhotos: number;
  set1Available: number;
  set2Available: number;
  isComplete: boolean;
}

/**
 * Revoke every live `blob:` URL a session holds: the active `sets`, BOTH mode
 * buckets and the candidate tray. Call before the current competition is
 * replaced (create / switch / delete) — each bucket carries INDEPENDENT URL
 * strings (`loadSessionPhotos` calls `createObjectURL` once per bucket), so
 * skipping one leaks a registration per photo per transition. Candidates are
 * minted separately again, hence the fourth walk.
 *
 * Best-effort by construction and never throws: a revoke can fail (already
 * revoked, or a non-`blob:` URL from an older session shape) and a
 * partially-written session can be missing `sets` / `photos` entirely, which is
 * why the runtime guards are wider than the types suggest. Freeing what we can
 * beats aborting a competition switch.
 *
 * Extracted from three byte-identical copies inlined in `createNewCompetition`,
 * `switchToCompetition` and `deleteCompetition`.
 */
function revokeSessionBlobUrls(session: ApiPhotoSession): void {
  const revokePhotos = (photos: ApiPhoto[] | undefined): void => {
    try {
      photos?.forEach((p) => { if (p?.url?.startsWith?.('blob:')) URL.revokeObjectURL(p.url); });
    } catch { /* best-effort */ }
  };
  // Mode buckets are optional, and legacy records can be missing a set.
  const revokeInSet = (setObj: { set1?: ApiPhotoSet; set2?: ApiPhotoSet } | undefined): void => {
    revokePhotos(setObj?.set1?.photos);
    revokePhotos(setObj?.set2?.photos);
  };
  revokeInSet(session.sets);
  revokeInSet(session.setsTrack);
  revokeInSet(session.setsTurning);
  revokePhotos(session.candidates?.photos);
}

/**
 * Why the editor could not open a competition at start-up.
 *  - `not-found`: the id in the address is not a known competition;
 *  - `unreadable`: it is known, but its data could not be read;
 *  - `unsupported`: this browser has no storage the app can use;
 *  - `storage`: storage exists but failed.
 */
export type StartupFailure = 'not-found' | 'unreadable' | 'unsupported' | 'storage';

/**
 * What is on screen but not on disk. `sessionFailed` means the last save of the
 * whole session failed; `photos` lists photos whose image could not be written.
 */
export interface SaveProblem {
  sessionFailed: boolean;
  photos: UnsavedPhoto[];
}

/** Thrown inside start-up to carry the reason to the screen. */
class StartupError extends Error {
  readonly reason: StartupFailure;
  constructor(reason: StartupFailure) {
    super(`Competition could not be opened: ${reason}`);
    this.reason = reason;
  }
}

/**
 * Classify whatever start-up threw. A missing browser API is told apart from a
 * storage fault because the advice differs: another browser versus a retry.
 */
function startupFailureFrom(err: unknown): StartupFailure {
  if (err instanceof StartupError) return err.reason;
  // Both are needed: some browsers open the storage but cannot write files from
  // a page, and there "free up disk space and retry" could never help.
  const canStoreInBrowser = typeof navigator.storage?.getDirectory === 'function'
    && typeof FileSystemFileHandle !== 'undefined'
    && 'createWritable' in FileSystemFileHandle.prototype;
  const hasStorageApi = Boolean(window.electronAPI) || canStoreInBrowser;
  return hasStorageApi ? 'storage' : 'unsupported';
}

/**
 * A new, empty session named `name`, with separate storage for each mode.
 * Track sheets start with the discipline's default titles.
 */
function makeEmptySession(name: string, isPrecision: boolean): ApiPhotoSession {
  const now = new Date().toISOString();
  const titles = defaultTrackSetTitles(isPrecision);
  // A function, so `sets` and `setsTrack` never share arrays.
  const emptyTrackSets = () => ({
    set1: { title: titles.set1, photos: [] },
    set2: { title: titles.set2, photos: [] },
  });
  return {
    id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    version: 1,
    createdAt: now,
    updatedAt: now,
    mode: 'track',
    competition_name: name,
    sets: emptyTrackSets(),
    setsTrack: emptyTrackSets(),
    setsTurning: { set1: { title: '', photos: [] }, set2: { title: '', photos: [] } },
  };
}

export interface UseCompetitionSystemResult {
  // Current state
  currentCompetition: Competition | null;
  competitions: CompetitionMetadata[];
  loading: boolean;
  error: string | null;
  /**
   * Set when start-up ended without a competition. With no session and no
   * failure, start-up is still running.
   */
  startupFailure: StartupFailure | null;
  /** Run start-up again after a failure. */
  retryStartup: () => Promise<void>;
  /** Unsaved work the user should know about, or null when all is on disk. */
  saveProblem: SaveProblem | null;
  /** Save the session as it is now, including photos that failed before. */
  retrySave: () => Promise<void>;
  /**
   * How many photos opening the current competition moved from set 2 to the tray,
   * because precision flying has one set (LPH-14); 0 when none or dismissed.
   */
  returnedFromSet2: number;
  dismissReturnedFromSet2: () => void;
  /** True while newly added photos are being read or written to storage. */
  savingPhotos: boolean;
  /**
   * What the bar at the top may say about storage. 'saved' is a promise, so it
   * is given only when a save of THIS competition finished in this visit,
   * nothing is being written and nothing failed; before the first save it is
   * 'idle', which shows no text at all.
   */
  saveStatus: ShellSaveStatus;

  // Competition management. The editor has no controls for these since
  // 2026-12-28 (the start page owns them); the hook keeps them because they
  // carry the rules about unsaved work when one competition replaces another.
  createNewCompetition: (name?: string) => Promise<void>;
  switchToCompetition: (id: string) => Promise<void>;
  deleteCompetition: (id: string) => Promise<void>;

  // Session operations (proxied to current competition)
  session: ApiPhotoSession | null;
  sessionId: string | null;
  /**
   * The open competition as of NOW. `session` is the one of the last render, which
   * a callback that has awaited something must not print from. Read only.
   */
  getLiveCompetition: () => Competition | null;
  addPhotosToSet: (files: File[], setKey: 'set1' | 'set2') => Promise<AddPhotosResult>;
  addPhotosToTurningPoint: (files: File[]) => Promise<AddPhotosResult>;
  removePhoto: (setKey: 'set1' | 'set2', photoId: string) => Promise<void>;
  updatePhotoState: (setKey: 'set1' | 'set2', photoId: string, canvasState: Partial<ApiPhoto['canvasState']>) => Promise<void>;
  updateSetTitle: (setKey: 'set1' | 'set2', title: string) => Promise<void>;
  updateSetTitles: (titles: { set1?: string; set2?: string }) => Promise<void>;
  updateSessionMode: (mode: 'track' | 'turningpoint') => Promise<void>;
  updateLayoutMode: (layoutMode: 'landscape' | 'portrait') => Promise<void>;
  /** Move a photo within one set (drag-and-drop reorder in the grid). */
  reorderPhotos: (setKey: 'set1' | 'set2', fromIndex: number, toIndex: number) => Promise<void>;
  /** Fisher-Yates shuffle of one set, or both at once. */
  shufflePhotos: (target: 'set1' | 'set2' | 'both') => Promise<void>;
  /**
   * No-op kept for API parity with the legacy `usePhotoSession*` hooks, whose
   * consumers call it to force a re-read after an out-of-band mutation. This
   * hook's state is already the React source of truth, so there is nothing to
   * refresh — but `AppApi` feature-detects the method, so removing it would
   * change which branch runs.
   */
  refreshSession: () => Promise<void>;
  /**
   * Apply one numeric canvas setting (brightness/contrast/…) to every photo in
   * both sets, optionally skipping the photo the user is editing.
   */
  applySettingToAll: (setting: CanvasSetting, value: number, excludePhotoId?: string) => Promise<void>;
  /** Same, for the label corner. */
  applyLabelPositionToAll: (position: LabelPosition, excludePhotoId?: string) => Promise<void>;

  // Candidate pool operations (see docs/CANDIDATE_PHOTOS.md)
  addPhotosToCandidates: (files: File[]) => Promise<{ added: number; duplicates: number }>;
  /**
   * Insert a pre-built `ApiPhoto` (bytes + thumb already on disk).
   * Used by `useMapPicksSync` (Phase 8b of photo-map-culling) to
   * project map-corridors picks into the candidate pool without
   * re-uploading. Idempotent — replaces if `photo.id` already exists
   * to avoid duplicates on visibility-change re-syncs.
   */
  addExistingCandidate: (photo: ApiPhoto) => Promise<void>;
  /**
   * Auto-route a freshly-imported map-corridors pick straight into its
   * discipline's sets (`pick-track` → track, `pick-turning` → turning),
   * without switching the user's active mode. Called by `useMapPicksSync` on
   * first import instead of `addExistingCandidate` for category-flagged picks.
   * `desiredSet` (from `MapPickEntry.set`, the user's TP set-break) targets a
   * specific sheet — overflow → tray, no cross-spill; absent → `set1→set2→tray`
   * fill. See docs/CANDIDATE_PHOTOS.md "Map-pick auto-routing" and
   * docs/photo-map-culling/set-split-suggestion-plan.md.
   */
  importPickToSets: (photo: ApiPhoto, targetMode: 'track' | 'turningpoint', desiredSet?: 'set1' | 'set2') => Promise<void>;
  /**
   * Carry out what one sync from the map says about sheets and removed photos
   * (`utils/mapSyncRules`). Returns how many photos moved to the other sheet.
   */
  applyMapPicks: (wishes: readonly MapPickWish[], sent: ReadonlySet<string>) => Promise<number>;
  /** The user leaves these photos on their sheet although the map wants them on the other. */
  settleMapPlacement: (photoIds: readonly string[]) => Promise<void>;
  /** The user removes a photo. One from the map is remembered and can be returned. */
  removeCandidate: (photoId: string) => Promise<void>;
  /** The map no longer sends the photo: take it out of the tray without remembering it. */
  dropUnsentCandidate: (photoId: string) => Promise<void>;
  /** Put the removed map photos back into the tray, with their edits. */
  returnRemovedMapPhotos: () => Promise<void>;
  promoteCandidateToSlot: (candidateId: string, setKey: 'set1' | 'set2', slotIndex: number) => Promise<void>;
  /**
   * Insert a "no photo" placeholder at `slotIndex` (turning-point mode), holding
   * the slot position so the SP/TP/FP numbering of surrounding photos stays
   * correct when a photo is missing. No-op if the set is already at capacity.
   */
  addPlaceholderToSet: (setKey: 'set1' | 'set2', slotIndex: number) => Promise<void>;
  demoteSlotToCandidate: (setKey: 'set1' | 'set2', photoId: string) => Promise<void>;
  setCandidateFlag: (photoId: string, flag: CandidateFlag) => Promise<void>;
  /**
   * Take over the letters of the map for all photos at once, wherever they are.
   * Returns whether anything changed. See `applyMapLabels`.
   */
  applyMapLabels: (labels: MapLabels) => Promise<boolean>;
  /**
   * Set the display filename in place. Called by `useMapPicksSync` when
   * map-corridors renames a `pm-` photo after it's already been handed
   * off. One-way; map is authoritative for pm- filenames.
   */
  setCandidateFilename: (photoId: string, filename: string) => Promise<void>;
  updateCandidatePhotoState: (photoId: string, canvasState: Partial<ApiPhoto['canvasState']>) => Promise<void>;
  /**
   * Delete a specific subset of candidate ids — session entries removed AND
   * their OPFS files freed. Rethrows when any OPFS deletion fails so callers
   * (e.g. the post-export cleanup dialog) can keep their UI open and surface
   * the failure. Snapshot-id targeted variant of `clearAllCandidates`
   * (PR #62 review CRIT-3, IMP-4).
   *
   * Returns `{ deleted, skipped }` so callers can distinguish a real cleanup
   * from snapshot-drift: when every snapshot id was promoted to a slot
   * between dialog-open and confirm, `deleted === 0 && skipped === N` and
   * the dialog should tell the user instead of claiming success silently
   * (PR #62 review I6).
   */
  deleteCandidates: (photoIds: string[]) => Promise<{ deleted: number; skipped: number }>;
  clearAllCandidates: () => Promise<void>;
  
  // Storage
  storageStats: StorageStats | null;
  
  // Utilities
  clearError: () => void;
  refreshCompetitions: () => Promise<void>;
  /**
   * Wait for the saves in progress, retry what failed and apply any deferred
   * `competitions-index.json` patch. Never rejects. Resolves to what is STILL
   * not on disk, or null when everything is: a caller that is about to discard
   * the page or the session must look at it (LPH-02).
   * Fired on pagehide / visibility-hidden / leaving the editor, and before
   * competition create / switch / delete.
   */
  flushPersistence: () => Promise<SaveProblem | null>;
  getSessionStats: () => SessionStats;
  updateStorageStats: () => Promise<void>;
}

export function useCompetitionSystem(): UseCompetitionSystemResult {
  const { t } = useI18n();
  const [currentCompetition, setCurrentCompetition] = useState<Competition | null>(null);
  const [competitions, setCompetitions] = useState<CompetitionMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);

  // THE authoritative session. Every operation reads it and replaces it
  // synchronously through `publishCompetition`; React state only renders it and
  // storage only follows it.
  //
  // WHY one source: there used to be three (this ref, React state set after the
  // write finished, and an effect copying state back into the ref). A save that
  // ended late put its older snapshot back, and the next edit was built on it:
  // titles, whole photo batches and mode switches were lost that way (LPH-N01,
  // LPH-01, STO-04; 2026-12-23). Do not add another writer.
  const currentCompetitionRef = useRef<Competition | null>(null);

  const [startupFailure, setStartupFailure] = useState<StartupFailure | null>(null);
  const [saveProblem, setSaveProblem] = useState<SaveProblem | null>(null);
  // Mirror, so a flush can ask "is something unsaved?" without waiting for a render.
  const saveProblemRef = useRef<SaveProblem | null>(null);
  // Photo additions running now; a counter because imports can overlap, and
  // because a tray import counts its hashing and, nested in it, its save.
  const [photoSavesRunning, setPhotoSavesRunning] = useState(0);
  // Photos removed from the session whose removal is not on disk yet. Their
  // files may go only after it is, or a reload would list photos without a
  // picture (LPH-16).
  const bytesToFreeRef = useRef(new Set<string>());
  // Additions and saves still running. A flush has to wait for their outcome:
  // `saveProblem` knows nothing yet about a photo whose write is about to fail.
  const runningSavesRef = useRef(new Set<Promise<unknown>>());
  // The same number for the screen: a ref does not render. Every write goes
  // through `trackSave`, so 0 here really means that no write is pending.
  const [savesRunning, setSavesRunning] = useState(0);
  // Whether the open competition was written at least once in this visit.
  const [savedInVisit, setSavedInVisit] = useState(false);

  /** Register `work` with `settleRunningSaves` until it ends; returns `work`. */
  const trackSave = useCallback(<T,>(work: Promise<T>): Promise<T> => {
    const running = runningSavesRef.current;
    const done = () => {
      running.delete(work);
      setSavesRunning(running.size);
    };
    running.add(work);
    setSavesRunning(running.size);
    work.then(done, done);
    return work;
  }, []);

  /** Resolve once no save is running, including ones started while waiting. */
  const settleRunningSaves = useCallback(async () => {
    while (runningSavesRef.current.size > 0) await Promise.allSettled(runningSavesRef.current);
  }, []);

  /** Record what is unsaved, for the screen and for the next flush. */
  const publishSaveProblem = useCallback((problem: SaveProblem | null) => {
    saveProblemRef.current = problem;
    setSaveProblem(problem);
  }, []);

  /**
   * Make `next` the live competition, immediately. The ONLY place that writes
   * the ref or the state. Leaving a competition also drops its save bookkeeping.
   */
  const publishCompetition = useCallback((next: Competition | null) => {
    if (next?.id !== currentCompetitionRef.current?.id) {
      bytesToFreeRef.current.clear();
      publishSaveProblem(null);
      setSavedInVisit(false);
    }
    currentCompetitionRef.current = next;
    setCurrentCompetition(next);
  }, [publishSaveProblem]);

  const getLiveCompetition = useCallback(() => currentCompetitionRef.current, []);

  /**
   * Close the open competition when it was deleted on the start page, and say
   * so. Resolves to whether that happened. Keeping it open would let the user go
   * on working on something that cannot be stored any more (2026-12-28).
   */
  const closeIfDeleted = useCallback(async (): Promise<boolean> => {
    const id = currentCompetitionRef.current?.id;
    if (!id || !await competitionService.wasDeleted(id)) return false;
    const open = currentCompetitionRef.current;
    if (open?.id !== id) return false;
    setStartupFailure('not-found');
    publishCompetition(null);
    revokeSessionBlobUrls(open.session);
    return true;
  }, [publishCompetition]);

  // The start-up run in progress. React StrictMode mounts twice; two parallel
  // runs on empty storage would each create a first competition.
  const startupRunRef = useRef<Promise<void> | null>(null);
  // Newest requested mode, so a slow switch cannot override a later click.
  const requestedModeRef = useRef<ApiPhotoSession['mode'] | null>(null);

  // Read external competition ID from URL (set by desktop launcher)
  const externalCompetitionId = (() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('competitionId') || null;
    } catch {
      return null;
    }
  })();

  // Discipline drives the default track-set title (precision uses
  // "SP - FP" because set2 is hidden; rally splits via "SP - TPX" /
  // "TPX - FP"). Read once at hook init — the URL doesn't change at
  // runtime in the desktop launcher.
  // NOTE: this value is not merely cosmetic — `migrateLegacyPrecisionTitles`
  // below PERSISTS track-set titles based on it, so a wrong default corrupts
  // the competition rather than just mislabelling it. That is why the fallback
  // is resolved before React mounts (see utils/resolveBootDiscipline).
  const isPrecisionDiscipline = resolveDiscipline(typeof window !== 'undefined' ? window.location.search : '') === 'precision';

  // Kept with its competition, so the message never shows over another one.
  const [returnedPhotos, setReturnedPhotos] = useState<{ competitionId: string; count: number } | null>(null);
  const dismissReturnedFromSet2 = useCallback(() => setReturnedPhotos(null), []);

  /**
   * Whether competition `id` is precision beyond doubt, which moving photos out
   * of set 2 needs: in a rally competition they are the second answer sheet.
   *
   * `isPrecisionDiscipline` alone is not enough. It comes from the address, and an
   * old bookmark, the Back button after changing the discipline on the start
   * page, or an address without a competition can carry the discipline of another
   * moment or another competition. So three sources count, in this order:
   *  1. the competitions list has the last word, both ways;
   *  2. when it records nothing, the discipline in the address, for the
   *     competition the address names;
   *  3. when the address has no discipline, the one in the map session of that
   *     competition, read at start (`resolveBootDiscipline`). The user chose it in
   *     Photo Placement, so it is no guess. The desktop app opens the editor by such
   *     an address when the list has no discipline.
   * 2 and 3 are already merged in `isPrecisionDiscipline`; the comparison with the
   * id in the address is what ties them to this competition.
   */
  const isSurelyPrecision = useCallback(async (id: string): Promise<boolean> => {
    if (!isPrecisionDiscipline) return false;
    try {
      const index = await competitionService.getCompetitionsIndex();
      const recorded = index.competitions.find(c => c.id === id)?.discipline;
      return recorded ? recorded === 'precision' : id === externalCompetitionId;
    } catch {
      return false; // Not known now; the next opening tries again.
    }
  }, [isPrecisionDiscipline, externalCompetitionId]);

  // What a precision competition saved by an older version needs before it is
  // shown. Both steps are no-ops once done, so it is written only the first time:
  //  - titles from before feedback 2026-04-26 #1 still carry the rally pair
  //    (`SP - TPX` / `TPX - FP`); see `migrateLegacyPrecisionTitles` for the
  //    exact-match rule that protects titles the user typed;
  //  - photos in set 2, which precision neither shows nor prints, go back to the
  //    tray (LPH-14, 2026-12-29).
  const migrateLoadedCompetition = useCallback(async (competition: Competition | null): Promise<Competition | null> => {
    if (!competition) return competition;
    const { session: titled } = migrateLegacyPrecisionTitles(competition.session, isPrecisionDiscipline);
    const { session, returned } = await isSurelyPrecision(competition.id)
      ? returnSet2ToTray(titled)
      : { session: titled, returned: 0 };
    if (session === competition.session) return competition;
    // The copies in the mode buckets have image links of their own.
    collectOrphanedBlobUrls(competition.session, session).forEach(url => URL.revokeObjectURL(url));
    if (returned > 0) setReturnedPhotos({ competitionId: competition.id, count: returned });
    const migrated: Competition = {
      ...competition,
      session,
      lastModified: new Date().toISOString(),
    };
    try {
      await competitionService.updateCompetition(migrated);
    } catch (err) {
      // Non-fatal: the user works with the corrected session, the next edit or
      // flush writes it, and if neither happens the next load repeats it.
      console.warn('[useCompetitionSystem] persist of precision migration failed (non-fatal):', err);
    }
    return migrated;
  }, [isPrecisionDiscipline, isSurelyPrecision]);

  // Generate default competition name using i18n
  const getDefaultCompetitionName = useCallback((competitionCount?: number) => {
    const count = competitionCount !== undefined ? competitionCount : competitions.length + 1;
    return t('competition.numbered', { number: count });
  }, [t, competitions.length]);

  /**
   * Open the active competition, or create the first one when there are none.
   *
   * Creates ONLY on empty storage. When competitions exist but the active one
   * cannot be read, it throws instead: opening an empty one in its place made
   * people believe their photos were gone (STO-06).
   */
  const openDefaultCompetition = useCallback(async () => {
    const index = await competitionService.getCompetitionsIndex();
    if (index.competitions.length === 0) {
      const name = getDefaultCompetitionName(1);
      publishCompetition(
        await competitionService.createCompetition(name, makeEmptySession(name, isPrecisionDiscipline)),
      );
      return;
    }
    const target = index.competitions.find(c => c.id === index.activeCompetitionId) ?? index.competitions[0];
    const competition = await migrateLoadedCompetition(await competitionService.getCompetition(target.id));
    if (!competition) throw new StartupError('unreadable');
    publishCompetition(competition);
  }, [getDefaultCompetitionName, isPrecisionDiscipline, migrateLoadedCompetition, publishCompetition]);

  /**
   * Open the competition named in the address. Never falls back to another one:
   * the map works with the id from the same address, so the two apps would then
   * edit different competitions without the user noticing.
   *
   * It becomes the active one only once it has been read. Otherwise a damaged
   * competition opened by link would also be what the next start without an id
   * tries to open, instead of the good one used before.
   */
  const openRequestedCompetition = useCallback(async (id: string) => {
    const index = await competitionService.getCompetitionsIndex();
    if (!index.competitions.some(c => c.id === id)) throw new StartupError('not-found');
    const competition = await migrateLoadedCompetition(await competitionService.getCompetition(id));
    if (!competition) throw new StartupError('unreadable');
    await competitionService.setActiveCompetition(id);
    publishCompetition(competition);
  }, [migrateLoadedCompetition, publishCompetition]);

  /**
   * Start-up: migrate old data if needed, then open a competition. Always ends
   * with either a competition or a `startupFailure`, never with neither.
   */
  const initialize = useCallback((): Promise<void> => {
    startupRunRef.current ??= (async () => {
      try {
        setLoading(true);
        setError(null);
        setStartupFailure(null);

        // Migration swallows its own errors; a storage fault shows up again in
        // the open step below. Count of 1: it creates the first competition.
        const migrationResult = await migrationService.performMigration(() => getDefaultCompetitionName(1));
        if (migrationResult.migrated) console.log('Migration completed:', migrationResult.message);

        if (externalCompetitionId) await openRequestedCompetition(externalCompetitionId);
        else await openDefaultCompetition();

        await refreshCompetitions();
      } catch (err) {
        console.error('Failed to initialize competition system:', err);
        setStartupFailure(startupFailureFrom(err));
      } finally {
        setLoading(false);
        startupRunRef.current = null;
      }
    })();
    return startupRunRef.current;
    // Start-up runs once per page and on an explicit retry. Following the
    // identity of `t` or the competitions list would reopen the competition in
    // the middle of editing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Run initialization on mount
  useEffect(() => {
    void initialize();
  }, [initialize]);

  // Load competitions list
  const refreshCompetitions = useCallback(async () => {
    try {
      const index = await competitionService.getCompetitionsIndex();
      setCompetitions(index.competitions);
    } catch (err) {
      console.error('Failed to load competitions:', err);
    }
  }, []);

  // Load storage stats after initialization
  useEffect(() => {
    if (!loading && currentCompetition !== null) {
      // DRY: reuse updateStorageStats helper
      updateStorageStats();
    }
  }, [loading, currentCompetition]);

  /**
   * Delete the files of photos whose removal is now on disk. Skips any id the
   * live session lists again. Failures only cost space, so they are logged.
   */
  const freeRemovedPhotoBytes = useCallback(async (competitionId: string) => {
    const session = currentCompetitionRef.current?.session;
    const ids = [...bytesToFreeRef.current].filter(id => !session || !isPhotoReferencedInSession(session, id));
    bytesToFreeRef.current.clear();
    if (ids.length === 0) return;
    try {
      await competitionService.deletePhotosByIds(competitionId, ids);
    } catch (err) {
      console.warn('[useCompetitionSystem] deleting removed photo files failed:', err);
    }
  }, []);

  /**
   * Write `competition` to disk and report the outcome through `saveProblem`.
   * Resolves to true when `session.json` is written (single photos may still be
   * listed as unsaved), false when it is not. Never throws.
   *
   * A failure does NOT undo the edit. Undoing was what let two failed saves
   * leave half-undone state behind (LPH-N11), and it threw away the user's work
   * for a fault that is often temporary. The edit stays, marked unsaved, with a
   * retry, and the next successful save of any kind includes it.
   */
  const persistCompetition = useCallback((competition: Competition): Promise<boolean> => trackSave((async () => {
    try {
      const { unsavedPhotos } = await competitionService.updateCompetition(competition);
      const live = currentCompetitionRef.current;
      if (live?.id !== competition.id) return true;
      // A photo removed while its write was failing is not a problem any more.
      const photos = unsavedPhotos.filter(p => isPhotoReferencedInSession(live.session, p.id));
      publishSaveProblem(photos.length > 0 ? { sessionFailed: false, photos } : null);
      setSavedInVisit(true);
      await freeRemovedPhotoBytes(competition.id);
      return true;
    } catch (err) {
      console.error('Failed to save competition:', err);
      if (await closeIfDeleted()) return false;
      // Only the newest snapshot speaks for the session: an older one that
      // failed is contained in the newer save, whose own result follows.
      if (currentCompetitionRef.current === competition) {
        publishSaveProblem({ sessionFailed: true, photos: saveProblemRef.current?.photos ?? [] });
      }
      return false;
    }
  })()), [freeRemovedPhotoBytes, publishSaveProblem, trackSave]);

  const retrySave = useCallback(async () => {
    const live = currentCompetitionRef.current;
    if (live) await persistCompetition(live);
  }, [persistCompetition]);

  /**
   * Force every write still owed out to disk, including a retry of work that
   * failed to save earlier. Resolves to what is still unsaved, or null.
   *
   * Never rejects: `pagehide` and visibility-hidden have nobody to tell. Every
   * other caller decides from the result whether it may go on.
   */
  const flushPersistence = useCallback(async (): Promise<SaveProblem | null> => {
    await settleRunningSaves();
    try {
      await competitionService.flushPendingWrites();
    } catch (err) {
      console.warn('[useCompetitionSystem] flushPersistence failed (non-fatal):', err);
    }
    // After the drain, not before: the drain may have written the very payload
    // the alert is about, and only a save through `persistCompetition` clears
    // the alert and frees removed files.
    if (saveProblemRef.current) await retrySave();
    // The page stayed editable meanwhile.
    await settleRunningSaves();
    return saveProblemRef.current;
  }, [retrySave, settleRunningSaves]);

  /**
   * Flush before the open competition is replaced by another one. Resolves to
   * false, with a message on screen, when something still could not be saved:
   * the unsaved photos exist only in memory and replacing the session would
   * destroy them.
   */
  const flushBeforeReplacing = useCallback(async (): Promise<boolean> => {
    if (!await flushPersistence()) return true;
    setError(t('errors.saveBeforeSwitching'));
    return false;
  }, [flushPersistence, t]);

  /**
   * Put `next` in place of the open competition. Resolves to false, with the
   * open one kept and a message on screen, when it has unsaved work.
   *
   * WHY check again: the open competition stays editable while the next one
   * loads, so photos pasted or sent from the map in that window may have failed
   * to save after the first flush. Nothing is awaited between this check and
   * the replacement.
   */
  const replaceCompetition = useCallback(async (next: Competition): Promise<boolean> => {
    const owesWork = runningSavesRef.current.size > 0 || saveProblemRef.current !== null;
    if (owesWork && !await flushBeforeReplacing()) {
      revokeSessionBlobUrls(next.session);
      return false;
    }
    // Read now, so that pictures added during the wait are released as well.
    const previous = currentCompetitionRef.current;
    publishCompetition(next);
    if (previous) revokeSessionBlobUrls(previous.session);
    return true;
  }, [flushBeforeReplacing, publishCompetition]);

  // Competition Management Functions
  const createNewCompetition = useCallback(async (name?: string) => {
    try {
      setLoading(true);
      setError(null);
      if (!await flushBeforeReplacing()) return;

      const competitionName = name || getDefaultCompetitionName();
      const previous = currentCompetitionRef.current;
      const newCompetition = await competitionService.createCompetition(
        competitionName, makeEmptySession(competitionName, isPrecisionDiscipline),
      );
      if (await replaceCompetition(newCompetition)) {
        track('competition_created', { total: countBucket(competitions.length + 1) });
      } else {
        // Refused: take the new, empty competition back. Best-effort, because
        // the disk that just refused photos may refuse this too, and the
        // message about the unsaved work matters more than an empty entry.
        try {
          await competitionService.deleteCompetition(newCompetition.id);
          if (previous) await competitionService.setActiveCompetition(previous.id);
        } catch (err) {
          console.warn('[useCompetitionSystem] removing the unused new competition failed:', err);
        }
      }
      await refreshCompetitions();
    } catch (err) {
      console.error('Failed to create competition:', err);
      setError(t('errors.competitionCreateFailed'));
    } finally {
      setLoading(false);
    }
  }, [competitions.length, getDefaultCompetitionName, refreshCompetitions, flushBeforeReplacing, replaceCompetition, isPrecisionDiscipline, t]);

  const switchToCompetition = useCallback(async (id: string) => {
    try {
      setLoading(true);
      setError(null);
      if (!await flushBeforeReplacing()) return;

      const previous = currentCompetitionRef.current;
      await competitionService.setActiveCompetition(id);
      const competition = await migrateLoadedCompetition(
        await competitionService.getCompetition(id),
      );
      if (!competition) {
        // Stay where we are, and make that true for the next start as well.
        if (previous) await competitionService.setActiveCompetition(previous.id);
        throw new StartupError('unreadable');
      }
      if (await replaceCompetition(competition)) {
        track('competition_selected');
      } else if (previous) {
        // Refused: the next start must open the competition that stayed open.
        await competitionService.setActiveCompetition(previous.id);
      }
      await refreshCompetitions();
    } catch (err) {
      console.error('Failed to switch competition:', err);
      setError(t('errors.competitionLoadFailed'));
    } finally {
      setLoading(false);
    }
  }, [refreshCompetitions, flushBeforeReplacing, replaceCompetition, migrateLoadedCompetition, t]);

  const deleteCompetition = useCallback(async (id: string) => {
    try {
      setLoading(true);
      setError(null);

      // Drain first: any payload still owed for OTHER competitions must land
      // before the delete's tombstone runs, and one owed for THIS competition
      // is dropped by that tombstone rather than resurrecting the directory.
      await flushPersistence();

      await competitionService.deleteCompetition(id);
      track('competition_deleted');

      // If we deleted the current competition, open the new active one
      const previous = currentCompetitionRef.current;
      if (previous?.id === id) {
        try {
          await openDefaultCompetition();
        } catch (err) {
          // Nothing left to show: hand over to the start-up error screen, which
          // offers a retry and the way back.
          console.error('Failed to open a competition after a delete:', err);
          publishCompetition(null);
          setStartupFailure(startupFailureFrom(err));
        }
        revokeSessionBlobUrls(previous.session);
      }

      await refreshCompetitions();
    } catch (err) {
      console.error('Failed to delete competition:', err);
      // The service error is English and carries only the technical id, so it
      // goes to the console; the user gets the name they clicked on. The id is
      // a last resort for a competition missing from the loaded list.
      const name = competitions.find(c => c.id === id)?.name ?? id;
      setError(t('errors.competitionDeleteFailed', { name }));
    } finally {
      setLoading(false);
    }
  }, [competitions, refreshCompetitions, flushPersistence, openDefaultCompetition, publishCompetition, t]);

  // Session Operations (proxied to current competition)

  /**
   * Apply one edit. The updater receives the LIVE session and its result is
   * live before this function first awaits, so calls made back to back — by a
   * fast user or by `syncMapPicksOnce` — always build on each other. Any rule
   * about the session (capacity above all) must therefore be decided inside the
   * updater, where nothing can change between the check and the edit.
   *
   * An updater that returns its argument unchanged means "nothing to do":
   * nothing is published or written.
   *
   * `addsPhotos` marks edits that write image files, for the saving indicator.
   *
   * Resolves once the edit is saved or has failed to: true when `session.json`
   * on disk includes it, false otherwise (see `saveProblem`).
   */
  const updateCurrentCompetition = useCallback(async (
    updater: (session: ApiPhotoSession) => ApiPhotoSession,
    options?: { addsPhotos?: boolean }
  ): Promise<boolean> => {
    const current = currentCompetitionRef.current;
    if (!current) return false;

    const originalSession = current.session;
    let updatedSession: ApiPhotoSession;
    try {
      updatedSession = updater(originalSession);
    } catch (err) {
      console.error('Failed to update competition:', err);
      setError(t('errors.updateFailed'));
      return false;
    }
    if (updatedSession === originalSession) return true;

    // Whether storage usage may have moved. Id-and-order comparison, O(n) with
    // no allocation, because this runs on every slider commit.
    const photosChanged =
      !samePhotoIds(originalSession.sets.set1.photos, updatedSession.sets.set1.photos) ||
      !samePhotoIds(originalSession.sets.set2.photos, updatedSession.sets.set2.photos) ||
      !samePhotoIds(originalSession.candidates?.photos ?? [], updatedSession.candidates?.photos ?? []);

    const updatedCompetition: Competition = {
      ...current,
      session: updatedSession,
      lastModified: new Date().toISOString(),
      photoCount: updatedSession.sets.set1.photos.length + updatedSession.sets.set2.photos.length
    };
    publishCompetition(updatedCompetition);

    if (options?.addsPhotos) setPhotoSavesRunning(n => n + 1);
    let saved: boolean;
    try {
      saved = await persistCompetition(updatedCompetition);
    } finally {
      if (options?.addsPhotos) setPhotoSavesRunning(n => n - 1);
    }

    // Update storage stats after any photo changes
    if (photosChanged) {
      try {
        const stats = await competitionService.getStorageStats();
        setStorageStats(stats);
      } catch (err) {
        console.warn('Failed to update storage stats:', err);
      }
    }
    return saved;
  }, [persistCompetition, publishCompetition, t]);

  /**
   * Take over a name changed on the start page while this page was not looked
   * at. The normal way back loads the editor again and reads it anyway; this
   * covers a second tab and the browser's back button, which can bring back the
   * page exactly as it was left. Without it the bar and the PDF header would
   * carry the old name (2026-12-28).
   */
  const adoptNameFromIndex = useCallback(async () => {
    // `persistCompetition` recognises its own snapshot by identity when it
    // reports a failure, so the session is not replaced under a running save.
    await settleRunningSaves();
    const id = currentCompetitionRef.current?.id;
    if (!id) return;
    try {
      if (await closeIfDeleted()) return;
      const index = await competitionService.getCompetitionsIndex();
      const name = index.competitions.find(c => c.id === id)?.name;
      const live = currentCompetitionRef.current;
      if (!name || !live || live.id !== id || live.name === name) return;
      // A save started during the read: leave it alone, the next return retries.
      if (runningSavesRef.current.size > 0) return;
      publishCompetition({ ...live, name, session: { ...live.session, competition_name: name } });
    } catch (err) {
      console.warn('[useCompetitionSystem] reading the current name failed:', err);
    }
  }, [closeIfDeleted, publishCompetition, settleRunningSaves]);

  useEffect(() => watchPageReturn(() => void adoptNameFromIndex()), [adoptNameFromIndex]);

  /**
   * Free the files of photos an edit removed. `saved` is that edit's result:
   * when the removal is not on disk yet, the files are kept and freed after the
   * save that finally includes it. Returns the ids that could not be deleted. A file
   * the map still needs stays, see `photosKeptForMap`; the map then deletes it.
   */
  const deletePhotoBytes = useCallback(async (
    competitionId: string, photoIds: string[], saved: boolean,
  ): Promise<{ failed: string[] }> => {
    if (saved) return competitionService.deletePhotosByIds(competitionId, photoIds);
    photoIds.forEach(id => bytesToFreeRef.current.add(id));
    return { failed: [] };
  }, []);

  /**
   * Build a fresh ApiPhoto from a File. Shared by slot-add and candidate-add
   * paths so the canvasState/blob-URL/id construction stays in one place.
   * `flag` is only set on the candidate path.
   */
  const filesToPhotos = useCallback((files: File[], sessionIdLocal: string, flag?: CandidateFlag): ApiPhoto[] => {
    return files.map((file) => ({
      // `randomUUID` is unavailable on insecure origins and in older
      // WebViews, hence the feature test and the timestamp+random fallback.
      id: (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
        ? crypto.randomUUID()
        : `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sessionId: sessionIdLocal,
      url: URL.createObjectURL(file),
      filename: file.name,
      canvasState: {
        position: { x: 0, y: 0 },
        scale: 1,
        brightness: 0,
        contrast: 1,
        sharpness: 0,
        whiteBalance: { temperature: 0, tint: 0, auto: false },
        labelPosition: 'bottom-left' as const,
      },
      label: '',
      ...(flag !== undefined ? { flag } : {}),
    }));
  }, []);

  /**
   * Append files into the candidate pool. Used directly by the tray dropzone
   * and indirectly by `addPhotosToSet` via the smart-drop heuristic when a
   * slot batch exceeds remaining capacity. New candidates start as `neutral`.
   */
  const addPhotosToCandidates = useCallback(async (files: File[]): Promise<{ added: number; duplicates: number }> => {
    const session = currentCompetitionRef.current?.session;
    if (!session) {
      setError(t('errors.noActiveCompetition'));
      return { added: 0, duplicates: 0 };
    }
    if (files.length === 0) return { added: 0, duplicates: 0 };
    // Reading and hashing a large batch takes a while before the save starts, so
    // the wait is shown from here. An idle screen invites importing them again.
    setPhotoSavesRunning(n => n + 1);
    try {
      // ADR-020 re-import dedup: skip any file whose bytes match a photo already
      // anywhere in the session (tray or any set) or repeat within this batch, so a
      // duplicate never creates a second candidate. The original is left untouched.
      // Tracked: until the hashing ends these files are in no session, and leaving
      // the editor would drop them without a word.
      const { fresh } = await trackSave(partitionFilesByContentHash(files, collectSessionContentHashes(session)));
      let added = 0;
      await updateCurrentCompetition(live => {
        // Hashing took a while; the same file may have arrived in the meantime.
        const known = collectSessionContentHashes(live);
        const wanted = fresh.filter(f => !known.has(f.contentHash));
        added = wanted.length;
        if (added === 0) return live;
        // filesToPhotos preserves order, so zip the precomputed hashes back on.
        const newPhotos = filesToPhotos(wanted.map(f => f.file), live.id, 'neutral')
          .map((p, i) => ({ ...p, contentHash: wanted[i].contentHash }));
        return {
          ...live,
          version: live.version + 1,
          updatedAt: new Date().toISOString(),
          candidates: { photos: [...(live.candidates?.photos ?? []), ...newPhotos] },
        };
      }, { addsPhotos: true });
      return { added, duplicates: files.length - added };
    } finally {
      setPhotoSavesRunning(n => n - 1);
    }
  }, [updateCurrentCompetition, filesToPhotos, trackSave, t]);

  /**
   * Insert / replace a pre-built ApiPhoto. The bytes live in OPFS at
   * `competitions/{compId}/photos/{photoId}` already (writer side is
   * map-corridors' importPhotosToStorage). We only mutate the session
   * JSON. Idempotent by `photo.id` so re-syncs from useMapPicksSync
   * don't duplicate.
   */
  const addExistingCandidate = useCallback(async (photo: ApiPhoto) => {
    await updateCurrentCompetition(session => {
      // Removed by the user while the sync was reading the picture (2026-12-29).
      if (isRemovedMapPhoto(session, photo.id)) {
        URL.revokeObjectURL(photo.url);
        return session;
      }
      const existing = session.candidates?.photos ?? [];
      // Revoke the displaced photo's blob URL before dropping its
      // reference. Without this, every re-sync of the same id (the
      // common case in the bidirectional handoff) leaks one URL per
      // visibility-change. The check guards against same-URL reuse and
      // non-blob URLs (data: / http: from older session shapes).
      const previous = existing.find(p => p.id === photo.id);
      if (
        previous &&
        previous.url &&
        previous.url !== photo.url &&
        previous.url.startsWith('blob:')
      ) {
        try { URL.revokeObjectURL(previous.url); } catch { /* best-effort */ }
      }
      const filtered = existing.filter(p => p.id !== photo.id);
      // Preserve sessionId so the photo is consistent with the rest of
      // the pool (the caller often doesn't know it).
      const normalized: ApiPhoto = { ...photo, sessionId: session.id };
      return {
        ...session,
        version: session.version + 1,
        updatedAt: new Date().toISOString(),
        candidates: { photos: [...filtered, normalized] },
      };
    });
  }, [updateCurrentCompetition]);

  /**
   * Auto-route a freshly-imported map-corridors pick into the sets of its
   * discipline (`pick-track` → track sets, `pick-turning` → turning sets)
   * instead of the candidate tray. Used by `useMapPicksSync` on first import.
   * Delegates the placement decision (set1→set2→tray spillover, active vs.
   * inactive mode bucket) to the pure `routeImportedPickIntoSets` helper, then
   * revokes the now-orphaned blob URL when the photo landed in an inactive
   * bucket (stored there with `url: ''`, like every other inactive-bucket
   * photo). Single source of truth for the fill/mode policy lives in the
   * helper so this stays a thin persistence wrapper.
   */
  const importPickToSets = useCallback(async (
    photo: ApiPhoto,
    targetMode: 'track' | 'turningpoint',
    desiredSet?: 'set1' | 'set2',
  ) => {
    let revokeUrl: string | undefined;
    await updateCurrentCompetition(session => {
      const result = routeImportedPickIntoSets(session, photo, targetMode, isPrecisionDiscipline, desiredSet);
      revokeUrl = result.revokeUrl;
      return result.session;
    });
    if (revokeUrl && revokeUrl.startsWith('blob:')) {
      try { URL.revokeObjectURL(revokeUrl); } catch { /* best-effort */ }
    }
  }, [updateCurrentCompetition, isPrecisionDiscipline]);

  /**
   * Carry out what one sync from the map says about sheets and removed photos, see
   * `utils/mapSyncRules`. Returns how many photos moved. A failed save is reported by
   * `saveProblem` like any other: the photos HAVE moved, it just is not on disk yet.
   */
  const applyMapPicks = useCallback(async (
    wishes: readonly MapPickWish[],
    sent: ReadonlySet<string>,
  ): Promise<number> => {
    const compId = currentCompetitionRef.current?.id;
    let moved = 0;
    let forgotten: string[] = [];
    const saved = await updateCurrentCompetition(session => {
      const result = applyMapPicksPure(session, wishes, sent, isPrecisionDiscipline);
      moved = result.moved;
      forgotten = result.forgotten.filter(id => !isPhotoReferencedInSession(result.session, id));
      return result.session;
    });
    if (compId && forgotten.length > 0) {
      try {
        await deletePhotoBytes(compId, forgotten, saved);
      } catch (err) {
        console.warn('applyMapPicks: deletePhotosByIds failed:', err);
      }
    }
    return moved;
  }, [updateCurrentCompetition, deletePhotoBytes, isPrecisionDiscipline]);

  /** The user leaves these photos where they are although the map wants them elsewhere. */
  const settleMapPlacement = useCallback(async (photoIds: readonly string[]) => {
    await updateCurrentCompetition(session => settlePlacement(session, photoIds));
  }, [updateCurrentCompetition]);

  /**
   * Add files to the active sheets, or send the WHOLE batch to the tray when it
   * does not fit — never silently split. See `routeDrop` and
   * docs/CANDIDATE_PHOTOS.md.
   *
   * `plan` says which files go where, or null for "does not fit". It runs
   * inside the updater, so it counts photos added a moment ago: two quick drops
   * used to be checked against the same old count and overfilled the set
   * (LPH-03, 2026-12-23).
   */
  const addPhotosWithinCapacity = useCallback(async (
    files: File[],
    plan: (session: ApiPhotoSession) => { set1: File[]; set2: File[] } | null,
  ): Promise<AddPhotosResult> => {
    let toTray = false;
    await updateCurrentCompetition(session => {
      const planned = plan(session);
      if (!planned) {
        toTray = true;
        return session;
      }
      if (files.length === 0) return session;
      const append = (set: ApiPhotoSet | undefined, added: File[]): ApiPhotoSet => ({
        ...(set ?? { title: '' }),
        photos: [...(set?.photos ?? []), ...filesToPhotos(added, session.id)],
      });
      return {
        ...session,
        version: session.version + 1,
        updatedAt: new Date().toISOString(),
        sets: {
          set1: append(session.sets?.set1, planned.set1),
          set2: append(session.sets?.set2, planned.set2),
        },
      };
    }, { addsPhotos: true });
    if (toTray) await addPhotosToCandidates(files);
    return { kind: 'ok', routedTo: toTray ? 'tray' : 'slot', count: files.length };
  }, [updateCurrentCompetition, filesToPhotos, addPhotosToCandidates]);

  /** Shared answer for an add while no competition is open. */
  const refuseWithoutCompetition = useCallback((): AddPhotosResult => {
    // PR #62 review I2: localised; surfaced instead of dropping files silently.
    const message = t('errors.noActiveCompetition');
    setError(message);
    return { kind: 'err', reason: 'no-competition', message };
  }, [t]);

  const addPhotosToSet = useCallback(async (files: File[], setKey: 'set1' | 'set2'): Promise<AddPhotosResult> => {
    const live = currentCompetitionRef.current?.session;
    if (!live) return refuseWithoutCompetition();
    // Precision has no set 2. The files are kept in the tray, where the user sees
    // them, instead of on a sheet that is never shown (LPH-14, 2026-12-29).
    if (isPrecisionDiscipline && setKey === 'set2') return addPhotosWithinCapacity(files, () => null);

    // A layout switch or an old session can leave a set above the current cap
    // (PR #62 review I2). Say so instead of quietly filling the tray. Layout
    // choice is fully manual (feedback 2026-05-12), so capacity follows
    // `getGridCapacity` strictly.
    const liveCount = live.sets?.[setKey]?.photos?.length ?? 0;
    const liveCapacity = getGridCapacity(live, isPrecisionDiscipline);
    if (liveCount > liveCapacity) {
      const message = t('errors.setOverCapacity', { current: liveCount, cap: liveCapacity });
      setError(message);
      return { kind: 'err', reason: 'over-capacity', message };
    }

    return addPhotosWithinCapacity(files, session => {
      const route = routeDrop({
        files,
        currentSlotCount: session.sets?.[setKey]?.photos?.length ?? 0,
        slotCapacity: getGridCapacity(session, isPrecisionDiscipline),
      });
      return route.kind === 'tray' ? null : { set1: [], set2: [], [setKey]: route.files };
    });
  }, [addPhotosWithinCapacity, refuseWithoutCompetition, isPrecisionDiscipline, t]);

  /**
   * Turning-point initial drop. Rally: distribute files across set1 (first 10)
   * and set2 (remainder) in one step. More than both pages hold goes to the
   * tray as a whole, and the result says so (PR #62 review I1). Precision has a
   * single page, so there it is an ordinary drop on set 1.
   */
  const addPhotosToTurningPoint = useCallback(async (files: File[]): Promise<AddPhotosResult> => {
    if (!currentCompetitionRef.current) return refuseWithoutCompetition();
    if (isPrecisionDiscipline) return addPhotosToSet(files, 'set1');
    return addPhotosWithinCapacity(files, session => {
      const count = (key: 'set1' | 'set2') => session.sets?.[key]?.photos?.length ?? 0;
      const result = distributeRallyDrop({
        files,
        layoutMode: session.layoutMode === 'portrait' ? 'portrait' : 'landscape',
        set1Count: count('set1'),
        set2Count: count('set2'),
      });
      if (!result.ok) return null;
      // `distributeRallyDrop` assumes turning-point pages. Check the session's
      // own capacity too, so no caller can overfill through this path.
      const capacity = getGridCapacity(session, isPrecisionDiscipline);
      const overfills = (key: 'set1' | 'set2', added: File[]) =>
        added.length > 0 && count(key) + added.length > capacity;
      if (overfills('set1', result.toSet1) || overfills('set2', result.toSet2)) return null;
      return { set1: result.toSet1, set2: result.toSet2 };
    });
  }, [addPhotosToSet, addPhotosWithinCapacity, refuseWithoutCompetition, isPrecisionDiscipline]);

  const removePhoto = useCallback(async (setKey: 'set1' | 'set2', photoId: string) => {
    const compId = currentCompetitionRef.current?.id;
    // Capture from inside the updater so the check runs against POST-mutation
    // state. The active mode bucket is mirrored alongside `sets` (PR #62
    // review IMP-3) so a mode-switch round-trip can't resurrect the photo;
    // `isPhotoReferencedInSession` then accurately reports whether the OTHER
    // mode bucket (or candidates, or the other set) still references the id.
    let referencedElsewhere = true;
    const saved = await updateCurrentCompetition(session => {
      const ensuredSets = {
        set1: session.sets?.set1 || { title: '', photos: [] },
        set2: session.sets?.set2 || { title: '', photos: [] }
      };
      const photoToRemove = ensuredSets[setKey]?.photos?.find(p => p.id === photoId);
      if (photoToRemove && typeof photoToRemove.url === 'string' && photoToRemove.url.startsWith('blob:')) {
        try { URL.revokeObjectURL(photoToRemove.url); } catch (err) {
          console.warn(`removePhoto: revoke failed for ${photoId}:`, err);
        }
      }

      const nextSets = {
        ...ensuredSets,
        [setKey]: {
          ...ensuredSets[setKey],
          photos: (ensuredSets[setKey].photos || []).filter(p => p.id !== photoId)
        }
      };
      const next: ApiPhotoSession = {
        ...session,
        version: session.version + 1,
        updatedAt: new Date().toISOString(),
        sets: nextSets,
      };
      // Mirror the slot removal into the active mode bucket (PR #62 review
      // IMP-3) — without this, `setsTrack`/`setsTurning` keep a stale entry,
      // `isPhotoReferencedInSession` stays truthy, and the OPFS file orphans
      // after a mode-switch round-trip.
      const modeKey = session.mode === 'track' ? 'setsTrack' : 'setsTurning';
      next[modeKey] = nextSets;
      // A photo from the map would come back with the next sync (2026-12-29).
      const remembered = photoToRemove ? rememberRemovedPhoto(next, photoToRemove, flagOnReturn(photoToRemove, session)) : next;
      referencedElsewhere = isPhotoReferencedInSession(remembered, photoId);
      return remembered;
    });
    // A photo from the map gets here only when nothing brings it back. Its file is
    // shared with the map, so `deletePhotosByIds` asks whether the map still has it:
    // deleting it regardless left fewer photos after the next "send" (feedback
    // 2026-06-19), never deleting it left files nobody uses.
    // Placeholders carry no OPFS file (url=''); a delete would throw a swallowed
    // NotFoundError. Skip the file-delete for them too.
    const isPlaceholder = photoId.startsWith(PLACEHOLDER_ID_PREFIX);
    if (compId && !referencedElsewhere && !isPlaceholder) {
      try {
        await deletePhotoBytes(compId, [photoId], saved);
      } catch (err) {
        // Per-photo cleanup is best-effort. The session entry is gone; an
        // orphan OPFS file is preferable to refusing the UX flow. The
        // cleanup dialog (CRIT-3) DOES surface failures because it deletes
        // explicit user-targeted ids; this single-photo path doesn't.
        console.warn('removePhoto: deletePhotosByIds failed:', err);
      }
    }
  }, [updateCurrentCompetition, deletePhotoBytes]);

  // ── Candidate pool operations ─────────────────────────────────────────────
  // All transitions delegate to the pure helpers in `candidateTransitions.ts`
  // so the branching logic is unit-testable and identical across the two
  // hook implementations. See docs/CANDIDATE_PHOTOS.md.

  /**
   * Take one photo out of the tray. `byMap` = the map does not send it any more; without
   * it the user removed it, which is remembered so that the next sync does not bring it
   * back (2026-12-29).
   */
  const takeCandidateOut = useCallback(async (photoId: string, { byMap }: { byMap: boolean }) => {
    const compId = currentCompetitionRef.current?.id;
    // Drop the in-memory thumb and bump the photo's epoch BEFORE anything
    // else. A generation still queued behind the tray's concurrency limiter
    // would otherwise pass its `stillCurrent()` check, repopulate the cache
    // and re-create `photos/thumbs/{id}.jpg` right after the delete below
    // removed it. Lives here rather than at the button that triggers it so
    // EVERY delete path is covered — see `deleteCandidates` for the bulk twin.
    invalidateCandidateThumb(photoId);
    // Capture POST-mutation reference state. Slots and candidates are
    // disjoint by construction, but the cross-bucket check is symmetric
    // with `removePhoto` (PR #62 review IMP-2) — if anything ever breaks
    // the invariant, this prevents the OPFS file from being deleted while
    // still referenced from a slot or mode bucket.
    let referencedElsewhere = true;
    const saved = await updateCurrentCompetition(session => {
      const target = session.candidates?.photos?.find(p => p.id === photoId);
      if (typeof target?.url === 'string' && target.url.startsWith('blob:')) {
        try { URL.revokeObjectURL(target.url); } catch (err) {
          console.warn(`removeCandidate: revoke failed for ${photoId}:`, err);
        }
      }
      const without = removeCandidatePure(session, photoId);
      const next = target && !byMap ? rememberRemovedPhoto(without, target, target.flag ?? 'pick') : without;
      referencedElsewhere = isPhotoReferencedInSession(next, photoId);
      return next;
    });
    // Free the OPFS file (PR #62 review C3). `saveNewPhotos` never prunes,
    // so without an explicit delete the file orphans and storage stats lie.
    // The file of a photo the map still has stays, see `photosKeptForMap`
    // (user feedback 2026-05-17: deleted here, it could not be sent again).
    // Placeholders carry no OPFS file (url=''); a delete would throw a swallowed
    // NotFoundError. Skip the file-delete for them too.
    const isPlaceholder = photoId.startsWith(PLACEHOLDER_ID_PREFIX);
    if (compId && !referencedElsewhere && !isPlaceholder) {
      try {
        await deletePhotoBytes(compId, [photoId], saved);
      } catch (err) {
        console.warn('removeCandidate: deletePhotosByIds failed:', err);
      }
    }
  }, [updateCurrentCompetition, deletePhotoBytes]);

  const removeCandidate = useCallback((photoId: string) => takeCandidateOut(photoId, { byMap: false }), [takeCandidateOut]);
  const dropUnsentCandidate = useCallback((photoId: string) => takeCandidateOut(photoId, { byMap: true }), [takeCandidateOut]);

  /**
   * Put the removed map photos back into Candidates, with their edits. The pictures are
   * loaded first; one that cannot be loaded shows that it is missing, as after opening.
   */
  const returnRemovedMapPhotos = useCallback(async () => {
    const start = currentCompetitionRef.current;
    if (!start) return;
    let urls = new Map<string, string>();
    try {
      urls = await competitionService.loadPhotoUrls(start.id, removedMapPhotos(start.session).map(p => p.id));
    } catch (err) {
      console.warn('[useCompetitionSystem] loading the removed photos failed:', err);
    }
    const used = new Set<string>();
    if (currentCompetitionRef.current?.id === start.id) {
      await updateCurrentCompetition(session => {
        const next = returnRemovedPhotos(session, urls);
        next.candidates?.photos.forEach(p => used.add(p.url));
        return next;
      });
    }
    // Links of photos that were returned or forgotten meanwhile.
    for (const url of urls.values()) if (!used.has(url)) URL.revokeObjectURL(url);
  }, [updateCurrentCompetition]);

  const promoteCandidateToSlot = useCallback(async (
    candidateId: string,
    setKey: 'set1' | 'set2',
    slotIndex: number,
  ) => {
    await updateCurrentCompetition(session => {
      // Precision has no set 2: leave the photo in the tray, where it is visible,
      // whoever asks (LPH-14, 2026-12-29).
      if (isPrecisionDiscipline && setKey === 'set2') return session;
      // Capacity gate: the pure helper trusts the caller, but `handleSendCandidateToSet`
      // passes `slotIndex = photos.length` which would silently APPEND past capacity
      // when the set is full (PR #62 review C1, contract violation vs.
      // docs/CANDIDATE_PHOTOS.md swap-on-full row). Clamp out-of-range indices to
      // `capacity - 1` so the helper's swap branch fires instead.
      const capacity = getGridCapacity(session, isPrecisionDiscipline);
      const safeIndex = slotIndex >= capacity
        ? Math.max(0, capacity - 1)
        : slotIndex < 0
          ? 0
          : slotIndex;
      // Placed by hand: the split on the map must not move it away again (2026-12-29).
      const placed = promoteCandidateToSlotPure(session, candidateId, setKey, safeIndex);
      const next = placed === session ? session : settlePlacement(placed, [candidateId]);
      // Mirror the slot mutation into the active mode bucket so a subsequent
      // mode switch doesn't resurrect pre-promotion state from the bucket.
      const modeKey = session.mode === 'track' ? 'setsTrack' : 'setsTurning';
      next[modeKey] = next.sets;
      return next;
    });
  }, [updateCurrentCompetition, isPrecisionDiscipline]);

  // Insert a "no photo" placeholder at a slot (turning-point only). Holds the
  // position so SP/TP/FP numbering stays correct. The pure helper splices +
  // mirrors into the active mode bucket; here we just gate on capacity and build
  // the localized placeholder. The placeholder has url='', so no image file is
  // ever written for it.
  const addPlaceholderToSet = useCallback(async (
    setKey: 'set1' | 'set2',
    slotIndex: number,
  ) => {
    await updateCurrentCompetition(session => {
      // Turning-point only (the UI button is hidden on track sheets); guard here
      // too so a stray call can't insert a placeholder into a track set. Both
      // checks run inside the updater, so two quick clicks cannot pass together.
      if (session.mode !== 'turningpoint') return session;
      if (isPrecisionDiscipline && setKey === 'set2') return session; // No such page.
      const capacity = getGridCapacity(session, isPrecisionDiscipline);
      if ((session.sets?.[setKey]?.photos?.length ?? 0) >= capacity) return session;
      const placeholder = createPlaceholderPhoto(session.id, t('photo.noPhotoFilename'));
      return insertPlaceholderIntoSet(session, setKey, slotIndex, placeholder);
    });
  }, [updateCurrentCompetition, isPrecisionDiscipline, t]);

  const demoteSlotToCandidate = useCallback(async (
    setKey: 'set1' | 'set2',
    photoId: string,
  ) => {
    await updateCurrentCompetition(session => {
      const next = demoteSlotToCandidatePure(session, setKey, photoId);
      const modeKey = session.mode === 'track' ? 'setsTrack' : 'setsTurning';
      next[modeKey] = next.sets;
      return next;
    });
  }, [updateCurrentCompetition]);

  const setCandidateFlag = useCallback(async (photoId: string, flag: CandidateFlag) => {
    await updateCurrentCompetition(session => setCandidateFlagPure(session, photoId, flag));
  }, [updateCurrentCompetition]);

  const applyMapLabels = useCallback(async (labels: MapLabels): Promise<boolean> => {
    let changed = false;
    await updateCurrentCompetition(session => {
      const next = applyMapLabelsPure(session, labels);
      changed = next !== session;
      return next;
    });
    return changed;
  }, [updateCurrentCompetition]);

  // One-way filename sync — map-corridors is authoritative for the
  // display name on `pm-` candidates. `useMapPicksSync` calls this when
  // it observes `existing.filename !== entry.filename` on an
  // already-inserted entry.
  const setCandidateFilename = useCallback(async (photoId: string, filename: string) => {
    await updateCurrentCompetition(session => {
      const existing = session.candidates?.photos ?? [];
      const next = existing.map(p => p.id === photoId ? { ...p, filename } : p);
      return { ...session, candidates: { photos: next } };
    });
  }, [updateCurrentCompetition]);

  const updateCandidatePhotoState = useCallback(async (photoId: string, canvasState: Partial<ApiPhoto['canvasState']>) => {
    await updateCurrentCompetition(session => updateCandidateCanvasStatePure(session, photoId, canvasState));
  }, [updateCurrentCompetition]);

  /**
   * Targeted candidate deletion (PR #62 review CRIT-3, IMP-4). The cleanup
   * dialog snapshots ids at open time and passes them here — adding more
   * candidates between dialog-open and confirm doesn't sweep them away.
   *
   * Rethrows when any per-id OPFS deletion fails, so the dialog can keep
   * itself open and surface the partial failure. The `removeCandidate`
   * single-id path remains best-effort (warning + swallow) because it's
   * invoked from per-click UI where a per-failure modal would be hostile.
   */
  const deleteCandidates = useCallback(async (photoIds: string[]): Promise<{ deleted: number; skipped: number }> => {
    if (photoIds.length === 0) return { deleted: 0, skipped: 0 };
    const compId = currentCompetitionRef.current?.id;
    const idsSet = new Set(photoIds);
    // Filter to ids that are STILL in the candidate pool — protects against
    // a race where a candidate was promoted to a slot between dialog-snapshot
    // and confirm. `isPhotoReferencedInSession` would catch this AFTER the
    // mutation too, but it's clearer to gate up front.
    const presentIds = (currentCompetitionRef.current?.session.candidates?.photos ?? [])
      .filter(p => idsSet.has(p.id))
      .map(p => p.id);
    // PR #62 review I6: `presentIds.length === 0` was previously a silent
    // no-op — the cleanup dialog closed with no feedback even though 0 of
    // N requested photos were deleted. Surface the snapshot-drift count.
    if (presentIds.length === 0) return { deleted: 0, skipped: photoIds.length };
    // Same epoch guard as `removeCandidate`, and the reason it matters MORE
    // here: the cleanup dialog and `clearAllCandidates` fire right after a bulk
    // import, when tens of generations are still queued two-at-a-time. Without
    // this, each of those still passes `stillCurrent()` and re-persists an
    // orphan thumb for a photo this call is deleting.
    for (const id of presentIds) invalidateCandidateThumb(id);
    let safeIds: string[] = [];
    const saved = await updateCurrentCompetition(session => {
      let next = session;
      for (const id of presentIds) {
        const target = next.candidates?.photos?.find(p => p.id === id);
        if (typeof target?.url === 'string' && target.url.startsWith('blob:')) {
          try { URL.revokeObjectURL(target.url); } catch (err) {
            console.warn(`deleteCandidates: revoke failed for ${id}:`, err);
          }
        }
        next = removeCandidatePure(next, id);
        // As in `removeCandidate`: photos from the map would come back.
        if (target) next = rememberRemovedPhoto(next, target, target.flag ?? 'pick');
      }
      // Only delete the OPFS files that no other container references —
      // protects against a promotion racing the delete (PR #62 review IMP-2).
      safeIds = presentIds.filter(id => !isPhotoReferencedInSession(next, id));
      return next;
    });
    if (compId && safeIds.length > 0) {
      const { failed } = await deletePhotoBytes(compId, safeIds, saved);
      if (failed.length > 0) {
        throw new Error(
          t('errors.candidateDeletePartialFailure', { failed: failed.length, total: safeIds.length })
        );
      }
    }
    return {
      deleted: presentIds.length,
      skipped: photoIds.length - presentIds.length,
    };
  }, [updateCurrentCompetition, deletePhotoBytes, t]);

  const clearAllCandidates = useCallback(async () => {
    const ids = (currentCompetitionRef.current?.session.candidates?.photos ?? []).map(p => p.id);
    await deleteCandidates(ids);
  }, [deleteCandidates]);

  const reorderPhotos = useCallback(async (setKey: 'set1' | 'set2', fromIndex: number, toIndex: number) => {
    await updateCurrentCompetition(session => {
      // Ensure sets structure is valid
      const ensuredSets = {
        set1: session.sets?.set1 || { title: '', photos: [] },
        set2: session.sets?.set2 || { title: '', photos: [] }
      };

      const photos = [...(ensuredSets[setKey].photos || [])];
      if (fromIndex < 0 || fromIndex >= photos.length || toIndex < 0 || toIndex >= photos.length) {
        return session; // Invalid indices, no change
      }

      // Remove photo from original position and insert at new position
      const [movedPhoto] = photos.splice(fromIndex, 1);
      photos.splice(toIndex, 0, movedPhoto);

      return {
        ...session,
        version: session.version + 1,
        updatedAt: new Date().toISOString(),
        sets: {
          ...ensuredSets,
          [setKey]: {
            ...ensuredSets[setKey],
            photos
          }
        }
      };
    });
  }, [updateCurrentCompetition]);

  const shufflePhotos = useCallback(async (target: 'set1' | 'set2' | 'both') => {
    await updateCurrentCompetition(session => {
      // Ensure sets structure is valid
      const ensuredSets = {
        set1: session.sets?.set1 || { title: '', photos: [] },
        set2: session.sets?.set2 || { title: '', photos: [] }
      };

      // Fisher-Yates shuffle
      const shuffle = <T,>(arr: T[]): T[] => {
        const result = [...arr];
        for (let i = result.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [result[i], result[j]] = [result[j], result[i]];
        }
        return result;
      };

      const newSets = { ...ensuredSets };
      if (target === 'set1' || target === 'both') {
        newSets.set1 = { ...ensuredSets.set1, photos: shuffle(ensuredSets.set1.photos || []) };
      }
      if (target === 'set2' || target === 'both') {
        newSets.set2 = { ...ensuredSets.set2, photos: shuffle(ensuredSets.set2.photos || []) };
      }

      return {
        ...session,
        version: session.version + 1,
        updatedAt: new Date().toISOString(),
        sets: newSets
      };
    });
  }, [updateCurrentCompetition]);

  const applySettingToAll = useCallback(async (setting: CanvasSetting, value: number, excludePhotoId?: string) => {
    await updateCurrentCompetition(session => {
      const normalized = {
        ...session,
        sets: {
          set1: session.sets?.set1 || { title: '', photos: [] },
          set2: session.sets?.set2 || { title: '', photos: [] },
        },
      };
      return applySettingToAllInSession(normalized, setting, value, excludePhotoId);
    });
  }, [updateCurrentCompetition]);

  // Sync label corner across every photo in both sets — see usePhotoSessionOPFS
  // for the canonical comment. This wrapper keeps the competition-system
  // surface symmetric with applySettingToAll.
  //
  // The explicit guard surfaces "no competition open" as a visible message
  // instead of letting `updateCurrentCompetition`'s early return swallow the
  // click. The button is also gated in AppApi via
  // `supportsApplyLabelPositionToAll`.
  const applyLabelPositionToAll = useCallback(async (position: LabelPosition, excludePhotoId?: string) => {
    if (!currentCompetitionRef.current) {
      setError(t('errors.noActiveCompetition'));
      return;
    }
    await updateCurrentCompetition(session => {
      const normalized = {
        ...session,
        sets: {
          set1: session.sets?.set1 || { title: '', photos: [] },
          set2: session.sets?.set2 || { title: '', photos: [] },
        },
      };
      return applyLabelPositionToAllInSession(normalized, position, excludePhotoId);
    });
  }, [updateCurrentCompetition, t]);

  const updatePhotoState = useCallback(async (setKey: 'set1' | 'set2', photoId: string, canvasState: Partial<ApiPhoto['canvasState']>) => {
    await updateCurrentCompetition(session => {
      // Ensure sets structure is valid
      const ensuredSets = {
        set1: session.sets?.set1 || { title: '', photos: [] },
        set2: session.sets?.set2 || { title: '', photos: [] }
      };
      
      return {
        ...session,
        version: session.version + 1,
        updatedAt: new Date().toISOString(),
        sets: {
          ...ensuredSets,
          [setKey]: {
            ...ensuredSets[setKey],
            photos: (ensuredSets[setKey].photos || []).map(p => 
              p.id === photoId ? { ...p, canvasState: { ...p.canvasState, ...canvasState } } : p
            )
          }
        }
      };
    });
  }, [updateCurrentCompetition]);

  const updateSetTitle = useCallback(async (setKey: 'set1' | 'set2', title: string) => {
    await updateCurrentCompetition(session => {
      const updatedSets = {
        ...session.sets,
        [setKey]: { ...session.sets[setKey], title }
      };

      // Auto-update Set 2 title when Set 1 matches the `SP - TP<N>` pattern
      // (track mode only). See `deriveSet2FromSet1` for the regex and the
      // `SP - TPX` placeholder exclusion.
      if (session.mode === 'track' && setKey === 'set1') {
        const derivedSet2 = deriveSet2FromSet1(title);
        if (derivedSet2 !== null) {
          updatedSets.set2 = { ...updatedSets.set2, title: derivedSet2 };
        }
      }

      return {
        ...session,
        version: session.version + 1,
        updatedAt: new Date().toISOString(),
        sets: updatedSets
      };
    });
  }, [updateCurrentCompetition]);

  const updateSetTitles = useCallback(async (titles: { set1?: string; set2?: string }) => {
    await updateCurrentCompetition(session => ({
      ...session,
      version: session.version + 1,
      updatedAt: new Date().toISOString(),
      sets: {
        ...session.sets,
        set1: titles.set1 !== undefined ? { ...session.sets.set1, title: titles.set1 } : session.sets.set1,
        set2: titles.set2 !== undefined ? { ...session.sets.set2, title: titles.set2 } : session.sets.set2
      }
    }));
  }, [updateCurrentCompetition]);

  /**
   * Switch between track and turning-point sheets.
   *
   * Anything slow (reading pictures the incoming sheets have no link for) runs
   * first; the switch itself is one ordinary edit of the live session, so
   * photos and titles still being saved are carried over (LPH-N01, STO-N07).
   */
  const updateSessionMode = useCallback(async (mode: 'track' | 'turningpoint') => {
    const start = currentCompetitionRef.current;
    if (!start) return;
    requestedModeRef.current = mode;
    if (start.session.mode === mode) return;

    const urls = new Map<string, string>();
    // Revoke links nobody took over, whichever way this function ends.
    const revokeAll = (list: Iterable<string>) => {
      for (const url of list) {
        try { URL.revokeObjectURL(url); } catch { /* best-effort */ }
      }
    };
    // While pictures load the user may click the other mode or open another
    // competition. The latest wish wins.
    const stillWanted = () =>
      requestedModeRef.current === mode && currentCompetitionRef.current?.id === start.id;
    // Repeated on the LIVE session until nothing new turns up: the map can put
    // another photo into the hidden sheets while the first ones load, and
    // nothing would give it a picture after the switch. Each id is tried once,
    // so an unreadable file cannot hold the switch up.
    const attempted = new Set<string>();
    const nextMissing = () => photoIdsMissingUrl(currentCompetitionRef.current?.session ?? start.session, mode)
      .filter(id => !attempted.has(id));
    setLoading(true);
    setError(null);
    for (let missing = nextMissing(); missing.length > 0 && stillWanted(); missing = nextMissing()) {
      missing.forEach(id => attempted.add(id));
      try {
        for (const [id, url] of await competitionService.loadPhotoUrls(start.id, missing)) urls.set(id, url);
      } catch (err) {
        // The switch is still useful: those photos show as "failed to load",
        // which is what they are.
        console.warn('[useCompetitionSystem] loading photos for the mode switch failed:', err);
      }
    }
    setLoading(false);

    if (!stillWanted()) {
      revokeAll(urls.values());
      return;
    }

    let orphaned: string[] = [];
    let switched = false;
    await updateCurrentCompetition(session => {
      const next = switchSessionMode(session, mode, { isPrecision: isPrecisionDiscipline, urls });
      switched = next !== session;
      orphaned = switched ? collectOrphanedBlobUrls(session, next) : [...urls.values()];
      return next;
    });
    // Not on the click: a switch given up while pictures load did not happen.
    if (switched) reportMode(mode);
    // After the save: until then a queued write may still read through them.
    revokeAll(orphaned);
  }, [updateCurrentCompetition, isPrecisionDiscipline]);

  const updateLayoutMode = useCallback(async (layoutMode: 'landscape' | 'portrait') => {
    await updateCurrentCompetition(session => ({
      ...session,
      version: session.version + 1,
      updatedAt: new Date().toISOString(),
      layoutMode
    }));
  }, [updateCurrentCompetition]);

  // Storage monitoring
  const updateStorageStats = useCallback(async () => {
    try {
      const stats = await competitionService.getStorageStats();
      setStorageStats(stats);
    } catch (err) {
      console.warn('Failed to get storage stats:', err);
    }
  }, []);

  // Utilities
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const getSessionStats = useCallback(() => {
    if (!currentCompetition) {
      return {
        set1Photos: 0, set2Photos: 0, totalPhotos: 0,
        set1Available: 9, set2Available: isPrecisionDiscipline ? 0 : 9, isComplete: false,
      };
    }
    
    const session = currentCompetition.session;
    const set1Count = session.sets.set1.photos.length;
    const set2Count = session.sets.set2.photos.length;
    // Same source-of-truth helper as usePhotoSessionOPFS so the four sites
    // can't drift (round-5 follow-up to feedback 2026-05-03).
    const gridCapacity = getGridCapacity(session, isPrecisionDiscipline);
    
    return {
      set1Photos: set1Count,
      set2Photos: set2Count,
      totalPhotos: set1Count + set2Count,
      set1Available: Math.max(0, gridCapacity - set1Count),
      set2Available: isPrecisionDiscipline ? 0 : Math.max(0, gridCapacity - set2Count),
      isComplete: set1Count >= gridCapacity && (isPrecisionDiscipline || set2Count >= gridCapacity)
    };
  }, [currentCompetition, isPrecisionDiscipline]);

  // In this order: a running write may still turn out either way, and a failure
  // outweighs an older success. Hashing of added photos counts as saving too,
  // because until it ends those files are nowhere but in memory.
  const saveStatus: ShellSaveStatus =
    savesRunning > 0 || photoSavesRunning > 0 ? 'saving'
      : saveProblem ? 'failed'
        : savedInVisit ? 'saved'
          : 'idle';

  return {
    // Current state
    currentCompetition,
    competitions,
    loading,
    error,
    startupFailure,
    retryStartup: initialize,
    saveProblem,
    retrySave,
    returnedFromSet2: returnedPhotos && returnedPhotos.competitionId === currentCompetition?.id ? returnedPhotos.count : 0,
    dismissReturnedFromSet2,
    savingPhotos: photoSavesRunning > 0,
    saveStatus,

    // Competition management
    createNewCompetition,
    switchToCompetition,
    deleteCompetition,

    // Session operations
    session: currentCompetition?.session || null,
    sessionId: currentCompetition?.session?.id || null,
    getLiveCompetition,
    addPhotosToSet,
    removePhoto,
    updatePhotoState,
    updateSetTitle,
    updateSetTitles,
    updateSessionMode,
    updateLayoutMode,
    // Methods to align with AppApi expectations
    reorderPhotos,
    shufflePhotos,
    addPhotosToTurningPoint,
    // Deliberate no-op — see `UseCompetitionSystemResult.refreshSession`.
    refreshSession: async () => {},
    applySettingToAll,
    applyLabelPositionToAll,

    // Candidate pool surface
    addPhotosToCandidates,
    addExistingCandidate,
    importPickToSets,
    applyMapPicks,
    settleMapPlacement,
    removeCandidate,
    dropUnsentCandidate,
    returnRemovedMapPhotos,
    promoteCandidateToSlot,
    addPlaceholderToSet,
    demoteSlotToCandidate,
    setCandidateFlag,
    applyMapLabels,
    setCandidateFilename,
    updateCandidatePhotoState,
    deleteCandidates,
    clearAllCandidates,
    
    // Storage
    storageStats,
    
    // Utilities
    clearError,
    refreshCompetitions,
    flushPersistence,
    getSessionStats,
    updateStorageStats
  };
}
