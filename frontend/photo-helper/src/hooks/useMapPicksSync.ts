// Phase 8b of photo-map-culling — cross-app handoff reader.
// Counterpart to map-corridors' mapPicksWriter. Reads
// `competitions/{compId}/map-picks.json` on competition load, when the user
// comes back to the page and before the PDF, then upserts/deletes the map-
// originated entries (photoId prefixed `pm-`) in the candidate pool.
//
// ADR-005 (one-way file), ADR-017 (flag in map-picks.json only),
// ADR-019 (upsert + delete semantics), ADR-020 (re-import dedup
// via contentHash — not consumed here, just round-tripped).

import { useCallback, useEffect, useRef } from 'react';
import {
  getStorage,
  type DirectoryHandle,
  type StorageInterface,
} from '@airq/shared-storage';
import {
  MAP_PICKS_FILENAME,
  PM_PHOTO_ID_PREFIX,
  isMapPickEntry,
  isMapPicksFile,
  type MapPickEntry,
} from '@airq/shared-handoff';
import { watchPageReturn } from '@airq/shared-shell';
import type { ApiPhoto, CandidateFlag } from '../types/api';
import { reportPhotosAdded } from '../usageReports';
import { readMapLabels, type MapLabels } from '../utils/applyMapLabels';
import type { MapPickWish } from '../utils/mapSyncRules';
import { wasOnSheet } from '../utils/mapWaiting';
import { createDefaultCanvasState } from './usePhotoSessionOPFS';

// Re-export so existing call sites that imported MapPickEntry from
// this module keep compiling. Single source of truth is shared-handoff.
export type { MapPickEntry };

/**
 * Minimal session contract this hook needs to mutate the candidate
 * pool. AppApi provides an adapter wrapping the active session hook;
 * the indirection keeps useMapPicksSync agnostic to which photo-helper
 * session impl (useCompetitionSystem vs usePhotoSessionOPFS) is wired.
 */
export interface MapPicksSyncSessionApi {
  candidates: readonly ApiPhoto[];
  /**
   * `pm-` photo ids that already live in a set (any of `sets`, `setsTrack`,
   * `setsTurning`) because a prior sync auto-routed them, or the user placed
   * them by hand. The insert path consults this so a re-sync never re-inserts
   * a placed photo back into the tray (a placed photo has its flag cleared and
   * leaves the candidate pool, so the candidates-only dedup can't see it).
   */
  placedIds: ReadonlySet<string>;
  /**
   * Photos the user removed in the editor, and the kind of sheet he removed them from:
   * not imported while the map sends them for that kind.
   */
  removedAs: ReadonlyMap<string, 'track' | 'turningpoint'>;
  /**
   * The active discipline. Only its sheets follow a changed split on the map; the
   * others do when they are shown, which is why a change of it starts a sync.
   */
  mode: 'track' | 'turningpoint';
  /** Insert a pre-built ApiPhoto. Called for `pm-` entries not yet in the pool. */
  addCandidate: (photo: ApiPhoto) => Promise<void> | void;
  /**
   * Auto-route a category-flagged pick straight into its discipline's sets on
   * first import (`pick-track` → track, `pick-turning` → turning), instead of
   * the candidate tray. No active-mode switch. Called in place of
   * `addCandidate` for `pick-track` / `pick-turning` inserts. `desiredSet`
   * (from `MapPickEntry.set`, the user's TP set-break) targets a specific
   * sheet — overflow → tray, no cross-spill; absent → `set1→set2→tray` fill.
   * Precision has only set 1, whatever `desiredSet` says: `set1→tray`.
   */
  importPick: (photo: ApiPhoto, targetMode: 'track' | 'turningpoint', desiredSet?: 'set1' | 'set2') => Promise<void> | void;
  /**
   * Once per sync, before the imports: the sheet the map wants for each pick, and the ids
   * of everything it sends, damaged rows included. Moves placed photos whose wish has
   * changed, gives the room to photos that wait for it, and forgets removed photos that
   * are no longer sent (`utils/mapSyncRules`). Returns how many moved. Must not reject when saving fails: the photos have moved on
   * screen, and the session hook reports the unsaved change itself (`saveProblem`).
   */
  applyPicks: (wishes: readonly MapPickWish[], sent: ReadonlySet<string>) => Promise<number> | number;
  /**
   * Remove a candidate by id. Called when a `pm-` entry disappears from map-picks.json,
   * so it must not count as a removal by the user.
   */
  removeCandidate: (photoId: string) => Promise<void> | void;
  /** Update flag in place; preserves canvasState + photo-helper-owned fields. */
  setCandidateFlag: (photoId: string, flag: CandidateFlag) => Promise<void> | void;
  /**
   * Take over the letters of the map for ALL photos the editor holds: placed ones
   * on both sheets of both modes and the tray, in one session write. Returns
   * whether anything changed. The map owns the letters, see `applyMapLabels`.
   */
  applyMapLabels: (labels: MapLabels) => Promise<boolean> | boolean;
  /**
   * Update the display filename in place. User feedback 2026-05-17
   * (Martin Hrivna): map-corridors now lets the user rename imported
   * photos to workflow-friendly names (`TP1` etc.). For freshly-handed-
   * off photos that lands automatically via the insert path
   * (`entry.filename` → `ApiPhoto.filename`), but a rename of a photo
   * ALREADY in the editor's pool would otherwise be ignored — the prior
   * update branch only diffed `flag` and `label`. Map-corridors is the
   * authority for `filename` on `pm-` entries; one-way sync.
   */
  setCandidateFilename: (photoId: string, filename: string) => Promise<void> | void;
}

