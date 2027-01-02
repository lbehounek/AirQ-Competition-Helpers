import { useCallback, useEffect, useRef, useState } from 'react';
import type { Photo } from '../types';
import type { ApiPhoto, ApiPhotoSession, CandidateFlag } from '../types/api';
import { applyLabelPositionToAllInSession, applySettingToAllInSession, type CanvasSetting, type LabelPosition } from '../utils/canvasStatePatch';
import { deriveSet1FromSet2, deriveSet2FromSet1 } from '../utils/autoPrefillSetTitle';
import { getGridCapacity, TURNING_POINT_PER_SET } from '../utils/getGridCapacity';
import { traitsOf } from '@airq/shared-discipline';
import { resolveDiscipline } from '../utils/parseDiscipline';
import { routeDrop } from '../utils/smartDropRoute';
import {
  promoteCandidateToSlot as promoteCandidateToSlotPure,
  demoteSlotToCandidate as demoteSlotToCandidatePure,
  setCandidateFlag as setCandidateFlagPure,
  removeCandidate as removeCandidatePure,
  clearAllCandidates as clearAllCandidatesPure,
  updateCandidateCanvasState as updateCandidateCanvasStatePure,
} from '../utils/candidateTransitions';
import {
  isStorageAvailable,
  initStorage,
  getStorage,
  loadOrCreateSessionId,
  type DirectoryHandle,
} from '@airq/shared-storage';

type LayoutMode = 'landscape' | 'portrait';

/** Whether this page was opened for a discipline with one smaller set, which is precision flying. */
const isPrecision = (): boolean => traitsOf(resolveDiscipline(window.location.search)).sheets === 1;

/**
 * Default canvas state for a newly-imported photo. Extracted from
 * `buildPhotoFromFile` so that `useMapPicksSync` (Phase 8b of
 * photo-map-culling) can build identical ApiPhoto records when it
 * projects map-originated picks into the candidate pool — keeps the
 * two code paths from drifting on the editor's initial appearance.
 */
export function createDefaultCanvasState(): ApiPhoto['canvasState'] {
  return {
    position: { x: 0, y: 0 },
    scale: 1,
    brightness: 0,
    contrast: 1,
    sharpness: 0,
    whiteBalance: { temperature: 0, tint: 0, auto: false },
    labelPosition: 'bottom-left',
  };
}

/**
 * A per-mode set bucket as it may appear on disk. Current sessions store the
 * flat `{ set1, set2 }` shape, but some early `setsTrack`/`setsTurning`
 * records were written one level deeper as `{ sets: { set1, set2 } }`.
 * The intersection (rather than a union) keeps both member accesses legal
 * without a cast, which is what the original `active.sets ? … : …` guard was
 * expressing via `any`.
 */
type MaybeNestedSets = ApiPhotoSession['sets'] & { sets?: ApiPhotoSession['sets'] };

/** Collapse the legacy nested bucket to the flat `{ set1, set2 }` shape. */
const unwrapSets = (v: MaybeNestedSets): ApiPhotoSession['sets'] => (v.sets ? v.sets : v);

/**
 * A brand-new, empty per-mode bucket. A factory rather than a shared literal
 * on purpose: spreading ONE `{ title: '', photos: [] }` object into several
 * set slots (as the migration used to) aliases the SAME empty `photos` array
 * into all of them, so any future in-place push would land in every set at
 * once. Returns fresh arrays every call.
 */
const emptyModeBucket = (): ApiPhotoSession['sets'] => ({
  set1: { title: '', photos: [] },
  set2: { title: '', photos: [] },
});

/**
 * Message to show in the error banner for a value thrown from a `catch`.
 * Returns the fallback when the throw carries nothing useful.
 *
 * Deliberately accepts more than `Error`: OPFS/DOM rejections are not always
 * `Error` instances but usually still carry a string `message`, and the
 * previous `catch (e: any) => e?.message || fallback` relied on that. Narrowed
 * explicitly instead of typed as `any` so the shape assumption is visible.
 */
const errorMessage = (e: unknown, fallback: string): string => {
  if (typeof e === 'object' && e !== null && 'message' in e && typeof e.message === 'string' && e.message) {
    return e.message;
  }
  return fallback;
};

const defaultSession = (id: string): ApiPhotoSession => ({
  id,
  version: 1,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  mode: 'track',
  competition_name: '',
  sets: {
    set1: { title: '', photos: [] },
    set2: { title: '', photos: [] },
  },
});

