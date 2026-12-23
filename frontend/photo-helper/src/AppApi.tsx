import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Container,
  Typography,
  Box,
  Paper,
  Chip,
  Alert,
  Button,
  IconButton,
  Modal,
  Backdrop,
  Fade,
  useMediaQuery,
  useTheme,
  Link,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  TextField,
  Snackbar,
  Tooltip,
  LinearProgress,
  CircularProgress
} from '@mui/material';
import {
  FlightTakeoff,
  Close,
  PictureAsPdf,
  Shuffle,
  Warning,
  Home,
  Map,
  HelpOutlined,
} from '@mui/icons-material';
import { useCompetitionSystem, type SaveProblem } from './hooks/useCompetitionSystem';
import { useClipboardPaste } from './hooks/useClipboardPaste';
import { useMapPicksSync } from './hooks/useMapPicksSync';
import { useStableCallback } from './hooks/useStableCallback';
import { countBucket, track, type UsageEvents } from '@airq/shared-usage';
import { reportLeaveChoice, reportLeftovers, reportPdfExport, reportPdfFailure, reportPhotosAdded, reportStartFailure } from './usageReports';
import { startPhotoHelperTour, startEditorModalTour, scheduleAutoStartTour, markTourSeen } from './onboarding/photoHelperTour';
import {
  buildEditorPicks,
  flushPendingEditorPicks,
  scheduleWriteEditorPicks,
} from './handoff/editorPicksWriter';
import { getStorage, type DirectoryHandle } from '@airq/shared-storage';
import { GridSizedDropZone } from './components/GridSizedDropZone';
import { PhotoGridApi } from './components/PhotoGridApi';
import { EditableHeading } from './components/EditableHeading';
import { PhotoEditorModalBody } from './components/PhotoEditorModalBody';
import { AspectRatioSelector } from './components/AspectRatioSelector';
import { LabelingSelector } from './components/LabelingSelector';
import { ModeSelector } from './components/ModeSelector';
import { TurningPointLayout } from './components/TurningPointLayout';
import { LayoutModeSelector } from './components/LayoutModeSelector';
import { CompetitionSelector } from './components/CompetitionSelector';
import { CreateCompetitionButton } from './components/CreateCompetitionButton';
import { CleanupModal } from './components/CleanupModal';
import { CandidateTray } from './components/CandidateTray';
import { ImportPhotosControl } from './components/ImportPhotosControl';
import { SaveProblemAlert } from './components/SaveProblemAlert';
import { LeaveUnsavedDialog } from './components/LeaveUnsavedDialog';
import { StartupScreen } from './components/StartupScreen';
import { useAspectRatio } from './contexts/AspectRatioContext';
import { useLabeling } from './contexts/LabelingContext';
import { useI18n } from './contexts/I18nContext';
import { useLayoutMode } from './contexts/LayoutModeContext';
import { generatePDF, type PdfProgress } from './utils/pdfGenerator';
import { generateTurningPointLabels } from './utils/imageProcessing';
import { resolveDiscipline } from './utils/parseDiscipline';
import type { Discipline } from './utils/parseDiscipline';
import { buildPdfSets } from './utils/buildPdfSets';
import { gridShapeFor } from './utils/gridShapeFor';
import { pickEffectiveLayout } from './utils/pickEffectiveLayout';
import { deriveSet2FromSet1 } from './utils/autoPrefillSetTitle';
import { findOverfilledSets } from './utils/findOverfilledSets';
import { getGridCapacity } from './utils/getGridCapacity';
import { goToPlacement } from './utils/goToPlacement';
import { goToStart } from './utils/goToStart';
import { mergeSelectedPhotoPatch } from './utils/mergeSelectedPhotoPatch';
import type { ApiPhoto } from './types/api';