const PM_PREFIX = PM_PHOTO_ID_PREFIX;

/**
 * Normalize a wire flag into the candidate's flag. A legacy bare `pick`
 * (written by map-corridors before the pick/track split, A3 2026-05-30)
 * becomes `pick-track` so a candidate always carries an explicit category
 * after crossing the handoff. Every other value passes through unchanged.
 */
function normalizeCandidateFlag(flag: MapPickEntry['flag']): CandidateFlag {
  return flag === 'pick' ? 'pick-track' : flag;
}

/**
 * Reusable side-effect: read map-picks.json, project entries into the
 * candidate pool. Exported (not just the hook) so tests + a future
 * one-shot integration can call it without React. Returns the number
 * of writes performed (inserts + updates + deletes) — useful for
 * progress/debug logging — and `fileRead`, false when there was no usable file,
 * so that the session still has the letters of an earlier sync.
 */
export async function syncMapPicksOnce(
  storage: StorageInterface,
  competitionDir: DirectoryHandle,
  photosDir: DirectoryHandle,
  session: MapPicksSyncSessionApi,
): Promise<{ inserts: number; updates: number; deletes: number; fileRead: boolean }> {
  let inserts = 0;
  let updates = 0;
  let deletes = 0;

  const raw = await storage.readJSON<unknown>(competitionDir, MAP_PICKS_FILENAME);
  if (!isMapPicksFile(raw)) {
    // Absent or malformed file → nothing to sync. Don't delete pool
    // entries either; an absent file is "no info", not "no picks".
    return { inserts, updates, deletes, fileRead: false };
  }
  const file = raw;

  // Letters first and all at once. Before anything is inserted or moved, so a
  // letter handed from one photo to another is never on both (UX-02, 2026-12-29:
  // placed photos used to keep the letter they came with for good).
  const labels = readMapLabels(file);
  if (await session.applyMapLabels(labels)) updates++;

  const remoteIds = new Set<string>();
  const entries: MapPickEntry[] = [];
  const wishes: MapPickWish[] = [];
  for (const entry of file.picks) {
    // Per-row validation — drop malformed entries individually so a
    // single bad row doesn't sink the whole sync. Log on drop so
    // "why did my pick disappear" is debuggable without source diving.
    if (!isMapPickEntry(entry)) {
      const id =
        entry && typeof entry === 'object' && 'photoId' in entry
          ? (entry as { photoId: unknown }).photoId
          : '<unknown>';
      // The map does send this photo, only nothing more can be read about it. Taken for
      // "no longer sent", it would throw the photo out of the tray (2026-12-29).
      if (typeof id === 'string' && id.startsWith(PM_PREFIX)) remoteIds.add(id);
      console.warn('[useMapPicksSync] dropped malformed map-picks entry:', { photoId: id, entry });
      continue;
    }
    if (!entry.photoId.startsWith(PM_PREFIX)) continue;
    remoteIds.add(entry.photoId);
    entries.push(entry);
    wishes.push({ photoId: entry.photoId, ...(entry.set ? { set: entry.set } : {}), ...(entry.point !== undefined ? { point: entry.point } : {}) });
  }

  // The photos that are here come first and the new ones last. The other way round a
  // new photo found its sheet full, went to Candidates and stayed there, although the
  // moves of the changed split then left free places on it (2026-12-29).
  const localById = new Map(session.candidates.map(p => [p.id, p]));
  for (const entry of entries) {
    const existing = localById.get(entry.photoId);
    if (!existing) continue;
    const entryFlag = normalizeCandidateFlag(entry.flag);
    let touched = false;
    if (existing.flag !== entryFlag) {
      await session.setCandidateFlag(entry.photoId, entryFlag);
      touched = true;
    }
    // One-way filename sync (map-corridors → editor). The editor has no
    // rename UI, so every divergence is the map's authoritative value.
    // Without this branch, a rename in map-corridors AFTER first Send is
    // silently lost: the insert branch picks it up on the first sync, but
    // subsequent renames hit the update branch which used to ignore it.
    if (existing.filename !== entry.filename) {
      await session.setCandidateFilename(entry.photoId, entry.filename);
      touched = true;
    }
    if (touched) updates++;
  }

  // Cleanup pass: pool entries with `pm-` prefix that are no longer
  // in the file have been deleted in map-corridors, or are not picked any more.
  // Photo-helper-originated entries (no prefix) are NEVER touched here — the user
  // owns those independently.
  for (const local of localById.values()) {
    if (!local.id.startsWith(PM_PREFIX)) continue;
    if (remoteIds.has(local.id)) continue;
    // It was on a sheet, where un-picking or deleting it on the map would not touch it:
    // the map even says so before it deletes one. Moved to the tray, by the user or out
    // of precision's non-existent set 2 (LPH-14), it must not disappear with its picture
    // at the next look at the map (2026-12-29).
    if (wasOnSheet(local)) {
      // But its category came from the sheet it lay on, and the map no longer marks
      // it. With `pick-turning` kept, the question before the PDF called it a turning
      // point from the map for good, and nothing on the map could stop that.
      if (local.flag === 'pick-turning' || local.flag === 'pick-track') {
        await session.setCandidateFlag(local.id, 'pick');
        updates++;
      }
      continue;
    }
    await session.removeCandidate(local.id);
    deletes++;
  }

  updates += await session.applyPicks(wishes, remoteIds);

  // Photos inserted by THIS run: `session` is a snapshot from render-time and cannot see
  // them, so a duplicate row in map-picks.json would otherwise bring the same photo twice.
  const inserted = new Set<string>();
  for (const entry of entries) {
    const { photoId } = entry;
    // Already here since a previous (or this) sync. The letter of a placed photo is up to
    // date (`applyMapLabels` above) and so is its sheet (`applyPicks`); flag/filename edits
    // on the map stay detached from it.
    if (localById.has(photoId) || session.placedIds.has(photoId) || inserted.has(photoId)) continue;
    const entryFlag = normalizeCandidateFlag(entry.flag);
    const targetMode = entryFlag === 'pick-track' ? 'track' : entryFlag === 'pick-turning' ? 'turningpoint' : null;
    // Removed by the user, and still a photo of the kind he removed it as. One the map has
    // moved to the other kind since is missing there; `importPick` brings it with its edits.
    const removedAs = session.removedAs.get(photoId);
    if (removedAs && (targetMode === null || removedAs === targetMode)) continue;
    // Narrow the swallow to NotFoundError — other storage errors
    // (permission revoked, InvalidStateError) shouldn't silently
    // collapse into "photo missing".
    let blob: Blob | null;
    try {
      blob = await storage.getPhotoBlob(photosDir, photoId);
    } catch (err) {
      if (isNotFoundError(err)) {
        blob = null;
      } else {
        console.warn('[useMapPicksSync] getPhotoBlob failed:', err);
        continue;
      }
    }
    if (!blob) continue;
    const url = URL.createObjectURL(blob);
    const photo: ApiPhoto = {
      id: photoId,
      sessionId: '', // populated lazily by session hook on next persist
      url,
      filename: entry.filename,
      canvasState: createDefaultCanvasState(),
      label: labels.labelOf(photoId) ?? '',
      flag: entryFlag,
    };
    // Category-flagged picks auto-route into their discipline's sets on
    // first import; everything else (defensive — only picks cross the
    // handoff writer) lands in the candidate tray as before. `entry.set`
    // (the user's TP set-break) targets a specific sheet; a pick whose
    // target sheet (or both sheets, absent a break) is full falls back to
    // the tray inside `importPick`.
    if (targetMode) await session.importPick(photo, targetMode, entry.set);
    else await session.addCandidate(photo);
    inserted.add(photoId);
    inserts++;
  }

  return { inserts, updates, deletes, fileRead: true };
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return name === 'NotFoundError';
}