export function usePhotoSessionOPFS() {
  const [session, setSession] = useState<ApiPhotoSession | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opfsAvailable, setOpfsAvailable] = useState<boolean | null>(null);

  // Storage estimate
  const [storageQuotaBytes, setStorageQuotaBytes] = useState<number | null>(null);
  const [storageUsedBytes, setStorageUsedBytes] = useState<number | null>(null);
  const [storagePercentFree, setStoragePercentFree] = useState<number | null>(null);
  const [isStorageLow, setIsStorageLow] = useState<boolean>(false);

  const handlesRef = useRef<{
    sessionsDir?: DirectoryHandle;
    sessionDir?: DirectoryHandle;
    photosDir?: DirectoryHandle;
  }>({});

  const objectURLsRef = useRef<Map<string, string>>(new Map());
  const revokeAllURLs = () => {
    for (const url of objectURLsRef.current.values()) URL.revokeObjectURL(url);
    objectURLsRef.current.clear();
  };

  useEffect(() => () => revokeAllURLs(), []);

  const getTrackTitles = useCallback(() => {
    return { set1: 'SP - TPX', set2: 'TPX - FP' };
  }, []);

  useEffect(() => {
    (async () => {
      setOpfsAvailable(null);
      const ok = await isStorageAvailable();
      setOpfsAvailable(ok);
      const id = loadOrCreateSessionId();
      setSessionId(id);

      if (!ok) {
        setSession(defaultSession(id));
        // Try storage estimate even if storage not available
        updateStorageEstimate();
        return;
      }

      try {
        const storage = await initStorage();
        const handles = await storage.init();
        const { dir, photos } = await storage.ensureSessionDirs(id);
        handlesRef.current = { sessionsDir: handles.sessions, sessionDir: dir, photosDir: photos };
        const existing = await storage.readJSON<ApiPhotoSession>(dir, 'session.json');
        if (existing) {
          // Ensure per-mode sets exist (migration). Typed as MaybeNestedSets
          // because a bucket read from disk may still carry the legacy
          // `{ sets: { set1, set2 } }` nesting — see the type's doc comment.
          //
          // Preserved quirk: when EITHER bucket is missing BOTH are rebuilt,
          // so a half-migrated record is normalised in a single pass (and a
          // lone pre-existing bucket is discarded). Kept as-is deliberately —
          // this is the shape every session on disk has been through.
          let setsTrack: MaybeNestedSets;
          let setsTurning: MaybeNestedSets;
          if (!existing.setsTrack || !existing.setsTurning) {
            setsTrack = existing.mode === 'track' ? existing.sets : emptyModeBucket();
            setsTurning = existing.mode === 'turningpoint' ? existing.sets : emptyModeBucket();
          } else {
            setsTrack = existing.setsTrack;
            setsTurning = existing.setsTurning;
          }
          // Active sets mirror based on mode
          const active: MaybeNestedSets = existing.mode === 'track' ? setsTrack : setsTurning;
          const activeSets = unwrapSets(active);
          const withUrls: ApiPhotoSession = {
            ...existing,
            sets: {
              set1: { ...activeSets.set1, photos: [...activeSets.set1.photos] },
              set2: { ...activeSets.set2, photos: [...activeSets.set2.photos] },
            },
          };
          for (const p of withUrls.sets.set1.photos) {
            try { p.url = await getPhotoURL(p.id); } catch { p.url = ''; }
          }
          for (const p of withUrls.sets.set2.photos) {
            try { p.url = await getPhotoURL(p.id); } catch { p.url = ''; }
          }
          // Attach per-mode sets to in-memory state
          withUrls.setsTrack = setsTrack;
          withUrls.setsTurning = setsTurning;
          // Ensure track bucket has default titles. Mutates the bucket in
          // place — `withUrls.setsTrack` is the same object as `setsTrack`,
          // which is what the previous `(withUrls as any).setsTrack.…` writes
          // were reaching too.
          //
          // The `?.` below only stops the CONDITION from throwing — it does NOT
          // handle the legacy nested shape, because the assignments that follow
          // still assume the flat one and throw a TypeError on
          // `undefined.title` exactly as they always have. Handling it properly
          // would mean running `unwrapSets` on the bucket first; see TODO 15,
          // which is about deciding whether that shape still exists at all.
          if (!setsTrack.set1?.title || !setsTrack.set2?.title) {
            const titles = getTrackTitles();
            setsTrack.set1.title = setsTrack.set1.title || titles.set1;
            setsTrack.set2.title = setsTrack.set2.title || titles.set2;
          }
          setSession(withUrls);
        } else {
          const fresh = defaultSession(id);
          // Initialize per-mode stores
          const trackTitles = getTrackTitles();
          // Set defaults for track titles
          fresh.sets = {
            set1: { title: trackTitles.set1, photos: [] },
            set2: { title: trackTitles.set2, photos: [] },
          };
          // Same object on purpose (not a copy): a fresh session starts in
          // track mode, so the active view and the track bucket ARE the same
          // sets until the first mode switch re-splits them.
          fresh.setsTrack = fresh.sets;
          // Turning point titles remain empty by default
          fresh.setsTurning = emptyModeBucket();
          await storage.writeJSON(dir, 'session.json', fresh);
          setSession(fresh);
        }
        updateStorageEstimate();
      } catch (e) {
        console.error(e);
        setError('Failed to initialize storage');
        setSession(defaultSession(id));
      }
    })();
  }, []);

  const getPhotoURL = useCallback(async (photoId: string): Promise<string> => {
    const cached = objectURLsRef.current.get(photoId);
    if (cached) return cached;
    const photosDir = handlesRef.current.photosDir;
    if (!photosDir) return '';
    const storage = getStorage();
    const blob = await storage.getPhotoBlob(photosDir, photoId);
    const url = URL.createObjectURL(blob);
    objectURLsRef.current.set(photoId, url);
    return url;
  }, []);

  const sanitizeForDisk = (s: ApiPhotoSession): ApiPhotoSession => ({
    ...s,
    sets: {
      set1: { ...s.sets.set1, photos: s.sets.set1.photos.map(p => ({ ...p, url: '' })) },
      set2: { ...s.sets.set2, photos: s.sets.set2.photos.map(p => ({ ...p, url: '' })) },
    },
    // Mode buckets are optional on disk (a pre-split session has neither), so
    // each is spread in only when present rather than written as `undefined`.
    ...(s.setsTrack ? { setsTrack: {
      set1: { ...s.setsTrack.set1, photos: s.setsTrack.set1.photos.map(p => ({ ...p, url: '' })) },
      set2: { ...s.setsTrack.set2, photos: s.setsTrack.set2.photos.map(p => ({ ...p, url: '' })) },
    }} : {}),
    ...(s.setsTurning ? { setsTurning: {
      set1: { ...s.setsTurning.set1, photos: s.setsTurning.set1.photos.map(p => ({ ...p, url: '' })) },
      set2: { ...s.setsTurning.set2, photos: s.setsTurning.set2.photos.map(p => ({ ...p, url: '' })) },
    }} : {}),
  });

  const persistSession = useCallback(async (next: ApiPhotoSession) => {
    // Keep blob URLs in memory for rendering; write a sanitized copy to disk
    setSession(next);
    if (handlesRef.current.sessionDir) {
      try {
        const storage = getStorage();
        await storage.writeJSON(handlesRef.current.sessionDir, 'session.json', sanitizeForDisk(next));
      } catch (err) {
        // In-memory state is already updated, so the UI stays consistent; only
        // durability is lost. Not surfaced as a banner (this hook is the legacy
        // backup path) but logged so a failed write isn't completely invisible.
        console.warn('persistSession: failed to write session.json', err);
      }
    }
    updateStorageEstimate();
  }, []);

  // Update storage metrics
  const updateStorageEstimate = useCallback(async () => {
    try {
      const storage = getStorage();
      const est = await storage.getStorageEstimate();
      const usage = est?.usage ?? null;
      const quota = est?.quota ?? null;
      setStorageUsedBytes(usage);
      setStorageQuotaBytes(quota);
      if (usage != null && quota != null && quota > 0) {
        const free = Math.max(0, quota - usage);
        const percentFree = Math.round((free / quota) * 100);
        setStoragePercentFree(percentFree);
        setIsStorageLow(percentFree < 20);
      } else {
        setStoragePercentFree(null);
        setIsStorageLow(false);
      }
    } catch {
      setStoragePercentFree(null);
      setIsStorageLow(false);
    }
  }, []);

  // Build ApiPhoto from a File, including OPFS save when available. Shared
  // between slot-add and candidate-add so the persistence semantics stay
  // identical for both pools.
  const buildPhotoFromFile = useCallback(async (file: File, flag?: CandidateFlag): Promise<ApiPhoto> => {
    if (file.size > 20 * 1024 * 1024) throw new Error('Image file too large (max 20MB)');
    const id = `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const photosDir = handlesRef.current.photosDir;
    let url: string;
    if (photosDir) {
      const storage = getStorage();
      await storage.savePhotoFile(photosDir, id, file);
      url = await getPhotoURL(id);
    } else {
      url = URL.createObjectURL(file);
      objectURLsRef.current.set(id, url);
    }
    return {
      id,
      sessionId: session?.id ?? '',
      url,
      filename: file.name,
      canvasState: createDefaultCanvasState(),
      label: '',
      ...(flag !== undefined ? { flag } : {}),
    };
  }, [session, getPhotoURL]);

  const addPhotosToCandidates = useCallback(async (files: File[]) => {
    if (!session || files.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const newPhotos: ApiPhoto[] = [];
      for (const file of files) {
        newPhotos.push(await buildPhotoFromFile(file, 'neutral'));
      }
      const existing = session.candidates?.photos ?? [];
      const next: ApiPhotoSession = {
        ...session,
        version: session.version + 1,
        updatedAt: new Date().toISOString(),
        candidates: { photos: [...existing, ...newPhotos] },
      };
      await persistSession(next);
      await updateStorageEstimate();
    } catch (e) {
      setError(errorMessage(e, 'Failed to add candidate photos'));
    } finally {
      setLoading(false);
    }
  }, [session, persistSession, buildPhotoFromFile]);

  const addPhotosToSet = useCallback(async (files: File[], setKey: 'set1' | 'set2') => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      // Single-source-of-truth helper (feedback 2026-05-03 follow-up):
      // turning-point mode caps at 10 (precision 9) in both orientations, track mode
      // follows the layout. Centralised in `getGridCapacity` so the four
      // sites in this file plus `useCompetitionSystem.getSessionStats`
      // can't drift.
      const gridCapacity = getGridCapacity(session, isPrecision());
      const current = session.sets[setKey].photos.length;
      // State-corruption guard (round-5 follow-up): a layout switch with
      // photos already loaded (or a session imported from an older build
      // with a higher cap) can leave `current > gridCapacity`. Without
      // this branch the user saw "Can only add -3 more photos", which
      // hid the underlying corruption. Surface it explicitly so support
      // can identify the case and so the user has a clear next step.
      if (current > gridCapacity) {
        throw new Error(`This set already has ${current} photos but the cap is now ${gridCapacity}. Please reload the competition or remove photos before adding more.`);
      }
      // Smart-drop: instead of erroring on overflow, route the WHOLE batch
      // into the candidate pool. See docs/CANDIDATE_PHOTOS.md.
      const route = routeDrop({ files, currentSlotCount: current, slotCapacity: gridCapacity });
      if (route.kind === 'tray') {
        setLoading(false);
        await addPhotosToCandidates(files);
        return { routedTo: 'tray' as const, count: route.files.length };
      }

      const photosDir = handlesRef.current.photosDir;
      const nowISO = new Date().toISOString();
      const newPhotos: ApiPhoto[] = [];
      const storage = getStorage();
      for (const file of files) {
        if (file.size > 20 * 1024 * 1024) throw new Error('Image file too large (max 20MB)');
        const id = `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        if (photosDir) {
          await storage.savePhotoFile(photosDir, id, file);
          const url = await getPhotoURL(id);
          newPhotos.push({
            id,
            sessionId: session.id,
            url,
            filename: file.name,
            canvasState: {
              position: { x: 0, y: 0 },
              scale: 1,
              brightness: 0,
              contrast: 1,
              sharpness: 0,
              whiteBalance: { temperature: 0, tint: 0, auto: false },
              labelPosition: 'bottom-left',
            },
            label: '',
          });
        } else {
          const url = URL.createObjectURL(file);
          objectURLsRef.current.set(id, url);
          newPhotos.push({
            id,
            sessionId: session.id,
            url,
            filename: file.name,
            canvasState: {
              position: { x: 0, y: 0 },
              scale: 1,
              brightness: 0,
              contrast: 1,
              sharpness: 0,
              whiteBalance: { temperature: 0, tint: 0, auto: false },
              labelPosition: 'bottom-left',
            },
            label: '',
          });
        }
      }

      const next: ApiPhotoSession = {
        ...session,
        version: session.version + 1,
        updatedAt: nowISO,
        sets: {
          ...session.sets,
          [setKey]: { ...session.sets[setKey], photos: [...session.sets[setKey].photos, ...newPhotos] },
        },
      };
      // Mirror into per-mode store
      const modeKey = session.mode === 'track' ? 'setsTrack' : 'setsTurning';
      next[modeKey] = next.sets;
      await persistSession(next);
      await updateStorageEstimate();
      return { routedTo: 'slot' as const, count: newPhotos.length };
    } catch (e) {
      setError(errorMessage(e, 'Failed to add photos'));
    } finally {
      setLoading(false);
    }
  }, [session, persistSession, getPhotoURL, addPhotosToCandidates]);

  // ── Candidate operations (legacy OPFS hook) ─────────────────────────────
  // Delegates to the shared pure helpers so the contract stays identical to
  // `useCompetitionSystem`. This hook isn't consumed today (kept around as a
  // backup path), but mirroring keeps the interface symmetric — if it gets
  // wired back in, candidate ops work out of the box.

  const removeCandidate = useCallback(async (photoId: string) => {
    if (!session) return;
    const target = session.candidates?.photos?.find(p => p.id === photoId);
    if (target?.url?.startsWith?.('blob:')) {
      try { URL.revokeObjectURL(target.url); } catch (err) {
        console.warn(`removeCandidate: revoke failed for ${photoId}:`, err);
      }
    }
    if (handlesRef.current.photosDir) {
      try {
        const storage = getStorage();
        await storage.deletePhotoFile(handlesRef.current.photosDir, photoId);
      } catch (err) {
        // Best-effort: orphan file is preferable to refusing the UX flow.
        // Logged so devtools captures the failure (PR #62 review IMP-1).
        console.warn(`removeCandidate: OPFS delete failed for ${photoId}:`, err);
      }
    }
    objectURLsRef.current.delete(photoId);
    await persistSession(removeCandidatePure(session, photoId));
    await updateStorageEstimate();
  }, [session, persistSession]);

  const promoteCandidateToSlot = useCallback(async (
    candidateId: string,
    setKey: 'set1' | 'set2',
    slotIndex: number,
  ) => {
    if (!session) return;
    const next = promoteCandidateToSlotPure(session, candidateId, setKey, slotIndex);
    next[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
    await persistSession(next);
  }, [session, persistSession]);

  const demoteSlotToCandidate = useCallback(async (
    setKey: 'set1' | 'set2',
    photoId: string,
  ) => {
    if (!session) return;
    const next = demoteSlotToCandidatePure(session, setKey, photoId);
    next[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
    await persistSession(next);
  }, [session, persistSession]);

  const setCandidateFlagOp = useCallback(async (photoId: string, flag: CandidateFlag) => {
    if (!session) return;
    await persistSession(setCandidateFlagPure(session, photoId, flag));
  }, [session, persistSession]);

  // Partial patch — the pure helper merges it over the photo's existing
  // canvasState, so callers send only the fields they changed. Signature kept
  // identical to `useCompetitionSystem.updateCandidatePhotoState`.
  const updateCandidatePhotoState = useCallback(async (photoId: string, canvasState: Partial<ApiPhoto['canvasState']>) => {
    if (!session) return;
    await persistSession(updateCandidateCanvasStatePure(session, photoId, canvasState));
  }, [session, persistSession]);

  const clearAllCandidates = useCallback(async () => {
    if (!session) return;
    const storage = handlesRef.current.photosDir ? getStorage() : null;
    for (const p of session.candidates?.photos ?? []) {
      if (p.url?.startsWith?.('blob:')) {
        try { URL.revokeObjectURL(p.url); } catch (err) {
          console.warn(`clearAllCandidates: revoke failed for ${p.id}:`, err);
        }
      }
      objectURLsRef.current.delete(p.id);
      if (storage && handlesRef.current.photosDir) {
        try {
          await storage.deletePhotoFile(handlesRef.current.photosDir, p.id);
        } catch (err) {
          // Logged but not rethrown — this hook is the legacy backup path;
          // production runs the useCompetitionSystem variant which surfaces
          // partial failures through `deleteCandidates` (PR #62 review IMP-1).
          console.warn(`clearAllCandidates: OPFS delete failed for ${p.id}:`, err);
        }
      }
    }
    await persistSession(clearAllCandidatesPure(session));
    await updateStorageEstimate();
  }, [session, persistSession]);

  const removePhoto = useCallback(async (setKey: 'set1' | 'set2', photoId: string) => {
    if (!session) return;
    try {
      if (handlesRef.current.photosDir) {
        const storage = getStorage();
        await storage.deletePhotoFile(handlesRef.current.photosDir, photoId);
      }
      const url = objectURLsRef.current.get(photoId);
      if (url) { URL.revokeObjectURL(url); objectURLsRef.current.delete(photoId); }
      const next: ApiPhotoSession = {
        ...session,
        version: session.version + 1,
        updatedAt: new Date().toISOString(),
        sets: {
          ...session.sets,
          [setKey]: { ...session.sets[setKey], photos: session.sets[setKey].photos.filter(p => p.id !== photoId) },
        },
      };
      next[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
      await persistSession(next);
      await updateStorageEstimate();
    } catch {
      setError('Failed to delete photo');
    }
  }, [session, persistSession]);

  const updatePhotoState = useCallback(async (
    setKey: 'set1' | 'set2',
    photoId: string,
    canvasState: Partial<Photo['canvasState']>
  ) => {
    if (!session) return;
    const next: ApiPhotoSession = {
      ...session,
      version: session.version + 1,
      updatedAt: new Date().toISOString(),
      sets: {
        ...session.sets,
        [setKey]: {
          ...session.sets[setKey],
          photos: session.sets[setKey].photos.map(p => p.id === photoId ? { ...p, canvasState: { ...p.canvasState, ...canvasState } } : p),
        },
      },
    };
    next[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
    await persistSession(next);
    await updateStorageEstimate();
  }, [session, persistSession]);

  // Apply a single setting to all photos across active sets in one atomic update
  const applySettingToAll = useCallback(async (setting: CanvasSetting, value: number, excludePhotoId?: string) => {
    if (!session) return;

    const next: ApiPhotoSession = applySettingToAllInSession(session, setting, value, excludePhotoId);
    // Mirror the active `sets` into the mode-specific bucket so a later mode
    // switch doesn't lose the adjustments.
    (next as ApiPhotoSession)[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
    await persistSession(next);
    await updateStorageEstimate();
  }, [session, persistSession]);

  // Sync label corner across every photo in both sets — used by the modal
  // "Sync to all" button (feedback 2026-05-10). Same atomic-update pattern as
  // applySettingToAll; mirrors the result into the mode-specific bucket so a
  // later mode switch keeps the corner.
  const applyLabelPositionToAll = useCallback(async (position: LabelPosition, excludePhotoId?: string) => {
    if (!session) return;

    const next: ApiPhotoSession = applyLabelPositionToAllInSession(session, position, excludePhotoId);
    (next as ApiPhotoSession)[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
    await persistSession(next);
    await updateStorageEstimate();
  }, [session, persistSession]);

  const updateSetTitle = useCallback(async (setKey: 'set1' | 'set2', title: string) => {
    if (!session) return;
    // Apply title
    let next: ApiPhotoSession = {
      ...session,
      version: session.version + 1,
      updatedAt: new Date().toISOString(),
      sets: { ...session.sets, [setKey]: { ...session.sets[setKey], title } },
    };

    // In turning-point mode the title sync is bidirectional — typing
    // either set re-derives the other. See `autoPrefillSetTitle` for
    // the matcher contract.
    if (session.mode === 'turningpoint') {
      const otherKey = setKey === 'set1' ? 'set2' : 'set1';
      const derived = setKey === 'set1' ? deriveSet2FromSet1(title) : deriveSet1FromSet2(title);
      if (derived !== null) {
        next = {
          ...next,
          sets: {
            ...next.sets,
            [otherKey]: { ...next.sets[otherKey], title: derived }
          }
        };
      }
    }

    // Mirror active sets into per-mode bucket
    next[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
    await persistSession(next);
    await updateStorageEstimate();
  }, [session, persistSession]);

  // Batch update multiple set titles atomically to avoid stale state overwrites
  const updateSetTitles = useCallback(async (titles: Partial<{ set1: string; set2: string }>) => {
    if (!session) return;
    const next: ApiPhotoSession = {
      ...session,
      version: session.version + 1,
      updatedAt: new Date().toISOString(),
      sets: {
        ...session.sets,
        set1: titles.set1 !== undefined ? { ...session.sets.set1, title: titles.set1 } : session.sets.set1,
        set2: titles.set2 !== undefined ? { ...session.sets.set2, title: titles.set2 } : session.sets.set2,
      },
    };
    next[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
    await persistSession(next);
    await updateStorageEstimate();
  }, [session, persistSession]);

  const reorderPhotos = useCallback(async (setKey: 'set1' | 'set2', fromIndex: number, toIndex: number) => {
    if (!session) return;
    const gridCapacity = getGridCapacity(session, isPrecision());
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= gridCapacity || toIndex >= gridCapacity) return;
    const current = [...session.sets[setKey].photos];
    const slots: (ApiPhoto | null)[] = Array(gridCapacity).fill(null);
    current.forEach((p, i) => { if (i < gridCapacity) slots[i] = p; });
    const moving = slots[fromIndex];
    if (!moving) return;
    const compact = slots.filter((p, i) => p && i !== fromIndex) as ApiPhoto[];
    const insertIdx = fromIndex < toIndex ? Math.max(0, Math.min(compact.length, toIndex - 1)) : Math.max(0, Math.min(compact.length, toIndex));
    compact.splice(insertIdx, 0, moving);
    const next: ApiPhotoSession = {
      ...session,
      version: session.version + 1,
      updatedAt: new Date().toISOString(),
      sets: { ...session.sets, [setKey]: { ...session.sets[setKey], photos: compact.slice(0, gridCapacity) } },
    };
    next[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
    await persistSession(next);
    await updateStorageEstimate();
  }, [session, persistSession]);

  const shufflePhotos = useCallback(async (setKey: 'set1' | 'set2' | 'both') => {
    if (!session) return;
    const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
    const next: ApiPhotoSession = {
      ...session,
      version: session.version + 1,
      updatedAt: new Date().toISOString(),
      sets: {
        set1: (setKey === 'set1' || setKey === 'both') ? { ...session.sets.set1, photos: shuffle(session.sets.set1.photos) } : session.sets.set1,
        set2: (setKey === 'set2' || setKey === 'both') ? { ...session.sets.set2, photos: shuffle(session.sets.set2.photos) } : session.sets.set2,
      },
    };
    next[session.mode === 'track' ? 'setsTrack' : 'setsTurning'] = next.sets;
    await persistSession(next);
    await updateStorageEstimate();
  }, [session, persistSession]);

  const updateSessionMode = useCallback(async (mode: 'track' | 'turningpoint') => {
    if (!session) return;
    // Save current active sets into the current mode bucket
    const currentKey = session.mode === 'track' ? 'setsTrack' : 'setsTurning';
    const nextKey = mode === 'track' ? 'setsTrack' : 'setsTurning';
    const next: ApiPhotoSession = { ...session };
    next[currentKey] = session.sets;
    // Load target mode sets (or empty)
    const target = session[nextKey] || emptyModeBucket();
    // Deep clone to avoid mutating stored buckets
    next.sets = {
      set1: { ...target.set1, photos: [...target.set1.photos] },
      set2: { ...target.set2, photos: [...target.set2.photos] },
    };
    // Ensure blob URLs exist for the newly active photos
    try {
      for (const p of next.sets.set1.photos) {
        if (!p.url) { p.url = await getPhotoURL(p.id); }
      }
      for (const p of next.sets.set2.photos) {
        if (!p.url) { p.url = await getPhotoURL(p.id); }
      }
    } catch {
      // Non-fatal; UI will try to preload and surface errors if any
    }
    next.mode = mode;
    next.version = session.version + 1;
    next.updatedAt = new Date().toISOString();
    await persistSession(next);
    await updateStorageEstimate();
  }, [session, persistSession]);

  const updateLayoutMode = useCallback(async (layoutMode: LayoutMode) => {
    if (!session) return;
    const next: ApiPhotoSession = { ...session, version: session.version + 1, updatedAt: new Date().toISOString(), layoutMode };
    await persistSession(next);
  }, [session, persistSession]);

  const updateCompetitionName = useCallback(async (competitionName: string) => {
    if (!session) return;
    const next: ApiPhotoSession = { ...session, version: session.version + 1, updatedAt: new Date().toISOString(), competition_name: competitionName };
    await persistSession(next);
  }, [session, persistSession]);

  const clearError = useCallback(() => setError(null), []);

  const getSessionStats = useCallback(() => {
    if (!session) return { set1Photos: 0, set2Photos: 0, totalPhotos: 0, set1Available: 9, set2Available: 9, isComplete: false };
    const gridCapacity = getGridCapacity(session, isPrecision());
    const set1Count = session.sets.set1.photos.length;
    const set2Count = session.sets.set2.photos.length;
    return {
      set1Photos: set1Count,
      set2Photos: set2Count,
      totalPhotos: set1Count + set2Count,
      set1Available: Math.max(0, gridCapacity - Math.min(set1Count, gridCapacity)),
      set2Available: Math.max(0, gridCapacity - Math.min(set2Count, gridCapacity)),
      isComplete: Math.min(set1Count, gridCapacity) === gridCapacity && Math.min(set2Count, gridCapacity) === gridCapacity,
    };
  }, [session]);

  return {
    session,
    sessionId,
    loading,
    error,
    backendAvailable: opfsAvailable, // reused field for banner logic
    addPhotosToSet,
    addPhotosToTurningPoint: async (files: File[]) => {
      if (!session) return;
      // Precision has a single page and must never reach the split below.
      if (isPrecision()) {
        await addPhotosToSet(files, 'set1');
        return;
      }
      // Rally turning-point: 10 per set, 20 total, regardless of orientation
      // (feedback 2026-05-03 — landscape grid auto-expands to 5×2 at 10).
      // Sourced from the central helper so a future cap bump propagates.
      const gridCapacity = TURNING_POINT_PER_SET;
      const maxTotal = gridCapacity * 2;
      const set1Count = session.sets.set1.photos.length;
      const set2Count = session.sets.set2.photos.length;
      const total = set1Count + set2Count;
      if (total + files.length > maxTotal) {
        // Smart-drop: instead of erroring, route the WHOLE batch into the
        // candidate pool. Mirrors useCompetitionSystem's behaviour.
        await addPhotosToCandidates(files);
        return;
      }
      const filesToSet1: File[] = [];
      const filesToSet2: File[] = [];
      for (const f of files) { const currentSet1 = set1Count + filesToSet1.length; if (currentSet1 < gridCapacity) filesToSet1.push(f); else filesToSet2.push(f); }
      if (filesToSet1.length) await addPhotosToSet(filesToSet1, 'set1');
      if (filesToSet2.length) await addPhotosToSet(filesToSet2, 'set2');
    },
    removePhoto,
    updatePhotoState,
    applySettingToAll,
    applyLabelPositionToAll,
    // Candidate pool operations
    addPhotosToCandidates,
    removeCandidate,
    promoteCandidateToSlot,
    demoteSlotToCandidate,
    setCandidateFlag: setCandidateFlagOp,
    updateCandidatePhotoState,
    clearAllCandidates,
    updateSetTitle,
    updateSetTitles,
    reorderPhotos,
    shufflePhotos,
    updateSessionMode,
    updateLayoutMode,
    updateCompetitionName,
    resetSession: async () => {
      // Clear persistent data as well
      try {
        if (handlesRef.current.sessionsDir && session?.id) {
          // Delete the entire session folder (including photos)
          const storage = getStorage();
          await storage.deleteSessionDir(session.id);
          // Recreate empty dirs
          const { dir, photos } = await storage.ensureSessionDirs(session.id);
          handlesRef.current.sessionDir = dir;
          handlesRef.current.photosDir = photos;
        }
      } catch (e) {
        console.warn('Failed to delete session dir, proceeding with in-memory reset', e);
      }
      const id = session?.id || loadOrCreateSessionId();
      const fresh = defaultSession(id);
      // Initialize TRACK titles on reset
      const trackTitles = getTrackTitles();
      fresh.sets = {
        set1: { title: trackTitles.set1, photos: [] },
        set2: { title: trackTitles.set2, photos: [] },
      };
      // Same object on purpose — see the identical aliasing in the loader.
      fresh.setsTrack = fresh.sets;
      fresh.setsTurning = emptyModeBucket();
      await persistSession(fresh);
      setError(null);
      // Revoke all URLs
      for (const url of objectURLsRef.current.values()) URL.revokeObjectURL(url);
      objectURLsRef.current.clear();
      await updateStorageEstimate();
    },
    refreshSession: async () => {
      // Reload session.json from disk and rebuild blob URLs
      try {
        if (handlesRef.current.sessionDir) {
          const storage = getStorage();
          const existing = await storage.readJSON<ApiPhotoSession>(handlesRef.current.sessionDir, 'session.json');
          if (existing) {
            const withUrls: ApiPhotoSession = {
              ...existing,
              sets: {
                set1: { ...existing.sets.set1, photos: [...existing.sets.set1.photos] },
                set2: { ...existing.sets.set2, photos: [...existing.sets.set2.photos] },
              },
            };
            for (const p of withUrls.sets.set1.photos) {
              try { p.url = await getPhotoURL(p.id); } catch { p.url = ''; }
            }
            for (const p of withUrls.sets.set2.photos) {
              try { p.url = await getPhotoURL(p.id); } catch { p.url = ''; }
            }
            setSession(withUrls);
          }
        }
      } catch (e) {
        console.warn('Failed to refresh session from OPFS', e);
      }
    },
    clearError,
    checkBackendHealth: async () => {},
    getSessionStats,
    // storage
    storageQuotaBytes,
    storageUsedBytes,
    storagePercentFree,
    isStorageLow,
    updateStorageEstimate,
  };
}