function AppApi() {
  // Desktop launcher passes `?discipline=precision|rally` when opening this app
  // (desktop/main.js:205). Default to rally for web / legacy sessions.
  // Resolved once at mount, and stable for the page's lifetime: the URL param
  // if present, else the discipline map-corridors persisted for this
  // competition (settled by the boot gate in main.tsx), else rally.
  const discipline: Discipline = useMemo(() => resolveDiscipline(window.location.search), []);
  const isPrecision = discipline === 'precision';

  // No `as any`: that cast let `UseCompetitionSystemResult` drift five members
  // out of date and hid the fact that `resetSession` was never returned at all.
  // Typed, the compiler now catches the next drift instead of the next reader.
  const sessionHookResult = useCompetitionSystem();
  const {
    session,
    loading,
    error,
    addPhotosToSet,
    removePhoto,
    updatePhotoState,
    updateSetTitle,
    updateSessionMode,
    updateLayoutMode,
    updateSessionCompetitionName,
    getSessionStats,
    clearError,
    // Competition-specific features (only available in OPFS mode)
    currentCompetition,
    competitions,
    createNewCompetition,
    switchToCompetition,
    deleteCompetition,
    cleanupCandidates,
    storageStats,
    performCleanup,
    dismissCleanup,
    updateStorageStats,
    isDesktopManaged,
    // Candidate pool operations (see docs/CANDIDATE_PHOTOS.md)
    addPhotosToCandidates,
    addExistingCandidate,
    importPickToSets,
    reconcilePlacedToSets,
    removeCandidate,
    promoteCandidateToSlot,
    addPlaceholderToSet,
    demoteSlotToCandidate,
    setCandidateFlag,
    setCandidateLabel,
    setCandidateFilename,
    updateCandidatePhotoState,
    deleteCandidates,
    // Drains the persistence queue. Fired at every point where the page (or
    // the desktop shell) is about to stop running this renderer.
    flushPersistence,
    startupFailure,
    retryStartup,
    saveProblem,
    retrySave,
    savingPhotos,
  } = sessionHookResult;

  // i18n — declared near the top: a callback below that lists `t` in its deps
  // array would hit the temporal dead zone and crash on render if `t` came later.
  const { t } = useI18n();

  // Onboarding tour — replay from the "?" button; auto-start once on first run.
  // `t`'s identity changes when I18nContext re-renders, so read it via a ref and
  // run the auto-start effect ONCE on mount (see Map Corridors review note).
  const tRef = useRef(t);
  tRef.current = t;
  // The "answer sheets" step differs by discipline (rally: Set 1/Set 2;
  // precision: a single sheet). `discipline` is parsed once at mount (above),
  // so a ref keeps the once-on-mount effect stable.
  const isPrecisionRef = useRef(false);
  isPrecisionRef.current = discipline === 'precision';
  // The editor onboarding can OPEN the modal on a real photo and demonstrate the
  // controls (not just describe them). These refs are populated lower down (once
  // the photo sources + setSelectedPhoto exist); the tour reads them at runtime.
  const openEditorForTourRef = useRef<() => boolean>(() => false);
  const closeEditorForTourRef = useRef<() => void>(() => {});
  const tourOpts = () => ({
    isPrecision: isPrecisionRef.current,
    openEditor: () => openEditorForTourRef.current(),
    closeEditor: () => closeEditorForTourRef.current(),
  });
  const handleStartTour = useCallback(() => {
    markTourSeen();
    startPhotoHelperTour(tRef.current, tourOpts());
  }, []);
  useEffect(() => {
    return scheduleAutoStartTour(() => startPhotoHelperTour(tRef.current, { ...tourOpts(), start: 'auto' }));
  }, []);
  // The editor modal also hosts its own "?" that highlights the controls in place.
  const startEditorTour = useCallback(() => startEditorModalTour(tRef.current), []);

  // Candidate photos — derived from session for stable rendering. The pool
  // is optional on older sessions, so default to empty.
  const candidatePhotos: ApiPhoto[] = session?.candidates?.photos ?? [];

  // `pm-` ids already placed in a set across any discipline bucket. Fed to
  // useMapPicksSync so a re-sync never re-inserts an auto-routed photo into
  // the tray (placed photos drop their flag + leave the candidate pool, so
  // the candidates-only dedup can't see them). Recomputed whenever the sets
  // change. See docs/CANDIDATE_PHOTOS.md "Map-pick auto-routing".
  const placedPmIds: ReadonlySet<string> = useMemo(() => {
    const ids = new Set<string>();
    const collect = (sets?: { set1: { photos: ApiPhoto[] }; set2: { photos: ApiPhoto[] } }) => {
      if (!sets) return;
      for (const setKey of ['set1', 'set2'] as const) {
        for (const p of sets[setKey].photos) {
          if (p.id.startsWith('pm-')) ids.add(p.id);
        }
      }
    };
    collect(session?.sets);
    collect(session?.setsTrack);
    collect(session?.setsTurning);
    return ids;
  }, [session?.sets, session?.setsTrack, session?.setsTurning]);

  // Phase 8b of photo-map-culling — resolve the per-competition dirs
  // and mount the map-picks sync hook. The dirs come from the OPFS
  // layout `competitions/{compId}/{photos,}`; matches map-corridors'
  // useCorridorSessionOPFS resolution, so the writer + reader agree
  // on paths.
  //
  // Both pieces of state are SELF-DESCRIBING — they carry the competition id
  // they belong to, and the values consumers see are derived from that id at
  // RENDER time. Clearing them from inside the effect instead (the obvious
  // shape) is one render too late: in the commit where `currentCompetition`
  // flips from A to B, `candidatePhotos` below is already B's list while the
  // state still holds A's handles, and React runs CHILD passive effects before
  // the parent's — so every newly mounted `CandidateThumbImage` for a B id
  // would start `resolveCandidateThumb` against A's `photos/` before the reset
  // ran. That resolver is module-level and uncancellable, so it would read
  // A/photos/thumbs/{idB} (miss), generate, and persist B's thumb INTO A —
  // committed as `persisted`, so B never gets it at all while A accumulates
  // orphans. Deriving makes the very first render after a switch report
  // "still resolving", which is the tri-state CandidateTray keys off.
  const [pmcDirs, setPmcDirs] = useState<{
    compId: string;
    competitionDir: DirectoryHandle;
    photosDir: DirectoryHandle;
  } | null>(null);
  // Competition whose dir resolution FAILED (OPFS unavailable, permission
  // revoked, transient I/O during init) — drives a sticky banner, because
  // without it the editor looks normal while the map → editor handoff is
  // silently dead. Same id-keyed reasoning as above.
  const [pmcFailedCompId, setPmcFailedCompId] = useState<string | null>(null);
  const pmcCompetitionId = currentCompetition?.id ?? null;
  const pmcResolved = pmcDirs && pmcDirs.compId === pmcCompetitionId ? pmcDirs : null;
  const pmcCompetitionDir = pmcResolved?.competitionDir ?? null;
  const pmcPhotosDir = pmcResolved?.photosDir ?? null;
  // A resolved competition is never "unavailable", even if an earlier attempt
  // for the same id failed (StrictMode's double-invoked effect, or a transient
  // I/O error on the first pass) — this is what the old `setPmcSyncUnavailable(false)`
  // on the success path did.
  const pmcSyncUnavailable =
    pmcCompetitionId !== null && pmcFailedCompId === pmcCompetitionId && pmcResolved === null;
  useEffect(() => {
    let cancelled = false;
    if (!pmcCompetitionId) return;
    void (async () => {
      try {
        const storage = getStorage();
        const handles = await storage.init();
        const competitionsDir = await storage.getDirectoryHandle(handles.root, 'competitions', { create: true });
        const compDir = await storage.getDirectoryHandle(competitionsDir, pmcCompetitionId, { create: true });
        const photosDir = await storage.getDirectoryHandle(compDir, 'photos', { create: true });
        if (cancelled) return;
        setPmcDirs({ compId: pmcCompetitionId, competitionDir: compDir, photosDir });
      } catch (err) {
        console.warn('[AppApi] failed to resolve photo-map-culling dirs:', err);
        if (!cancelled) setPmcFailedCompId(pmcCompetitionId);
      }
    })();
    return () => { cancelled = true; };
  }, [pmcCompetitionId]);

  const pmcSessionApi = useMemo(() => ({
    candidates: candidatePhotos,
    placedIds: placedPmIds,
    // Active discipline — drives which placed picks reflow on a break change
    // (only the visible discipline; the other reconciles when it's shown).
    mode: session?.mode ?? 'track',
    addCandidate: addExistingCandidate,
    importPick: importPickToSets,
    reconcilePlaced: reconcilePlacedToSets,
    removeCandidate,
    setCandidateFlag,
    setCandidateLabel,
    setCandidateFilename,
  }), [candidatePhotos, placedPmIds, session?.mode, addExistingCandidate, importPickToSets, reconcilePlacedToSets, removeCandidate, setCandidateFlag, setCandidateLabel, setCandidateFilename]);

  useMapPicksSync(pmcCompetitionDir, pmcPhotosDir, pmcSessionApi);

  // Phase B — write photo-helper-picks.json on every candidate change so
  // map-corridors picks up label edits made in this app. Debounced 300ms
  // by the writer; pagehide flushes best-effort.
  useEffect(() => {
    if (!pmcCompetitionDir) return;
    try {
      const storage = getStorage();
      const picks = buildEditorPicks(candidatePhotos);
      scheduleWriteEditorPicks(storage, pmcCompetitionDir, picks);
    } catch (err) {
      console.warn('[AppApi] scheduleWriteEditorPicks failed:', err);
    }
  }, [candidatePhotos, pmcCompetitionDir]);

  // Last-chance drains. `pagehide` covers tab close / navigation;
  // visibility-hidden fires earlier and far more reliably on mobile, where
  // `pagehide` can be skipped entirely. Both are best-effort by nature — OPFS
  // writes started here may not complete — but the editor's 150 ms debounce
  // bounds what a missed one can cost to the very last interaction.
  useEffect(() => {
    const flushAll = () => {
      void flushPendingEditorPicks();
      void flushPersistence();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushAll();
    };
    window.addEventListener('pagehide', flushAll);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushAll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushPersistence]);

  // True from the click on an exit until the page goes away or the user has to
  // decide; saving a batch of photos can take seconds.
  const [leaving, setLeaving] = useState(false);
  // The exit the user asked for, held back because this work is not saved.
  const [heldExit, setHeldExit] = useState<{ problem: SaveProblem; exit: () => Promise<void> } | null>(null);

  // One report when saving starts to fail and one when it works again, however
  // many edits fail in between.
  const saveFailing = Boolean(saveProblem);
  const reportedSaveFailing = useRef(false);
  useEffect(() => {
    if (saveFailing === reportedSaveFailing.current) return;
    reportedSaveFailing.current = saveFailing;
    if (saveFailing) track('save_failed');
    else track('save_recovered');
  }, [saveFailing]);
  useEffect(() => {
    if (startupFailure) reportStartFailure(startupFailure);
  }, [startupFailure]);

  /**
   * Leave through `exit` once everything is saved, or ask first when something
   * cannot be. EVERY button that leaves the editor must go through here: the
   * unsaved photos exist only in this page's memory (LPH-02, 2026-12-23).
   */
  const leaveEditor = async (exit: () => Promise<void>) => {
    setLeaving(true);
    try {
      const problem = await flushPersistence();
      if (problem) setHeldExit({ problem, exit });
      else await exit();
    } finally {
      // Also after a successful exit: the browser may bring this very page back
      // from its cache when the user presses Back.
      setLeaving(false);
    }
  };

  // Session identifiers and storage stats come from the OPFS-backed
  // useCompetitionSystem hook — no network round-trip, so availability is
  // implicit. Previously these were ternaries fanning out between an OPFS and
  // a legacy FastAPI path.
  const sessionId = session?.id;
  const isStorageLow = storageStats?.isLow;
  const storagePercentFree = storageStats?.percentUsed ? 100 - storageStats.percentUsed : null;
  const storageUsedBytes = storageStats?.usedBytes;
  const storageQuotaBytes = storageStats?.quotaBytes;
  const updateStorageEstimate = updateStorageStats;
  const addPhotosToTurningPoint = sessionHookResult.addPhotosToTurningPoint || addPhotosToSet;
  const updateSetTitles = sessionHookResult.updateSetTitles || updateSetTitle;
  // Feature support flags (default false) and function refs when supported
  const supportsReorder = Boolean(sessionHookResult.reorderPhotos);
  const reorderPhotos = supportsReorder ? sessionHookResult.reorderPhotos : undefined;
  const supportsShuffle = Boolean(sessionHookResult.shufflePhotos);
  const shufflePhotos = supportsShuffle ? sessionHookResult.shufflePhotos : undefined;
  const updateCompetitionName = updateSessionCompetitionName;
  const supportsRefresh = Boolean(sessionHookResult.refreshSession);
  const refreshSession = supportsRefresh ? sessionHookResult.refreshSession : undefined;
  const supportsApplyToAll = Boolean(sessionHookResult.applySettingToAll);
  const applySettingToAll = supportsApplyToAll ? sessionHookResult.applySettingToAll : undefined;
  // Mirrors the supportsApplyToAll pattern above. Without this Boolean gate
  // the prop would be always-truthy (the hook unconditionally exposes the
  // function) and the "Sync corner to all" button would render even on a
  // hook variant that doesn't implement label sync — a click then becomes a
  // silent no-op. Consistent gating across all session-bulk operations.
  const supportsApplyLabelPositionToAll = Boolean(sessionHookResult.applyLabelPositionToAll);
  const applyLabelPositionToAll = supportsApplyLabelPositionToAll ? sessionHookResult.applyLabelPositionToAll : undefined;
  
  const { currentRatio } = useAspectRatio();
  const { generateLabel } = useLabeling();
  const { setLayoutMode, layoutMode } = useLayoutMode();
  // Same rule as the warning above the sheets, which is computed further down,
  // after the early return for "no competition".
  const overfilledCount = session ? findOverfilledSets(session, layoutMode, isPrecision).length : 0;
  useEffect(() => {
    if (overfilledCount > 0) track('set_overfilled', { sets: countBucket(overfilledCount) });
  }, [overfilledCount]);
  const theme = useTheme();
  const isLargeScreen = useMediaQuery(theme.breakpoints.up('lg')); // lg = 1200px by default
  
  // State for delete confirmation dialog
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [competitionToDelete, setCompetitionToDelete] = useState<{ id: string; name: string } | null>(null);

  // State for rename competition dialog
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [renameText, setRenameText] = useState('');

  // Post-export cleanup dialog (offers to delete unused candidates after a
  // successful PDF generation). Snapshots BOTH the count AND the specific
  // candidate ids at export time so adding more candidates between dialog
  // open and confirm doesn't sweep them away (PR #62 review IMP-4).
  const [cleanupCandidatesDialog, setCleanupCandidatesDialog] = useState<{ count: number; sizeMB: number; ids: string[] } | null>(null);

  // Snackbar shown when smart-drop routes a slot-targeted batch into the
  // candidate tray (because the batch exceeded remaining slot capacity).
  // First dev-test feedback 2026-05-12: the routing was silent and felt
  // like the photos "disappeared" from the user's perspective.
  const [dropToast, setDropToast] = useState<{ count: number } | null>(null);

  // Snackbar shown when "Add photos" skips files already in the session
  // (content-hash re-import dedup, ADR-020) — so fewer-than-selected photos
  // appearing isn't a mystery.
  const [dupToast, setDupToast] = useState<{ count: number } | null>(null);

  // Friendly, actionable surface for a PDF export failure (replaces a raw
  // native alert showing the technical message). Most failures are "a photo
  // lost its image bytes"; the message tells the user how to recover.
  const [pdfError, setPdfError] = useState<string | null>(null);

  // Live progress of a running PDF export, or null when none is running.
  // Doubles as the export's busy flag: the Generate button is disabled while
  // it is non-null. WHY it exists at all — the export now yields to the event
  // loop between photos so the window stays responsive, which also means the
  // button is clickable mid-run and the user gets no feedback that anything is
  // happening. (`generatePDF` additionally coalesces a concurrent second call,
  // so this is the friendly half of a two-layer guard, not the only one.)
  // Declared here, before every memo/handler that reads it — AppApiSmoke exists
  // to catch a hoisting mistake in this file.
  const [pdfProgress, setPdfProgress] = useState<PdfProgress | null>(null);

  // Hint snackbar for cross-set slot→slot drags (out of scope in v1 per
  // docs/CANDIDATE_PHOTOS.md). Previously a silent no-op (PR #62 review I4).
  const [crossSetHintOpen, setCrossSetHintOpen] = useState(false);

  // Error snackbar for cleanup-dialog failures (PR #62 review IMP-5). The
  // hook's `deleteCandidates` rethrows on OPFS partial failure (CRIT-3); the
  // snackbar replaces the previous blocking `alert()` and is i18n-friendly.
  const [cleanupErrorToast, setCleanupErrorToast] = useState<string | null>(null);

  // Wrapper around the hook's `addPhotosToSet` that surfaces the smart-drop
  // routing result. Calling sites stay simple — they just pass files + set.
  // The hook owns error reporting via `setError` → global Alert (PR #62
  // review IMP-8: dropped dead AppApi try/catch); we just react to the
  // 'ok'-arm tray-routing for the toast.
  const handleAddToSet = async (files: File[], setKey: 'set1' | 'set2') => {
    const result = await addPhotosToSet(files, setKey);
    if (result?.kind === 'ok') reportPhotosAdded('drop', result.count, result.routedTo === 'tray' ? 'tray' : 'set');
    if (result?.kind === 'ok' && result.routedTo === 'tray' && result.count > 0) {
      setDropToast({ count: result.count });
    }
  };

  // Wrapper around the hook's `addPhotosToCandidates` that surfaces the re-import
  // dedup (ADR-020). The dedup happens hook-side for every caller; this only adds
  // the toast at the user-facing import sites so a skipped duplicate isn't silent.
  const handleAddCandidates = async (files: File[], source: UsageEvents['photos_added']['source']) => {
    if (!addPhotosToCandidates) return;
    const r = await addPhotosToCandidates(files);
    if (r) reportPhotosAdded(source, r.added, 'tray');
    if (r && r.duplicates > 0) setDupToast({ count: r.duplicates });
  };

  // Initial drop for rally turning-point distributes across set1+set2; on total
  // overflow the hook routes everything to the candidate tray. Surface the toast
  // the same way `handleAddToSet` does (PR #62 review I1).
  const handleInitialTurningPointDrop = async (files: File[]) => {
    const result = await addPhotosToTurningPoint(files);
    if (result?.kind === 'ok') reportPhotosAdded('drop', result.count, result.routedTo === 'tray' ? 'tray' : 'set');
    if (result?.kind === 'ok' && result.routedTo === 'tray' && result.count > 0) {
      setDropToast({ count: result.count });
    }
  };

  // Ctrl+V from Total Commander / Explorer / Finder, or from a screenshot
  // tool, lands here. Pasted photos go into the candidate tray (slotless
  // pool) because the user hasn't specified a slot — they can then drag to
  // the right grid position. Same destination the GridSizedDropZone uses
  // when initial drops overflow capacity. Disabled until a competition is
  // loaded so a pre-mount paste can't race the session bootstrap.
  const { pasteError, clearPasteError } = useClipboardPaste({
    addFiles: (files) => {
      void handleAddCandidates(files, 'paste');
    },
    disabled: !session || !addPhotosToCandidates,
  });

  // selectedPhoto.setKey === 'candidates' for tray-source photos. Label is
  // empty in that case (tray photos have no slot index). The modal reuses
  // the same editor and persistence dispatches to the right hook method.
  const [selectedPhoto, setSelectedPhoto] = useState<{
    photo: ApiPhoto;
    setKey: 'set1' | 'set2' | 'candidates';
    label: string;
  } | null>(null);

  const stats = getSessionStats();
  const SHOW_WELCOME_INSTRUCTIONS = false;

  // Humanize bytes
  const formatBytes = (b?: number | null) => {
    if (b == null) return 'unknown';
    const units = ['B','KB','MB','GB','TB'];
    let v = b;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${v.toFixed(1)} ${units[i]}`;
  };

  // Log relation ID to console (removed from UI)
  useEffect(() => {
    if (sessionId) {
      console.log('Session ID:', sessionId);
    }
  }, [sessionId]);

  // Sync layout mode with session
  useEffect(() => {
    if (session?.layoutMode) {
      setLayoutMode(session.layoutMode);
    }
  }, [session?.layoutMode, setLayoutMode]);

  // Precision-track auto-layout switching removed (first dev-test feedback
  // 2026-05-12): the 9→10 portrait flip is gone. Users pick layout manually
  // via `LayoutModeSelector`; capacity follows that choice via
  // `getGridCapacity`. The candidate tray now absorbs any drop that exceeds
  // the current slot capacity, so a "10th photo" no longer needs a special
  // path. (Rally turning-point's grid column expand from 3×3 → 5×2 at 10
  // photos in landscape is left in place — it's not a layout-mode change,
  // just grid columns within landscape — but can be re-evaluated if it also
  // feels confusing.)

  // Label for a slotted photo at a given index in set1/set2, mirroring the grid
  // labels (mode-aware). Extracted so photo-click AND modal prev/next nav share
  // one source of truth. Candidate (tray) photos have no slot index → ''.
  const computeLabelForSlot = (setKey: 'set1' | 'set2', photoIndex: number): string => {
    if (session?.mode === 'turningpoint') {
      // Turning point mode: SP, TP1, TP2, ..., FP
      const set1Count = session.sets.set1.photos.length;
      // Precision mode hides set2 in the UI, so labels also ignore it
      // (keeps SP/TP/FP sequence anchored to the single visible grid).
      const set2Count = isPrecision ? 0 : session.sets.set2.photos.length;
      const turningPointLabels = generateTurningPointLabels(set1Count, set2Count, session.layoutMode || 'landscape');
      return (setKey === 'set1' ? turningPointLabels.set1[photoIndex] : turningPointLabels.set2[photoIndex]) || 'X';
    }
    // Track mode: use labeling context (letters or numbers) with offset
    if (setKey === 'set1') {
      return generateLabel(photoIndex);
    }
    const set1Count = session?.sets.set1?.photos?.length || 0;
    return generateLabel(photoIndex, set1Count); // Continue sequence from Set 1
  };

  const handlePhotoClick = (photo: ApiPhoto, setKey: 'set1' | 'set2') => {
    const setPhotos = session?.sets[setKey].photos || [];
    const photoIndex = setPhotos.findIndex((p: ApiPhoto) => p.id === photo.id);
    setSelectedPhoto({ photo, setKey, label: computeLabelForSlot(setKey, photoIndex) });
  };

  // Click handler for tray thumbs — opens the same editor modal, label is
  // empty because tray photos have no slot index yet.
  const handleCandidateClick = (photo: ApiPhoto) => {
    setSelectedPhoto({ photo, setKey: 'candidates', label: '' });
  };

  // Tour hooks: open the first available photo (set1 → set2 → tray) so the editor
  // onboarding can demonstrate on a real photo; false if there's nothing to open
  // (the editor steps then fall back to centered descriptions). Close = dismiss.
  openEditorForTourRef.current = () => {
    const s1 = session?.sets.set1.photos[0];
    if (s1) { handlePhotoClick(s1, 'set1'); return true; }
    const s2 = !isPrecision ? session?.sets.set2.photos[0] : undefined;
    if (s2) { handlePhotoClick(s2, 'set2'); return true; }
    const tray = candidatePhotos[0];
    if (tray) { handleCandidateClick(tray); return true; }
    return false;
  };
  closeEditorForTourRef.current = () => setSelectedPhoto(null);


  // The ordered photo list the modal navigates within — the set/pool the
  // currently-open photo came from. Used by prev/next arrows + arrow keys.
  const modalPhotoList: ApiPhoto[] = selectedPhoto
    ? (selectedPhoto.setKey === 'candidates'
        ? (session?.candidates?.photos || [])
        : (session?.sets[selectedPhoto.setKey]?.photos || []))
    : [];

  // Step to the previous/next photo within the same set/pool. Clamps at the
  // ends (no wrap), regenerating the label for slotted photos.
  const navigateModalPhoto = useCallback((dir: -1 | 1) => {
    setSelectedPhoto(prev => {
      if (!prev) return prev;
      const list = prev.setKey === 'candidates'
        ? (session?.candidates?.photos || [])
        : (session?.sets[prev.setKey]?.photos || []);
      const idx = list.findIndex((p: ApiPhoto) => p.id === prev.photo.id);
      if (idx === -1) return prev;
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= list.length) return prev;
      const nextPhoto = list[nextIdx];
      const label = prev.setKey === 'candidates' ? '' : computeLabelForSlot(prev.setKey, nextIdx);
      return { photo: nextPhoto, setKey: prev.setKey, label };
    });
  // computeLabelForSlot closes over session/isPrecision/generateLabel; session
  // is the meaningful dependency for the list + label recompute.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, isPrecision, generateLabel]);

  const modalIndex = selectedPhoto ? modalPhotoList.findIndex((p: ApiPhoto) => p.id === selectedPhoto.photo.id) : -1;
  const canPrev = modalIndex > 0;
  const canNext = modalIndex >= 0 && modalIndex < modalPhotoList.length - 1;

  // Arrow-key navigation while the modal is open.
  useEffect(() => {
    if (!selectedPhoto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); navigateModalPhoto(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); navigateModalPhoto(1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedPhoto, navigateModalPhoto]);

  // Tray → slot promotion. The hook handles swap-on-occupied semantics and the
  // capacity clamp for out-of-range indices (PR #62 review C1). Errors are
  // routed through the hook's internal try/catch → global error banner; no
  // local try/catch needed (PR #62 review IMP-8 — dead catch was misleading).
  const handleCandidateDropped = (setKey: 'set1' | 'set2') => async (candidateId: string, slotIndex: number) => {
    if (!promoteCandidateToSlot) return;
    await promoteCandidateToSlot(candidateId, setKey, slotIndex);
  };

  // Slot → tray demotion when a slot photo is dragged onto the tray drop zone.
  const handleSlotDroppedToTray = async (payload: { setKey: 'set1' | 'set2'; photoId: string }) => {
    if (!demoteSlotToCandidate) return;
    await demoteSlotToCandidate(payload.setKey, payload.photoId);
  };

  // "Send to Set X" from the tray toolbar. If the target set is full, we ask
  // the hook for a swap with the LAST slot photo by passing `capacity - 1`;
  // otherwise we append at the next empty index. The hook clamps anyway, but
  // computing it here keeps the intent explicit at the call site.
  const handleSendCandidateToSet = async (photoId: string, setKey: 'set1' | 'set2') => {
    if (!session || !promoteCandidateToSlot) return;
    // No cast: `ApiPhotoSession` already satisfies `SessionShape` structurally
    // (`mode` + optional `layoutMode`), which is the whole point of that helper
    // taking a minimal shape instead of the full session type.
    const capacity = getGridCapacity(session);
    const slotCount = session.sets[setKey].photos.length;
    const slotIndex = slotCount < capacity ? slotCount : Math.max(0, capacity - 1);
    await promoteCandidateToSlot(photoId, setKey, slotIndex);
  };

  // "Send to TP photos": route a tray candidate into the turning-point set.
  // There is no always-on TP container — turning-point photos ARE set1/set2
  // while the editor is in turning-point mode. So: if already in TP mode, place
  // directly; otherwise switch mode first and let the effect below finish the
  // placement once `session.mode` has actually flipped (updateSessionMode is
  // async, and `handleSendCandidateToSet` below reads the slot count from the
  // rendered session, so it has to run after the switch has rendered). Reuses the existing tested
  // promote path — no new session-mutation logic.
  const [pendingTPSend, setPendingTPSend] = useState<string | null>(null);

  const handleSendCandidateToTP = async (photoId: string) => {
    if (!session) return;
    if (session.mode === 'turningpoint') {
      await handleSendCandidateToSet(photoId, 'set1');
      return;
    }
    setPendingTPSend(photoId);
    if (updateSessionMode) await updateSessionMode('turningpoint');
  };

  useEffect(() => {
    if (!pendingTPSend) return;
    if (session?.mode !== 'turningpoint') return;
    const photoId = pendingTPSend;
    setPendingTPSend(null);
    // Only place if the candidate is still in the pool (it may have been moved
    // or deleted between the mode switch and this effect firing).
    if (session.candidates?.photos?.some((p: ApiPhoto) => p.id === photoId)) {
      void handleSendCandidateToSet(photoId, 'set1');
    }
  // handleSendCandidateToSet closes over the fresh post-switch session; keying
  // on session.mode + pendingTPSend is the intended trigger.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.mode, pendingTPSend]);

  const handlePhotoUpdate = useCallback((
    setKey: 'set1' | 'set2' | 'candidates',
    photoId: string,
    canvasState: Partial<ApiPhoto['canvasState']>,
  ) => {
    // Dispatch to the right backend method — slot photos go through
    // updatePhotoState, candidates through updateCandidatePhotoState. The
    // explicit `void` prefix marks fire-and-forget intent (PR #62 review
    // IMP-8) — hook owns its error reporting via `setError`, and we want the
    // optimistic local state update below to happen synchronously rather
    // than waiting on persistence.
    if (setKey === 'candidates') {
      if (updateCandidatePhotoState) void updateCandidatePhotoState(photoId, canvasState);
    } else {
      void updatePhotoState(setKey, photoId, canvasState);
    }

    // Optimistically update the selected photo. FUNCTIONAL and id-guarded (the
    // guard lives in the updater, see mergeSelectedPhotoPatch): commits are
    // debounced, so one can land after the editor was closed or paged to the
    // next photo, and a closure-captured `selectedPhoto` would then re-open the
    // modal or revert the new selection.
    setSelectedPhoto(prev => mergeSelectedPhotoPatch(prev, photoId, canvasState));
  }, [updatePhotoState, updateCandidatePhotoState]);

  /**
   * Close the editor and re-sync the grid with whatever the modal changed.
   * One definition for all three exits (backdrop click, the panel's ✕, Esc).
   */
  const closeModal = useCallback(() => {
    setSelectedPhoto(null);
    if (supportsRefresh && refreshSession) {
      refreshSession();
    }
  }, [supportsRefresh, refreshSession]);

  const handlePhotoRemove = (setKey: 'set1' | 'set2' | 'candidates', photoId: string) => {
    // Close editor optimistically; persistence is fire-and-forget (errors
    // surface via the global Alert from `setError`). Explicit `void`
    // documents the intent (PR #62 review IMP-8).
    if (selectedPhoto?.photo.id === photoId) {
      setSelectedPhoto(null);
    }
    if (setKey === 'candidates') {
      if (removeCandidate) void removeCandidate(photoId);
    } else {
      void removePhoto(setKey, photoId);
    }
  };

  // Delete confirmation handlers
  const handleDeleteCompetitionClick = (competition: { id: string; name: string }) => {
    setCompetitionToDelete(competition);
    setDeleteConfirmOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (competitionToDelete) {
      await deleteCompetition(competitionToDelete.id);
      setDeleteConfirmOpen(false);
      setCompetitionToDelete(null);
    }
  };

  const handleDeleteCancel = () => {
    setDeleteConfirmOpen(false);
    setCompetitionToDelete(null);
  };

  // Rename confirmation handlers
  const handleRenameClick = () => {
    if (currentCompetition) {
      setRenameText(currentCompetition.name);
      setRenameDialogOpen(true);
    }
  };

  const handleRenameConfirm = async () => {
    if (renameText.trim() && currentCompetition) {
      await updateCompetitionName(renameText.trim());
      setRenameDialogOpen(false);
      setRenameText('');
    }
  };

  const handleRenameCancel = () => {
    setRenameDialogOpen(false);
    setRenameText('');
  };

  const handlePhotoMove = (setKey: 'set1' | 'set2', fromIndex: number, toIndex: number) => {
    // Use the new reorderPhotos function from the hook
    if (supportsReorder && reorderPhotos) {
      reorderPhotos(setKey, fromIndex, toIndex);
    }
  };

  // --- Stable prop bundles for the memoized photo grids --------------------
  //
  // `PhotoGridApi` and everything under it is memoized now, but a memo only
  // helps when its props keep their identity. Every handler below used to be a
  // fresh inline arrow in the JSX, so on each of the TWO AppApi renders a
  // single slider tick produces (optimistic state, then the persisted session)
  // both grids re-rendered all their slots.
  //
  // The four wrapped in `useStableCallback` read live state — `session` for the
  // slot label, `selectedPhoto` for the close-on-delete — so a `useCallback`
  // keyed honestly on that state would change identity on exactly the renders
  // we are trying to skip, i.e. it would not memoize anything. The latest-ref
  // wrapper keeps them correct instead. They are only ever invoked from DOM
  // events, which is the wrapper's contract.
  const handlePhotoClickStable = useStableCallback(handlePhotoClick);
  const handlePhotoRemoveStable = useStableCallback(handlePhotoRemove);
  const handlePhotoMoveStable = useStableCallback(handlePhotoMove);
  const handleAddToSetStable = useStableCallback(handleAddToSet);
  const handleInitialTurningPointDropStable = useStableCallback(handleInitialTurningPointDrop);
  const handleCrossSetDropRejected = useCallback(() => setCrossSetHintOpen(true), []);
  const handleCandidateDroppedStable = useStableCallback(
    (setKey: 'set1' | 'set2', candidateId: string, slotIndex: number) => {
      void handleCandidateDropped(setKey)(candidateId, slotIndex);
    },
  );

  /**
   * One frozen bundle of grid handlers per set key.
   * @returns the props `PhotoGridApi` needs for that set; identity-stable for
   * the lifetime of the page because every member closes over stable wrappers
   * only. Built by a factory so the two sets cannot drift apart.
   */
  const makeSetHandlers = useCallback(
    (setKey: 'set1' | 'set2') => ({
      onPhotoUpdate: (photoId: string, canvasState: ApiPhoto['canvasState']) =>
        handlePhotoUpdate(setKey, photoId, canvasState),
      onPhotoRemove: (photoId: string) => handlePhotoRemoveStable(setKey, photoId),
      onPhotoClick: (photo: ApiPhoto) => handlePhotoClickStable(photo, setKey),
      onPhotoMove: (fromIndex: number, toIndex: number) => handlePhotoMoveStable(setKey, fromIndex, toIndex),
      onFilesDropped: (files: File[]) => { void handleAddToSetStable(files, setKey); },
      onCandidateDropped: (candidateId: string, slotIndex: number) =>
        handleCandidateDroppedStable(setKey, candidateId, slotIndex),
      onCandidateDroppedAtZero: (candidateId: string) =>
        handleCandidateDroppedStable(setKey, candidateId, 0),
      onCrossSetDropRejected: handleCrossSetDropRejected,
    }),
    [
      handlePhotoUpdate,
      handlePhotoRemoveStable,
      handlePhotoClickStable,
      handlePhotoMoveStable,
      handleAddToSetStable,
      handleCandidateDroppedStable,
      handleCrossSetDropRejected,
    ],
  );
  const set1Handlers = useMemo(() => makeSetHandlers('set1'), [makeSetHandlers]);
  const set2Handlers = useMemo(() => makeSetHandlers('set2'), [makeSetHandlers]);

  // Turning-point layout takes the (setKey, …) shape directly, so it only needs
  // the dispatchers stabilized — it fans them out per set itself.
  const handleTurningPointFiles = useStableCallback(
    (setKey: 'set1' | 'set2', files: File[]) => { void handleAddToSetStable(files, setKey); },
  );
  const handleTurningPointInitialFiles = useMemo(
    () => (isPrecision
      ? (files: File[]) => { void handleAddToSetStable(files, 'set1'); }
      : (files: File[]) => { void handleInitialTurningPointDropStable(files); }),
    [isPrecision, handleAddToSetStable, handleInitialTurningPointDropStable],
  );
  const handleTurningPointAddPlaceholder = useMemo(
    () => (addPlaceholderToSet
      ? (setKey: 'set1' | 'set2', slotIndex: number) => { void addPlaceholderToSet(setKey, slotIndex); }
      : undefined),
    [addPlaceholderToSet],
  );

  const handleShuffle = async () => {
    if (!session) return;

    console.log('🎲 Shuffling photos in both sets...');
    
    // Shuffle both sets in a single state update (no flickering, both sets update!)
    if (supportsShuffle && shufflePhotos) {
      await shufflePhotos('both');
      track('sets_shuffled');
    }

    console.log('✨ Photo shuffle completed!');
  };

  // Auto-prefill logic for track mode set titles. When the user types a
  // title matching `SP - TP<N>` (e.g. `SP - TP3`), set2 is derived as
  // `TP<N> - FP` so the print header stays coherent without a separate
  // edit. The placeholder `SP - TPX` does NOT trigger derivation — see
  // `deriveSet2FromSet1` for the contract.
  const handleSet1TitleUpdate = async (title: string) => {
    console.log('Set1 title updated to:', title);
    const derivedSet2 = deriveSet2FromSet1(title);
    if (derivedSet2 !== null) {
      await updateSetTitles({ set1: title, set2: derivedSet2 });
    } else {
      await updateSetTitles({ set1: title });
    }
  };

  const handleGeneratePDF = async () => {
    if (!session || !sessionId) {
      console.error('No session available for PDF generation');
      return;
    }
    // Already exporting — ignore the click rather than queueing a second run.
    if (pdfProgress !== null) return;

    // Photos past the page's last cell would be missing from the PDF without a
    // word. Refuse instead; the warning above the sheets says what to do.
    if (findOverfilledSets(session, pickEffectiveLayout(layoutMode, session.layoutMode), isPrecision).length > 0) {
      setPdfError(t('pdf.error.overfilled'));
      reportPdfFailure('overfilled');
      return;
    }

    // Seed a zero-total 'render' tick so the indicator appears immediately;
    // `generatePDF` overwrites it with real counts on the first photo.
    setPdfProgress({ phase: 'render', done: 0, total: 0 });
    const report = reportPdfExport({
      mode: session.mode,
      layout: pickEffectiveLayout(layoutMode, session.layoutMode),
      ratioId: currentRatio.id,
      // Precision prints one sheet, whatever the second set still holds.
      sheets: [session.sets.set1.photos.length, isPrecision ? 0 : session.sets.set2.photos.length],
    });
    try {
      // Resolve via the pure helper so the precedence chain (context >
      // session > 'landscape') is unit-tested in isolation. See
      // `pickEffectiveLayout` for the rationale; in short, `session.layoutMode`
      // can lag the context by one OPFS write window after the user toggles
      // (feedback 2026-04-26 #5).
      const effectiveLayout = pickEffectiveLayout(layoutMode, session.layoutMode);
      const { set1WithLabels, set2WithLabels } = buildPdfSets({
        mode: session.mode,
        layoutMode: effectiveLayout,
        isPrecision,
        set1: session.sets.set1,
        set2: session.sets.set2,
        generateLabel,
      });

      await generatePDF(set1WithLabels, set2WithLabels, sessionId, currentRatio.ratio, session.competition_name, effectiveLayout, t, session.mode, currentCompetition?.id, { onProgress: setPdfProgress });
      report.finished();

      // Post-export prompt: offer to clean up unused candidate photos so the
      // user doesn't accumulate them across competitions. ~3 MB per photo
      // matches the heuristic in `competitionService.estimateCompetitionSize`.
      // Snapshot the specific candidate ids so adding more candidates between
      // dialog open and confirm doesn't sweep them away (PR #62 review IMP-4).
      if (candidatePhotos.length > 0) {
        setCleanupCandidatesDialog({
          count: candidatePhotos.length,
          sizeMB: Math.round(candidatePhotos.length * 3),
          ids: candidatePhotos.map((p) => p.id),
        });
      }
    } catch (error) {
      // Surface to the user — previously this was a TODO ("Could add user
      // notification here") and a generatePDF render failure produced a
      // silent partial export. The hi-res render path can throw on memory
      // pressure / blob URL issues / mid-export photo state changes; the
      // user needs to know the export was aborted (or partial), not be left
      // wondering why the dialog never opened.
      console.error('PDF generation failed:', error);
      // The hi-res render path attaches `renderFailures` (one entry per
      // un-renderable photo — usually missing image bytes from a photo that was
      // deleted earlier). Turn that into a plain-language, actionable message
      // instead of dumping the raw technical string into a native alert().
      const failures = (error as { renderFailures?: unknown[] } | null)?.renderFailures;
      const failedCount = Array.isArray(failures) ? failures.length : 0;
      // The lazy facade tags an unreachable export chunk (web build: a tab left
      // open across an rsync --delete deploy). "Please try again" is actively
      // wrong there — the browser's module map caches the failed fetch, so every
      // retry fails identically until the page is reloaded. Say so instead.
      const chunkLoadFailed = Boolean((error as { chunkLoadFailed?: boolean } | null)?.chunkLoadFailed);
      report.failed(chunkLoadFailed ? 'app' : failedCount > 0 ? 'photos' : 'other');
      setPdfError(
        chunkLoadFailed
          ? t('pdf.error.moduleLoad')
          : failedCount > 0
            ? t('pdf.error.renderFailed', { count: failedCount })
            : t('pdf.error.generic'),
      );
    } finally {
      // Clears the busy state on every exit path — success, render-failure
      // abort, or a throw from the save dialog.
      setPdfProgress(null);
    }
  };

  const handleCleanupCandidatesConfirm = async () => {
    const dialog = cleanupCandidatesDialog;
    if (!dialog || !deleteCandidates) return;
    try {
      // Targeted delete using the snapshot ids (PR #62 review IMP-4). The
      // hook rethrows on OPFS partial failure so the dialog stays open and
      // the user knows it didn't complete (PR #62 review CRIT-3 — previously
      // `clearAllCandidates` swallowed failures internally, making the
      // outer try/catch unreachable dead code).
      const result = await deleteCandidates(dialog.ids);
      reportLeftovers('delete', result.deleted);
      setCleanupCandidatesDialog(null);
      // PR #62 review I6: when every snapshot id was promoted to a slot
      // between dialog-open and confirm, the dialog used to close with a
      // silent success — the user believed 5 photos of storage were freed
      // but 0 were. Surface the snapshot-drift via the same Snackbar so
      // expectations match reality.
      if (result.deleted === 0 && result.skipped > 0) {
        setCleanupErrorToast(t('candidates.cleanup.allPromoted', { count: result.skipped }));
      }
    } catch (err) {
      // PR #62 review IMP-5: replaced blocking `alert()` with a Snackbar
      // consistent with the rest of the candidate-flow UX, and routed
      // through `t()` so the message picks up the active locale rather than
      // shipping an English exception message in the Czech UI.
      console.error('handleCleanupCandidatesConfirm failed:', err);
      const message = err instanceof Error ? err.message : t('candidates.cleanup.error');
      setCleanupErrorToast(message);
    }
  };
  const handleCleanupCandidatesDecline = () => {
    if (cleanupCandidatesDialog) reportLeftovers('keep', cleanupCandidatesDialog.count);
    setCleanupCandidatesDialog(null);
  };

  // Helper: safely apply a setting to all photos with sane defaults
  // applySettingToAll now provided by hook for atomic updates across photos

  // No competition is open: still loading, or it could not be opened.
  if (!session || !sessionId) {
    return (
      <StartupScreen
        failure={startupFailure ?? null}
        onRetry={() => {
          track('editor_start_retried');
          void retryStartup();
        }}
        // Nothing to save without a session, and waiting for the storage that
        // may be what hangs would make this button dead.
        onGoToStart={() => { void goToStart(); }}
      />
    );
  }

  // Sets saved by an older version with more photos than their page can show.
  const overfilledSets = findOverfilledSets(session, layoutMode, isPrecision);
  // Named as on screen: turning-point sheets are "pages", track sheets "sets".
  const setLabel = (setKey: 'set1' | 'set2'): string =>
    session.mode === 'turningpoint'
      ? t(setKey === 'set1' ? 'turningpoint.page1' : 'turningpoint.page2')
      : t(`sets.${setKey}`);

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: 4 }}>
      <Container maxWidth={false} sx={{ pt: 4, px: { xs: 2, sm: 3, md: 4, lg: 5 } }}>
        {/* Unified Header and Controls */}
        <Paper elevation={2} sx={{ mb: 3, borderRadius: 2, overflow: 'hidden' }}>
          {/* Blue Header Section */}
          <Box sx={{
            p: 2,
            bgcolor: '#1565C0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}>
            {/* Wraps on phones: in one line the status chip at the end lay
                outside the Paper, whose `overflow: hidden` cut it off. */}
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', rowGap: 1, minWidth: 0 }}>
              {/* Shown whenever a competition is open, not only under Electron.
                  The web build DOES have somewhere to go — the landing app at
                  `/` — and gating on the bridge left a browser user stranded
                  inside the editor with no route back. */}
              {currentCompetition && (
                <IconButton
                  size="small"
                  onClick={() => { void leaveEditor(goToStart); }}
                  disabled={leaving}
                  sx={{ color: 'white', mr: 0.5, '&.Mui-disabled': { color: 'rgba(255,255,255,0.5)' } }}
                  title={t('app.backToMenu')}
                >
                  <Home />
                </IconButton>
              )}
              {currentCompetition && (
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => { void leaveEditor(goToPlacement); }}
                  disabled={leaving}
                  startIcon={<Map sx={{ fontSize: 18 }} />}
                  sx={{ color: 'white', borderColor: 'rgba(255,255,255,0.5)', textTransform: 'none', mr: 1.5, '&:hover': { borderColor: 'white', bgcolor: 'rgba(255,255,255,0.1)' }, '&.Mui-disabled': { color: 'rgba(255,255,255,0.5)', borderColor: 'rgba(255,255,255,0.3)' } }}
                >
                  {t('app.switchToPlacement')}
                </Button>
              )}
              <FlightTakeoff sx={{ fontSize: 32, color: 'white', mr: 1.5 }} />
              <Typography variant="h5" component="h1" sx={{ color: 'white', fontWeight: 600 }}>
                {t('app.title')}
              </Typography>
              {currentCompetition && (
                <Chip label={currentCompetition.name} size="small" sx={{ ml: 2, minWidth: 0, bgcolor: 'rgba(255,255,255,0.2)', color: 'white' }} />
              )}
              {/* Writing a batch of photos takes seconds; closing the window
                  before it ends loses the rest, so the wait is shown. */}
              {(savingPhotos || leaving) && (
                <Chip
                  role="status"
                  size="small"
                  icon={<CircularProgress size={14} color="inherit" />}
                  label={t(savingPhotos ? 'saveProblem.savingPhotos' : 'saveProblem.retrying')}
                  sx={{ ml: 1, bgcolor: 'rgba(255,255,255,0.2)', color: 'white', '& .MuiChip-icon': { color: 'white' } }}
                />
              )}
            </Box>
            <Tooltip title={t('tour.help.button')}>
              <IconButton size="small" onClick={handleStartTour} sx={{ color: 'white' }} aria-label={t('tour.help.button')} data-tour="help">
                <HelpOutlined />
              </IconButton>
            </Tooltip>
          </Box>

          {/* White Content Section */}
          <Box sx={{ bgcolor: 'background.paper' }}>
            {/* Storage warning (gated) */}
            {isStorageLow && (
              <Box sx={{ p: 1 }}>
                <Alert severity="warning" sx={{ mb: 1 }}>
                  {t('storage.warning', {
                    percent: storagePercentFree != null ? storagePercentFree : '—',
                    used: formatBytes(storageUsedBytes),
                    quota: formatBytes(storageQuotaBytes)
                  })}
                  <Button size="small" variant="text" onClick={updateStorageEstimate} sx={{ ml: 2 }}>
                    {t('storage.recheck')}
                  </Button>
                </Alert>
              </Box>
            )}
            {/* Photo Configuration */}
            <Box sx={{ p: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Box sx={{ 
                display: 'flex', 
                gap: { xs: 1, sm: 2, md: 2.5 }, 
                alignItems: { xs: 'stretch', md: 'center' }, 
                justifyContent: 'center',
                flexWrap: { xs: 'wrap', lg: 'wrap', xl: 'nowrap' }
              }}>
                {/* Photo Mode */}
                <Box sx={{ display: 'flex', alignItems: { xs: 'center', xl: 'center' }, gap: 0.5, flexDirection: { xs: 'column', xl: 'row' } }}>
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.primary",
                      fontWeight: 500,
                      fontSize: '0.8rem',
                      display: 'block',
                      textAlign: { xs: 'center', xl: 'inherit' },
                      width: { xs: '100%', xl: 'auto' },
                      whiteSpace: { xl: 'nowrap' }
                    }}>
                    {t('mode.title')}
                  </Typography>
                  <ModeSelector 
                    currentMode={session?.mode || 'track'} 
                    onModeChange={updateSessionMode}
                    compact
                  />
                </Box>

                {/* Layout Mode (Portrait/Landscape) */}
                <Box data-tour="layout" sx={{ display: 'flex', alignItems: { xs: 'center', xl: 'center' }, gap: 0.5, flexDirection: { xs: 'column', xl: 'row' } }}>
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.primary",
                      fontWeight: 500,
                      fontSize: '0.8rem',
                      display: 'block',
                      textAlign: { xs: 'center', xl: 'inherit' },
                      width: { xs: '100%', xl: 'auto' },
                      whiteSpace: { xl: 'nowrap' }
                    }}>
                    {t('layout.title')}
                  </Typography>
                  <LayoutModeSelector
                    compact 
                    set1Count={session?.sets.set1.photos.length || 0}
                    set2Count={session?.sets.set2.photos.length || 0}
                    onModeChangeComplete={(newMode) => {
                      // Sync with session when layout mode changes
                      updateLayoutMode(newMode);
                      track('layout_changed', { layout: newMode });
                    }}
                  />
                </Box>

                {/* Photo Format */}
                <Box sx={{ display: 'flex', alignItems: { xs: 'center', xl: 'center' }, gap: 0.5, flexDirection: { xs: 'column', xl: 'row' } }}>
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.primary",
                      fontWeight: 500,
                      fontSize: '0.8rem',
                      display: 'block',
                      textAlign: { xs: 'center', xl: 'inherit' },
                      width: { xs: '100%', xl: 'auto' },
                      whiteSpace: { xl: 'nowrap' }
                    }}>
                    {t('photoFormat.title')}
                  </Typography>
                  <AspectRatioSelector compact />
                </Box>

                {/* Photo Labels — hidden for precision: rules mandate
                    numbers, so there is no valid alternative to expose. */}
                {!isPrecision && (
                  <Box sx={{ display: 'flex', alignItems: { xs: 'center', xl: 'center' }, gap: 0.5, flexDirection: { xs: 'column', xl: 'row' } }}>
                    <Typography
                      variant="body2"
                      sx={{
                        color: "text.primary",
                        fontWeight: 500,
                        fontSize: '0.8rem',
                        display: 'block',
                        textAlign: { xs: 'center', xl: 'inherit' },
                        width: { xs: '100%', xl: 'auto' },
                        whiteSpace: { xl: 'nowrap' }
                      }}>
                      {t('photoLabels.title')}
                    </Typography>
                    <LabelingSelector compact />
                  </Box>
                )}

                {/* Actions cluster — Import + Shuffle. Import is always
                    visible (mirrors map-corridors' "Select KML" button)
                    so the user has a click-or-drop entry point regardless
                    of grid state (feedback M., 2026-05-15). Shuffle stays
                    track-only since it's mode-specific. */}
                <Box sx={{ display: 'flex', alignItems: { xs: 'center', xl: 'center' }, gap: 1, flexDirection: { xs: 'column', xl: 'row' } }}>
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.primary",
                      fontWeight: 500,
                      fontSize: '0.8rem',
                      display: 'block',
                      textAlign: { xs: 'center', xl: 'inherit' },
                      width: { xs: '100%', xl: 'auto' }
                    }}>
                    {t('actions.title')}
                  </Typography>
                  <ImportPhotosControl
                    onFilesPicked={(files) => {
                      void handleAddCandidates(files, 'import');
                    }}
                    disabled={!session || !addPhotosToCandidates}
                  />
                  {session?.mode === 'track' && (
                    <Button
                      onClick={handleShuffle}
                      disabled={
                        loading ||
                        !session ||
                        !supportsShuffle ||
                        (session.sets.set1.photos.length <= 1 && session.sets.set2.photos.length <= 1)
                      }
                      variant="outlined"
                      size="small"
                      startIcon={<Shuffle />}
                      sx={{
                        fontSize: '0.75rem',
                        px: 1.5,
                        py: 0.5,
                        minWidth: 'auto'
                      }}
                    >
                      {t('actions.shuffle.name')}
                    </Button>
                  )}
                </Box>
              </Box>
            </Box>

            {/* Competition Management — hidden in desktop mode (managed by launcher) */}
            {!isDesktopManaged && (
              <Box sx={{ p: 2 }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.primary",
                    fontWeight: 500,
                    fontSize: '0.875rem',
                    mb: 2
                  }}>
                  {t('competition.title')}
                </Typography>
                <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Box sx={{ flex: '1 1 300px', minWidth: 250 }}>
                    <CompetitionSelector
                      competitions={competitions || []}
                      currentCompetitionId={currentCompetition?.id || null}
                      onCompetitionChange={switchToCompetition}
                      loading={loading}
                    />
                  </Box>
                  <Box sx={{ flex: '0 0 auto', display: 'flex', gap: 1 }}>
                    <CreateCompetitionButton
                      onCreateCompetition={createNewCompetition}
                      storageStats={storageStats}
                      competitionCount={competitions?.length || 0}
                      loading={loading}
                    />
                    {currentCompetition && (
                      <>
                        <Button
                          variant="outlined"
                          color="primary"
                          size="small"
                          onClick={handleRenameClick}
                          disabled={loading}
                          sx={{ minWidth: 'auto' }}
                        >
                          {t('competition.rename.button')}
                        </Button>
                        <Button
                          variant="outlined"
                          color="error"
                          size="small"
                          onClick={() => handleDeleteCompetitionClick({
                            id: currentCompetition.id,
                            name: currentCompetition.name
                          })}
                          disabled={loading}
                          sx={{ minWidth: 'auto' }}
                        >
                          {t('common.delete')}
                        </Button>
                      </>
                    )}
                  </Box>
                </Box>
              </Box>
            )}
          </Box>
        </Paper>

        {/* Global Error Display */}
        {error && (
          <Alert
            severity="error"
            sx={{ mb: 3 }}
            action={
              <IconButton color="inherit" size="small" onClick={clearError}>
                <Close fontSize="small" />
              </IconButton>
            }
          >
            {error}
          </Alert>
        )}

        {saveProblem && <SaveProblemAlert problem={saveProblem} onRetry={() => {
          track('save_retried');
          return retrySave();
        }} />}

        {overfilledSets.map(({ setKey, count, hidden }) => (
          <Alert key={setKey} severity="warning" sx={{ mb: 3 }}>
            {t('sets.overfilled', { setName: setLabel(setKey), count, hidden })}
          </Alert>
        ))}

        {/* Photo-map-culling handoff unavailable — surfaces the previously
            silent dir-resolution failure (cross-app sync would otherwise
            quietly miss every pick made in map-corridors). */}
        {pmcSyncUnavailable && (
          <Alert severity="warning" sx={{ mb: 3 }}>
            {t('candidates.handoff.unavailable')}
          </Alert>
        )}

        {/* Candidate tray — slotless pool above the print layout. We render
            it whenever EITHER candidates exist OR slots have photos. The
            empty-state branch in CandidateTray itself shows a "drop more
            here" dropzone — the only entry point for adding files once all
            slots are full (otherwise the user gets stuck on a maxed-out
            grid with no dropzone, first dev test 2026-05-12). Stays hidden
            only on the truly-fresh empty state (no slots, no candidates)
            so the initial DropZone hero remains unobstructed. */}
        {(candidatePhotos.length > 0 || stats.totalPhotos > 0) && (
          <Box data-tour="tray">
          <CandidateTray
            photos={candidatePhotos}
            onAddFiles={(files) => { void handleAddCandidates(files, 'tray'); }}
            onPhotoClick={handleCandidateClick}
            onSetFlag={(photoId, flag) => { if (setCandidateFlag) void setCandidateFlag(photoId, flag); }}
            onDelete={(photoId) => { if (removeCandidate) void removeCandidate(photoId); }}
            onSendToSet={handleSendCandidateToSet}
            // Track mode only — in turning-point mode set1/set2 ARE the TP photos,
            // so the extra button would be redundant (CandidateTray hides it when
            // onSendToTP is undefined).
            onSendToTP={session?.mode === 'turningpoint' ? undefined : handleSendCandidateToTP}
            onSlotDroppedIn={handleSlotDroppedToTray}
            hideSet2={isPrecision && session?.mode === 'track'}
            // Tri-state for the thumbnail tier: a handle = read/persist thumbs
            // in `photos/thumbs`; null = resolution failed, generate in memory
            // only; undefined = still resolving (also right after a competition
            // switch, thanks to the reset in the effect above) so thumbs wait
            // instead of touching the wrong competition's directory.
            photosDir={pmcSyncUnavailable ? null : (pmcPhotosDir ?? undefined)}
          />
          </Box>
        )}

        {/* Conditional Layout based on mode */}
        {session?.mode === 'turningpoint' ? (
          <TurningPointLayout
            set1={session.sets.set1}
            set2={session.sets.set2}
            loading={loading}
            error={error}
            onFilesDropped={handleTurningPointFiles}
            /* Initial Rally drop can span 10-18 photos — distribute across
               both sets instead of overflowing set1 invisibly. */
            onInitialFilesDropped={handleTurningPointInitialFiles}
            onPhotoClick={handlePhotoClickStable}
            onPhotoUpdate={handlePhotoUpdate}
            onPhotoRemove={handlePhotoRemoveStable}
            onPhotoMove={handlePhotoMoveStable}
            onCandidateDropped={handleCandidateDroppedStable}
            onAddPlaceholder={handleTurningPointAddPlaceholder}
            totalPhotoCount={stats.set1Photos + stats.set2Photos}
            isPrecision={isPrecision}
          />
        ) : (
          /* Track Mode - Responsive Layout */
          (() => {
            // Determine if we should show side-by-side layout
            const shouldShowSideBySide = isLargeScreen && layoutMode === 'portrait';

            // Grid shape per set, so a set holding 10 photos in landscape
            // renders 5×2 exactly as the PDF prints it (see gridShapeFor).
            const set1Grid = gridShapeFor(session?.sets.set1.photos.length ?? 0, layoutMode);
            const set2Grid = gridShapeFor(session?.sets.set2.photos.length ?? 0, layoutMode);

            // Create reusable set components
            const Set1Component = (
              <Box sx={{ width: '100%' }}>
                {stats.set1Photos === 0 ? (
                  /* Empty Set 1 - Show Grid-Sized DropZone */
                  <Paper elevation={3} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'primary.light', height: '100%' }}>
                    <Box sx={{ p: 4, pb: 2 }}>
                      <Typography variant="h4" color="primary" sx={{ fontWeight: 600, mb: 4, textAlign: 'center' }}>
                        {t('sets.set1')}
                      </Typography>
                    </Box>
                    <GridSizedDropZone
                      onFilesDropped={set1Handlers.onFilesDropped}
                      // Cap follows the layout, for precision too. The old
                      // precision-track exception advertised 10 in landscape on
                      // the strength of an auto-flip to portrait that was
                      // removed with feedback 2026-05-12 ("layout choice is now
                      // fully manual") — leaving the dropzone promising a slot
                      // the router would send to the candidate tray instead.
                      maxPhotos={layoutMode === 'portrait' ? 10 : 9}
                      loading={loading}
                      error={error}
                      setKey="set1"
                      onCandidateDropped={set1Handlers.onCandidateDroppedAtZero}
                      onCrossSetDropRejected={handleCrossSetDropRejected}
                    />
                  </Paper>
                ) : (
                  /* Set 1 has photos - Show normal grid */
                  session && (
                    <Paper elevation={3} sx={{ p: 4, borderRadius: 3, border: '1px solid', borderColor: 'primary.light' }}>
                      <Box sx={{ mb: 4 }}>
                        <EditableHeading
                          value={session.sets.set1.title}
                          defaultValue={t('sets.set1')}
                          onChange={handleSet1TitleUpdate}
                          variant="h4"
                          color="primary"
                        />
                      </Box>
                      <PhotoGridApi
                        photoSet={session.sets.set1}
                        setKey="set1"
                        onPhotoUpdate={set1Handlers.onPhotoUpdate}
                        onPhotoRemove={set1Handlers.onPhotoRemove}
                        onPhotoClick={set1Handlers.onPhotoClick}
                        onPhotoMove={set1Handlers.onPhotoMove}
                        onFilesDropped={set1Handlers.onFilesDropped}
                        onCandidateDropped={set1Handlers.onCandidateDropped}
                        onCrossSetDropRejected={handleCrossSetDropRejected}
                        // Render every photo the set actually holds. A set can
                        // legitimately carry 10 in landscape (the layout switch
                        // warns, then permits it), and the PDF prints all 10 as
                        // 5×2 — so a fixed 3×3 here hid the 10th photo on screen
                        // right up until it appeared on the printed sheet.
                        slotsOverride={set1Grid.slots}
                        columnsOverride={set1Grid.columns}
                      />
                    </Paper>
                  )
                )}
              </Box>
            );

            const Set2Component = (
              <Box sx={{ width: '100%' }}>
                {stats.set2Photos === 0 ? (
                  /* Empty Set 2 - Show Grid-Sized DropZone */
                  <Paper elevation={3} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'primary.light', height: '100%' }}>
                    <Box sx={{ p: 4, pb: 2 }}>
                      <Typography variant="h4" color="primary" sx={{ fontWeight: 600, mb: 4, textAlign: 'center' }}>
                        {t('sets.set2')}
                      </Typography>
                    </Box>
                    <GridSizedDropZone
                      onFilesDropped={set2Handlers.onFilesDropped}
                      maxPhotos={layoutMode === 'portrait' ? 10 : 9}
                      loading={loading}
                      error={error}
                      setKey="set2"
                      onCandidateDropped={set2Handlers.onCandidateDroppedAtZero}
                      onCrossSetDropRejected={handleCrossSetDropRejected}
                    />
                  </Paper>
                ) : (
                  /* Set 2 has photos - Show normal grid */
                  session && (
                    <Paper elevation={3} sx={{ p: 4, borderRadius: 3, border: '1px solid', borderColor: 'primary.light' }}>
                      <Box sx={{ mb: 4 }}>
                        <EditableHeading
                          value={session.sets.set2.title}
                          defaultValue={t('sets.set2')}
                          onChange={(title) => updateSetTitle('set2', title)}
                          variant="h4"
                          color="primary"
                        />
                      </Box>
                      <PhotoGridApi
                        photoSet={session.sets.set2}
                        setKey="set2"
                        labelOffset={session.sets.set1.photos.length} // Continue sequence from Set 1
                        onPhotoUpdate={set2Handlers.onPhotoUpdate}
                        onPhotoRemove={set2Handlers.onPhotoRemove}
                        onPhotoClick={set2Handlers.onPhotoClick}
                        onPhotoMove={set2Handlers.onPhotoMove}
                        onFilesDropped={set2Handlers.onFilesDropped}
                        onCandidateDropped={set2Handlers.onCandidateDropped}
                        onCrossSetDropRejected={handleCrossSetDropRejected}
                        slotsOverride={set2Grid.slots}
                        columnsOverride={set2Grid.columns}
                      />
                    </Paper>
                  )
                )}
              </Box>
            );

            // Precision track mode: single-set layout (no Set 2). The
            // "Add 10th photo" affordance was removed with the auto-flip
            // (first dev-test feedback 2026-05-12) — overflow now lands in
            // the candidate tray, and users flip to portrait themselves
            // when they want a 10-slot layout.
            if (isPrecision) {
              return (
                <Box sx={{ mb: 6 }}>
                  {Set1Component}
                </Box>
              );
            }

            // Render based on layout mode
            if (shouldShowSideBySide) {
              // Side-by-side layout for large screens in portrait mode
              return (
                <Box sx={{
                  display: 'flex',
                  gap: 2, // Reduced gap from 3 to 2
                  mb: 6,
                  alignItems: 'flex-start'
                }}>
                  {/* Set 1 - Left Side */}
                  <Box sx={{ flex: 1 }}>
                    {Set1Component}
                  </Box>

                  {/* Set 2 - Right Side */}
                  <Box sx={{ flex: 1 }}>
                    {Set2Component}
                  </Box>
                </Box>
              );
            } else {
              // Stacked layout for small screens or landscape mode
              return (
                <>
                  {/* Set 1 Section */}
                  <Box sx={{ mb: 6 }}>
                    {Set1Component}
                  </Box>

                  {/* Removed horizontal divider for cleaner look */}

                  {/* Set 2 Section */}
                  <Box sx={{ mb: 6 }}>
                    {Set2Component}
                  </Box>
                </>
              );
            }
          })()
        )}

        {/* Action Buttons - Centered and Prominent */}
        <Paper elevation={1} sx={{ p: 4, mb: 4, borderRadius: 3 }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          <Box sx={{ display: 'flex', gap: 3, justifyContent: 'center', flexWrap: 'wrap' }}>
            {/* The "Reset session" control was removed 2026-07-28. It was gated on
                `sessionHookResult.resetSession`, which `useCompetitionSystem` has
                never returned — only the two now-deleted legacy hooks defined it —
                so it rendered permanently disabled and could not be clicked. If the
                feature is wanted, it needs implementing on the competition system
                first (deciding what "reset" means when a competition, not a session,
                is the unit of work); re-adding the button alone brings back dead
                chrome. */}
            <Button
              variant="contained"
              color="success"
              startIcon={<PictureAsPdf />}
              onClick={handleGeneratePDF}
              disabled={stats.totalPhotos === 0 || pdfProgress !== null}
              size="large"
              data-tour="export"
              sx={{
                py: 1.5,
                px: 4,
                fontSize: '1.1rem',
                minWidth: 180,
                fontWeight: 600,
                boxShadow: stats.totalPhotos > 0 ? 4 : 1,
                '&:hover': { boxShadow: 6 }
              }}
            >
              {t('actions.generatePdf')}
            </Button>
          </Box>

          {/* Export progress. Only rendered while an export runs. The bar is
              indeterminate until `generatePDF` reports a real photo total —
              the seeded first tick has total 0, and a determinate bar at 0 %
              reads as "stuck" rather than "starting". */}
          {pdfProgress && (
            <Box sx={{ width: '100%', maxWidth: 360 }} data-testid="pdf-progress">
              <LinearProgress
                variant={pdfProgress.total > 0 ? 'determinate' : 'indeterminate'}
                value={pdfProgress.total > 0 ? (pdfProgress.done / pdfProgress.total) * 100 : 0}
                sx={{ height: 6, borderRadius: 3 }}
              />
              <Typography variant="caption" sx={{ display: 'block', mt: 1, textAlign: 'center', color: 'text.secondary' }}>
                {pdfProgress.phase === 'render'
                  ? t('pdf.progress.rendering', { done: pdfProgress.done, total: pdfProgress.total })
                  : pdfProgress.phase === 'compose'
                    ? t('pdf.progress.composing')
                    : t('pdf.progress.saving')}
              </Typography>
            </Box>
          )}
          </Box>
        </Paper>

        {/* Welcome Instructions - present but hidden by default for cleaner UX */}
        <Box sx={{ display: SHOW_WELCOME_INSTRUCTIONS ? 'block' : 'none' }}>
          <Alert
            severity="info"
            sx={{
              p: 4,
              mb: 4,
              borderRadius: 3,
              border: '1px solid',
              borderColor: 'info.light'
            }}
          >
            <Typography variant="h5" component="h3" sx={{ mb: 3, color: 'info.main', fontWeight: 600 }}>
              {t('session.instructions.title')}
            </Typography>
            <Typography variant="h6" sx={{ mb: 2, color: 'info.dark', fontWeight: 500 }}>
              {t('session.instructions.subtitle')}
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 3, fontSize: '1.1rem', '& li': { mb: 1.5, color: 'info.dark' } }}>
              <li>{t('session.instructions.step1')}</li>
              <li>{t('session.instructions.step2')}</li>
              <li>{t('session.instructions.step3')}</li>
              <li>{t('session.instructions.step4')}</li>
            </Box>
            <Typography variant="body1" sx={{ mt: 2, color: 'info.dark', fontStyle: 'italic' }}>
              {t('session.instructions.tips')}
            </Typography>
          </Alert>
        </Box>
      </Container>

      {/* Footer */}
      <Box component="footer" sx={{ py: 2, mt: 4, bgcolor: 'background.default' }}>
        <Container maxWidth={false} sx={{ px: { xs: 2, sm: 3, md: 4, lg: 5 } }}>
          <Box sx={{ p: 2, borderRadius: 2, bgcolor: '#1565C0' }}>
            <Typography variant="body2" align="center" sx={{ color: 'common.white' }}>
              {t('footer.copy', { year: new Date().getFullYear(), name: 'Lukáš Běhounek' })} {' '}
              <Link href="https://behounek.it" target="_blank" rel="noopener noreferrer" sx={{ color: 'inherit', textDecoration: 'underline' }}>
                {t('footer.cta')}
              </Link>
            </Typography>
          </Box>
        </Container>
      </Box>

      {/* Photo Editor Modal */}
      <Modal
        open={!!selectedPhoto}
        onClose={closeModal}
        closeAfterTransition
        slots={{ backdrop: Backdrop }}
        slotProps={{
          backdrop: {
            timeout: 500,
            sx: { backgroundColor: 'rgba(0, 0, 0, 0.8)' }
          }
        }}
      >
        <Fade in={!!selectedPhoto}>
          <Box sx={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: { xs: '95vw', sm: '90vw', md: '90vw', lg: '85vw' },
            maxWidth: '1400px',
            maxHeight: '98vh', // Even taller modal - utilizing saved header space
            bgcolor: 'background.paper',
            borderRadius: 3,
            boxShadow: 24,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column'
          }}>
            {selectedPhoto && (
              /* No `key` on purpose: keying by photo id would remount
                 PhotoEditorApi on every prev/next, reloading the image and
                 restarting its idle high-quality render. The live-preview
                 overlay inside is id-keyed instead, so a stale one is ignored
                 without a remount. */
              <PhotoEditorModalBody
                selected={selectedPhoto}
                sessionMode={session?.mode}
                onUpdate={handlePhotoUpdate}
                onClose={closeModal}
                modalIndex={modalIndex}
                modalCount={modalPhotoList.length}
                canPrev={canPrev}
                canNext={canNext}
                onNavigate={navigateModalPhoto}
                onStartTour={startEditorTour}
                applySettingToAll={supportsApplyToAll ? applySettingToAll : undefined}
                applyLabelPositionToAll={supportsApplyLabelPositionToAll ? applyLabelPositionToAll : undefined}
              />
            )}
          </Box>
        </Fade>
      </Modal>

      {/* Competition Cleanup Modal */}
      <CleanupModal
        open={cleanupCandidates?.length > 0}
        candidates={cleanupCandidates || []}
        onConfirm={performCleanup}
        onCancel={dismissCleanup}
        loading={loading}
      />

      {/* Delete Competition Confirmation Dialog */}
      <Dialog
        open={deleteConfirmOpen}
        onClose={handleDeleteCancel}
        aria-labelledby="delete-competition-title"
        aria-describedby="delete-competition-description"
      >
        <DialogTitle id="delete-competition-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Warning color="error" />
          {t('competition.delete.title')}
        </DialogTitle>
        <DialogContent>
          <DialogContentText id="delete-competition-description">
            {competitionToDelete && t('competition.delete.message', { name: competitionToDelete.name })}
          </DialogContentText>
          <DialogContentText sx={{ mt: 2, fontWeight: 600, color: 'error.main' }}>
            {t('competition.delete.warning')}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleDeleteCancel} variant="outlined">
            {t('common.cancel')}
          </Button>
          <Button 
            onClick={handleDeleteConfirm} 
            color="error" 
            variant="contained"
            disabled={loading}
          >
            {loading ? t('common.loading') : t('competition.delete.confirm')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Rename Competition Dialog */}
      <Dialog
        open={renameDialogOpen}
        onClose={handleRenameCancel}
        aria-labelledby="rename-competition-title"
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle id="rename-competition-title">
          {t('competition.rename.title')}
        </DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label={t('competition.rename.label')}
            type="text"
            fullWidth
            variant="outlined"
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            placeholder={t('competition.rename.placeholder')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && renameText.trim()) {
                handleRenameConfirm();
              }
            }}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={handleRenameCancel}>
            {t('competition.rename.cancel')}
          </Button>
          <Button
            onClick={handleRenameConfirm}
            variant="contained"
            disabled={!renameText.trim() || loading}
          >
            {loading ? t('common.loading') : t('competition.rename.confirm')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Smart-drop notification — surfaces silent batches routed to the
          candidate tray so the user doesn't think their photos vanished. */}
      <Snackbar
        open={Boolean(dropToast)}
        autoHideDuration={6000}
        onClose={() => setDropToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        message={dropToast ? t('candidates.smartDropToast', { count: dropToast.count }) : ''}
      />

      {/* Re-import dedup notification — "Add photos" skipped files already in the
          session, so the user doesn't think their pick silently vanished. */}
      <Snackbar
        open={Boolean(dupToast)}
        autoHideDuration={6000}
        onClose={() => setDupToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        message={dupToast ? t('candidates.duplicatesSkipped', { count: dupToast.count }) : ''}
      />

      {/* PDF export failure — friendly, actionable surface that replaces the raw
          native alert. Stays up longer and is dismissible because the message
          tells the user how to recover (re-import / remove the affected cells). */}
      <Snackbar
        open={Boolean(pdfError)}
        autoHideDuration={14000}
        onClose={() => setPdfError(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="error" variant="filled" onClose={() => setPdfError(null)} sx={{ maxWidth: 560 }}>
          {pdfError}
        </Alert>
      </Snackbar>

      {/* Hint when the user tries an unsupported cross-set slot drag (PR #62
          review I4). The two-step via the tray works; this just tells them. */}
      <Snackbar
        open={crossSetHintOpen}
        autoHideDuration={5000}
        onClose={() => setCrossSetHintOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        message={t('candidates.crossSetHint')}
      />

      {/* Cleanup-dialog failure surface (PR #62 review IMP-5). Replaces a
          blocking `alert()`; consistent with `dropToast`/`crossSetHint`
          snackbars elsewhere in this view. */}
      <Snackbar
        open={Boolean(cleanupErrorToast)}
        autoHideDuration={8000}
        onClose={() => setCleanupErrorToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        message={cleanupErrorToast ?? ''}
      />

      {/* Clipboard-paste failure surface — partial reads (some files rejected
          server-side for ext/size/symlinks), empty clipboards, IPC failures.
          Same Snackbar vocabulary as the other toasts so the user gets a
          consistent dismissible affordance. */}
      <Snackbar
        open={Boolean(pasteError)}
        autoHideDuration={8000}
        onClose={clearPasteError}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        message={pasteError ?? ''}
      />

      {heldExit && (
        <LeaveUnsavedDialog
          problem={heldExit.problem}
          onStay={() => {
            reportLeaveChoice('stay');
            setHeldExit(null);
          }}
          onLeave={() => {
            reportLeaveChoice('leave');
            setHeldExit(null);
            void heldExit.exit();
          }}
        />
      )}

      {/* Post-export candidate cleanup dialog */}
      <Dialog
        open={Boolean(cleanupCandidatesDialog)}
        onClose={handleCleanupCandidatesDecline}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>{t('candidates.cleanup.title')}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {cleanupCandidatesDialog && t('candidates.cleanup.message', {
              count: cleanupCandidatesDialog.count,
              size: cleanupCandidatesDialog.sizeMB,
            })}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCleanupCandidatesDecline}>
            {t('candidates.cleanup.keep')}
          </Button>
          <Button
            onClick={handleCleanupCandidatesConfirm}
            color="error"
            variant="contained"
            disabled={loading}
          >
            {cleanupCandidatesDialog
              ? t('candidates.cleanup.delete', { count: cleanupCandidatesDialog.count })
              : t('candidates.cleanup.delete', { count: 0 })}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default AppApi;