/**
 * How long to wait for the second event of one return. Switching back to a tab
 * fires `visibilitychange` and `focus` a few ms apart; one read is enough.
 */
const RETURN_SETTLE_MS = 50;
/** The most `syncNow` waits for the folders of the competition to open. */
const FOLDERS_TIMEOUT_MS = 5000;
const FOLDERS_POLL_MS = 50;

/**
 * React hook wrapper. Runs `syncMapPicksOnce` when the
 * `(competitionDir, photosDir)` pair becomes available and every time the user
 * comes back to the page: from another tab, from another window next to this one
 * (2026-12-29: only the hidden tab was handled, so two windows side by side kept
 * the old letters), or with the browser's Back button. No IPC needed.
 *
 * Returns `syncNow`: one sync that STARTS after the call, for the moment before
 * the PDF. Resolves, never rejects, to whether the file of the map was read; false
 * means the letters are those of an earlier sync. `foldersFailed` tells it that
 * the folders will not come, so there is nothing to wait for.
 *
 * `onDone` is called after every sync that was not cancelled, whether it read the file or not,
 * and before `syncNow` resolves.
 */
export function useMapPicksSync(
  competitionDir: DirectoryHandle | null,
  photosDir: DirectoryHandle | null,
  session: MapPicksSyncSessionApi,
  foldersFailed = false,
  onDone?: () => void,
): () => Promise<boolean> {
  // Mirror `session` into a ref so the later runs
  // see the LIVE candidates + callbacks. Capturing `session` in the
  // effect closure would freeze candidates at mount-time, making every
  // re-sync misidentify already-inserted photos as new (one fresh blob
  // URL per re-sync, leaking forever) and potentially deleting them in
  // the cleanup pass.
  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; }, [session]);
  const foldersFailedRef = useRef(foldersFailed);
  useEffect(() => { foldersFailedRef.current = foldersFailed; }, [foldersFailed]);
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);
  // Starts a run for the competition that is open now; null while its folders are not.
  const runRef = useRef<(() => Promise<boolean>) | null>(null);

  useEffect(() => {
    if (!competitionDir || !photosDir) return;
    let cancelled = false;
    // Serialize sync passes. The mount run and every later run
    // share one competition; if two passes overlapped, both could read a
    // `placedIds` snapshot taken before the other's placement committed and
    // route the same `pm-` pick into a set twice (the auto-route insert path
    // appends — it isn't filter-then-readd idempotent like the tray path).
    // Chaining each run after the previous one's completion means a queued
    // run always observes the prior run's placement on the live session ref,
    // and avoids the wasted blob-URL churn of redundant concurrent passes.
    // (`routeImportedPickIntoSets` also guards by id as defense in depth.)
    let chain: Promise<unknown> = Promise.resolve();
    // The run that waits for its turn. It has not read the file yet, so whoever
    // asks meanwhile can share it.
    let waiting: Promise<boolean> | null = null;
    let returnTimer: ReturnType<typeof setTimeout> | undefined;
    /** One pass over the file; whether it was read. Never rejects. */
    const pass = async (): Promise<boolean> => {
      waiting = null;
      if (cancelled) return false;
      try {
        const storage = getStorage();
        const { inserts, fileRead } = await syncMapPicksOnce(storage, competitionDir, photosDir, sessionRef.current);
        // Most picks go straight to the sheet of their category.
        reportPhotosAdded('map', inserts, 'set');
        return fileRead;
      } catch (err) {
        if (!cancelled) console.warn('[useMapPicksSync] sync failed:', err);
        return false;
      } finally {
        // A cancelled one belongs to a competition or a mode that is not open any more.
        if (!cancelled) onDoneRef.current?.();
      }
    };
    const run = (): Promise<boolean> => {
      // Also covers the return that is only waiting for its second event.
      clearTimeout(returnTimer);
      if (!waiting) {
        waiting = chain.then(pass);
        chain = waiting;
      }
      return waiting;
    };
    runRef.current = run;
    void run();
    const stopWatching = watchPageReturn(() => {
      clearTimeout(returnTimer);
      returnTimer = setTimeout(() => void run(), RETURN_SETTLE_MS);
    });
    return () => {
      cancelled = true;
      runRef.current = null;
      clearTimeout(returnTimer);
      stopWatching();
    };
    // `session.mode` is a dep so switching discipline re-runs the sync: only the
    // ACTIVE discipline's placed picks follow a changed split, so the
    // newly-shown discipline must do so the moment it becomes active rather
    // than waiting for the next return to the page. `competitionDir`/`photosDir`
    // identity is stable per competition; mode is a primitive so this doesn't
    // thrash. All other live state is read through `sessionRef`.
  }, [competitionDir, photosDir, session.mode]);

  return useCallback(async () => {
    const giveUpAt = Date.now() + FOLDERS_TIMEOUT_MS;
    for (;;) {
      const run = runRef.current;
      if (run) {
        const fileRead = await run();
        // Replaced meanwhile (the user switched track / turning points): that run
        // may have been cancelled before it read anything, so ask the new one.
        if (runRef.current === run) return fileRead;
      } else {
        // Right after opening the folders are not known yet. Going on without them
        // would print the letters of the last visit.
        if (foldersFailedRef.current || Date.now() > giveUpAt) return false;
        await new Promise(resolve => setTimeout(resolve, FOLDERS_POLL_MS));
      }
    }
  }, []);
}
