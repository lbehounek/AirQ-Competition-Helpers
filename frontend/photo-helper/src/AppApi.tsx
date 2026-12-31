import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Container,
  Typography,
  Box,
  Paper,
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
  Snackbar,
  LinearProgress
} from '@mui/material';
import {
  FlightTakeoff,
  Close,
  DeleteOutlined,
  PhotoLibrary,
  PictureAsPdf,
  Refresh,
  Shuffle,
} from '@mui/icons-material';
import { useCompetitionSystem, type SaveProblem } from './hooks/useCompetitionSystem';
import { useClipboardPaste } from './hooks/useClipboardPaste';
import { useMapPicksSync } from './hooks/useMapPicksSync';
import { useStableCallback } from './hooks/useStableCallback';
import { useDropAnywhere } from './hooks/useDropAnywhere';
import { useImportMessage } from './hooks/useImportMessage';
import type { OnPhotoFiles } from './hooks/usePhotoDropZone';
import type { RefusedFile } from './photoImport/checkPhotoFiles';
import { SaveProjectDialog } from '@airq/shared-project-file/screens';
import { ShellBar, TourOffer, type ShellLocale, type ShellSaveStatus, type ShellStep } from '@airq/shared-shell';
import { countBucket, saveFailureReporter, track, type TourStart, type UsageEvents } from '@airq/shared-usage';
import { reportLeaveChoice, reportLeftovers, reportPdfExport, reportPdfFailure, reportStartFailure } from './usageReports';
import { startPhotoHelperTour, startEditorModalTour, scheduleAutoStartTour, markTourSeen } from './onboarding/photoHelperTour';
import { competitionTab, getStorage, type DirectoryHandle } from '@airq/shared-storage';
import { getLabelingMode } from '@airq/shared-discipline';
import { GridSizedDropZone } from './components/GridSizedDropZone';
import { PhotoGridApi } from './components/PhotoGridApi';
import { EditableHeading } from './components/EditableHeading';
import { PhotoEditorModalBody } from './components/PhotoEditorModalBody';
import { AspectRatioSelector } from './components/AspectRatioSelector';
import { LabelingSelector } from './components/LabelingSelector';
import { ModeSelector } from './components/ModeSelector';
import { TurningPointLayout } from './components/TurningPointLayout';
import { LayoutModeSelector } from './components/LayoutModeSelector';
import { CandidateTray } from './components/CandidateTray';
import { ImportPhotosControl } from './components/ImportPhotosControl';
import { PhotoImportMessage } from './components/PhotoImportMessage';
import { SaveProblemAlert } from './components/SaveProblemAlert';
import { LeaveUnsavedDialog } from './components/LeaveUnsavedDialog';
import { LabelCheckDialog } from './components/LabelCheckDialog';
import { WaitingTurningDialog } from './components/WaitingTurningDialog';
import { WaitingTrackAlert, WaitingTrackDialog } from './components/WaitingTrackPhotos';
import { StartupScreen } from './components/StartupScreen';
import { ToolGroup } from './components/ToolGroup';
import { useAspectRatio } from './contexts/AspectRatioContext';
import { useLabeling } from './contexts/LabelingContext';
import { useI18n } from './contexts/I18nContext';
import { useLayoutMode } from './contexts/LayoutModeContext';
import { generatePDF, type PdfProgress } from './utils/pdfGenerator';
import { resolveDiscipline } from './utils/parseDiscipline';
import type { Discipline } from './utils/parseDiscipline';
import { buildPdfSets } from './utils/buildPdfSets';
import { computeSheetLabels, isMapPhoto, type SheetLabels } from './utils/sheetLabels';
import { findLabelProblems, sameLabelProblems, type LabelCheckInput, type LabelProblems } from './utils/findLabelProblems';
import { gridShapeFor } from './utils/gridShapeFor';
import { pickEffectiveLayout } from './utils/pickEffectiveLayout';
import { deriveSet2FromSet1 } from './utils/autoPrefillSetTitle';
import { findOverfilledSets } from './utils/findOverfilledSets';
import { findWaitingTurningPhotos, type WaitingTurningPhotos } from './utils/findWaitingTurningPhotos';
import { allWaitingTrack, findWaitingTrackPhotos } from './utils/findWaitingTrackPhotos';
import { blockedMapMoves, removedMapPhotos } from './utils/mapSyncRules';
import { findPhoto } from './utils/candidateTransitions';
import { removedAs, unusedAfterPdf } from './utils/mapWaiting';
import { printedSheets, samePrinted } from './utils/mapChanges';
import { useMapChanges } from './hooks/useMapChanges';
import { MapChangesNotice } from './components/MapChangesNotice';
import { BlockedMapMovesAlert } from './components/BlockedMapMovesAlert';
import { RemovedMapPhotosLine } from './components/RemovedMapPhotosLine';
import { getGridCapacity } from './utils/getGridCapacity';
import { goToPlacement } from './utils/goToPlacement';
import { goToStart } from '@airq/shared-platform';
import { mergeSelectedPhotoPatch } from './utils/mergeSelectedPhotoPatch';
import type { ApiPhoto, ApiPhotoSession } from './types/api';

/** What the user agreed to with "Export anyway". Anything beyond it is asked again. */
interface ExportConsent {
  labels?: LabelProblems;
  /** Ids of the photos in the question about turning points, see `questionedTurningIds`. */
  waitingTurning?: readonly string[];
  /** The same for the question about track photos. */
  waitingTrack?: readonly string[];
}

/** Ids of all photos the question about turning points lists. */
const questionedTurning = ({ ids, onTrackSheets, removed, unreadable, unmarked }: WaitingTurningPhotos): string[] =>
  [...ids, ...onTrackSheets, ...removed, ...unreadable.map(p => p.id), ...unmarked];

function AppApi() {
  // Desktop launcher passes `?discipline=precision|rally` when opening this app
  // (desktop/main.js:205). Default to rally for web / legacy sessions.
  // Resolved once at mount, and stable for the page's lifetime: what the boot gate
  // (Boot.tsx) settled from the list of competitions, the URL param and the
  // map's session, else rally.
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
    getSessionStats,
    clearError,
    // Competition-specific features (only available in OPFS mode)
    currentCompetition,
    getLiveCompetition,
    storageStats,
    updateStorageStats,
    // Candidate pool operations (see docs/CANDIDATE_PHOTOS.md)
    addPhotosToCandidates,
    savingPhotos,
    addExistingCandidate,
    importPickToSets,
    applyMapPicks,
    settleMapPlacement,
    removeCandidate,
    dropUnsentCandidate,
    returnRemovedMapPhotos,
    promoteCandidateToSlot,
    sendCandidateToSet,
    addPlaceholderToSet,
    demoteSlotToCandidate,
    setCandidateFlag,
    applyMapLabels,
    deleteCandidates,
    // Drains the persistence queue. Fired at every point where the page (or
    // the desktop shell) is about to stop running this renderer.
    flushPersistence,
    startupFailure,
    retryStartup,
    saveProblem,
    returnedFromSet2,
    dismissReturnedFromSet2,
    retrySave,
    saveStatus,
  } = sessionHookResult;

  // i18n — declared near the top: a callback below that lists `t` in its deps
  // array would hit the temporal dead zone and crash on render if `t` came later.
  const { t, locale, setLocale } = useI18n();
  const handleLocaleChange = useCallback((next: ShellLocale) => {
    setLocale(next);
    track('language_changed', { language: next });
  }, [setLocale]);

  // Onboarding tour — replay from the "?" button; OFFERED once on the first run.
  // It used to start by itself and dimmed the page before the user had seen it
  // (2026-12-28).
  // `t`'s identity changes when I18nContext re-renders, so read it via a ref and
  // run the first-run effect ONCE on mount (see Map Corridors review note).
  const [tourOffer, setTourOffer] = useState(false);
  const tRef = useRef(t);
  tRef.current = t;
  const localeRef = useRef(locale);
  localeRef.current = locale;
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
    locale: localeRef.current,
    openEditor: () => openEditorForTourRef.current(),
    closeEditor: () => closeEditorForTourRef.current(),
  });
  /** `auto` = from the first-run offer, `manual` = from the "?" button. */
  const startTour = (start: TourStart) => {
    markTourSeen();
    setTourOffer(false);
    startPhotoHelperTour(tRef.current, { ...tourOpts(), start });
  };
  useEffect(() => scheduleAutoStartTour(() => setTourOffer(true)), []);
  // The editor modal also hosts its own "?" that highlights the controls in place.
  const startEditorTour = useCallback(() => startEditorModalTour(tRef.current, localeRef.current), []);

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

  // Labels of a session, on screen, in the edit dialog and in the PDF. Declared here,
  // because the sync below compares them before and after each of its writes.
  const { currentLabeling } = useLabeling();
  const labelsInputOf = useCallback((of: ApiPhotoSession): LabelCheckInput => ({
    mode: of.mode === 'turningpoint' ? 'turningpoint' : 'track',
    isPrecision,
    set1: of.sets.set1,
    set2: of.sets.set2,
    chosen: currentLabeling.id,
    onMap: getLabelingMode(discipline),
    mapLabels: of.mapLabels,
    markerLabels: of.mapMarkerLabels,
    notMeasured: of.mapNotMeasured,
    mapPicks: of.mapPicks,
  }), [isPrecision, currentLabeling.id, discipline]);
  /** What would be printed in one mode, also in the one that is not on screen. */
  const printedSheetsOf = useCallback((of: ApiPhotoSession, mode: ApiPhotoSession['mode']) => {
    const stored = mode === 'track' ? of.setsTrack : of.setsTurning;
    const none = { title: '', photos: [] };
    const sets = mode === of.mode ? of.sets : stored ?? { set1: none, set2: none };
    return printedSheets(labelsInputOf({ ...of, mode, sets }));
  }, [labelsInputOf]);
  // Changes made by the sync wait for a confirmation before the PDF (2026-12-29).
  const mapChanges = useMapChanges(getLiveCompetition, printedSheetsOf, currentCompetition?.id ?? null, session);
  const { watch: watchMapWrite, syncDone } = mapChanges;

  const removedPhotos = useMemo(() => (session ? removedMapPhotos(session) : []), [session]);
  const pmcSessionApi = useMemo(() => ({
    candidates: candidatePhotos,
    placedIds: placedPmIds,
    removedAs: new Map(removedPhotos.map(p => [p.id, removedAs(p)])),
    // Only the sheets on screen follow a changed split; the others when they are shown.
    mode: session?.mode ?? 'track',
    addCandidate: addExistingCandidate,
    // Watched = the writes that can change what is printed.
    importPick: watchMapWrite(importPickToSets),
    applyPicks: watchMapWrite(applyMapPicks),
    removeCandidate: dropUnsentCandidate,
    setCandidateFlag,
    applyMapLabels: watchMapWrite(applyMapLabels),
  }), [candidatePhotos, placedPmIds, removedPhotos, session?.mode, addExistingCandidate, watchMapWrite, importPickToSets, applyMapPicks, dropUnsentCandidate, setCandidateFlag, applyMapLabels]);

  const syncWithMap = useMapPicksSync(pmcCompetitionDir, pmcPhotosDir, pmcSessionApi, pmcSyncUnavailable, syncDone);

  // Last-chance drains. `pagehide` covers tab close / navigation;
  // visibility-hidden fires earlier and far more reliably on mobile, where
  // `pagehide` can be skipped entirely. Both are best-effort by nature — OPFS
  // writes started here may not complete — but the editor's 150 ms debounce
  // bounds what a missed one can cost to the very last interaction.
  useEffect(() => {
    const flushAll = () => {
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

  /** Store everything this page still has in memory. False when something could not be. */
  const storeEverything = useCallback(
    async () => (await flushPersistence()) === null,
    [flushPersistence],
  );

  // Another tab takes this competition over: see competitionTab.ts (2026-12-29).
  useEffect(() => competitionTab.onHandOver(storeEverything), [storeEverything]);
  /** The dialog for saving the competition to a file is open. */
  const [savingToFile, setSavingToFile] = useState(false);
  /**
   * What has to happen before the competition is read for that file. The map first, as
   * before the PDF: a sync still running would be stored half done, a photo with its new
   * letter but not yet on its sheet (2026-12-30). A map that cannot be read does not stop
   * the file, which has the map's own data in it anyway.
   *
   * Not for the hand-over above: there the other tab waits, and reads the map itself.
   */
  const storeForFile = useCallback(async () => {
    await syncWithMap();
    return storeEverything();
  }, [syncWithMap, storeEverything]);

  // Where the user is leaving for, from the click until the page goes away or
  // they have to decide; saving a batch of photos can take seconds.
  const [leavingTo, setLeavingTo] = useState<ShellStep | null>(null);
  // The exit the user asked for, held back because this work is not saved.
  const [heldExit, setHeldExit] = useState<{ problem: SaveProblem; exit: () => Promise<unknown> } | null>(null);

  const saveFailing = Boolean(saveProblem);
  const [reportSaveState] = useState(saveFailureReporter);
  const savedWorkId = currentCompetition?.id;
  useEffect(() => reportSaveState(saveFailing, savedWorkId), [reportSaveState, saveFailing, savedWorkId]);
  useEffect(() => {
    if (startupFailure) reportStartFailure(startupFailure);
  }, [startupFailure]);

  /**
   * Leave for `step` through `exit` once everything is saved, or ask first when
   * something cannot be. EVERY control that leaves the editor must go through
   * here: the unsaved photos exist only in this page's memory (LPH-02, 2026-12-23).
   */
  const leaveEditor = async (step: ShellStep, exit: () => Promise<unknown>) => {
    setLeavingTo(step);
    try {
      const problem = await flushPersistence();
      if (problem) setHeldExit({ problem, exit });
      else await exit();
    } finally {
      // Also after a successful exit: the browser may bring this very page back
      // from its cache when the user presses Back.
      setLeavingTo(null);
    }
  };
  const handleNavigate = (step: ShellStep) => {
    if (step === 'home') void leaveEditor(step, goToStart);
    if (step === 'map') void leaveEditor(step, () => goToPlacement(currentCompetition?.id));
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
  // The one source of the labels on screen, in the edit dialog and in the PDF.
  const labelsInput = useMemo(() => session && labelsInputOf(session), [session, labelsInputOf]);
  const sheetLabels = useMemo(() => labelsInput && computeSheetLabels(labelsInput), [labelsInput]);
  const { setLayoutMode, layoutMode } = useLayoutMode();
  // Same rule as the warning above the sheets, which is computed further down,
  // after the early return for "no competition".
  const overfilledCount = session ? findOverfilledSets(session, layoutMode, isPrecision).length : 0;
  useEffect(() => {
    if (overfilledCount > 0) track('set_overfilled', { sets: countBucket(overfilledCount) });
  }, [overfilledCount]);

  // Turning-point photos from the map that are on no sheet (LPH-25, 2026-12-29).
  // Dismissing remembers WHICH photos the user was told about, so that another one
  // left over later is announced again. Ids no longer waiting are forgotten: a
  // photo that comes back to the tray is news too.
  const waitingTurning = useMemo(
    () => (session ? findWaitingTurningPhotos(session, isPrecision) : null),
    [session, isPrecision],
  );
  const waitingTurningIds = waitingTurning?.ids ?? [];
  // What the question before the PDF is about: those, those on a track sheet or taken off
  // one, those whose picture could not be read, and those on the turning-point sheet that
  // are not turning points on the map any more.
  // The message above the sheets is only about the first kind, which did not fit.
  const questionedTurningIds = waitingTurning ? questionedTurning(waitingTurning) : [];
  // The label tells which cell it is: a file name is not visible on the sheet.
  const unmarkedTurning = !session ? [] : (['set1', 'set2'] as const).flatMap(setKey =>
    session.sets[setKey].photos.flatMap((p, i) => (session.mode === 'turningpoint' && waitingTurning?.unmarked.includes(p.id)
      ? `${sheetLabels?.[setKey][i] ?? ''}: ${p.filename}`
      : [])));
  const [dismissedWaiting, setDismissedWaiting] = useState<readonly string[]>([]);
  if (dismissedWaiting.some(id => !waitingTurningIds.includes(id))) {
    setDismissedWaiting(dismissedWaiting.filter(id => waitingTurningIds.includes(id)));
  }
  const showWaitingTurning = Boolean(waitingTurning?.pageFull)
    && waitingTurningIds.some(id => !dismissedWaiting.includes(id));

  // The same for track photos (2026-12-29). Announced also when a place is free: nothing
  // else says that they are missing. Closing it remembers which photos it was about.
  const waitingTrack = useMemo(
    () => (session?.mode === 'track' ? findWaitingTrackPhotos(session, isPrecision) : null),
    [session, isPrecision],
  );
  const [dismissedTrack, setDismissedTrack] = useState<readonly string[]>([]);
  const newWaitingTrack = waitingTrack?.inTray.some(p => !dismissedTrack.includes(p.id)) ?? false;

  const theme = useTheme();
  const isLargeScreen = useMediaQuery(theme.breakpoints.up('lg')); // lg = 1200px by default
  
  // Post-export cleanup dialog (offers to delete unused candidates after a
  // successful PDF generation). Snapshots BOTH the count AND the specific
  // candidate ids at export time so adding more candidates between dialog
  // open and confirm doesn't sweep them away (PR #62 review IMP-4).
  // `printed` is the kind of sheet that PDF was of, see `unusedAfterPdf`.
  const [cleanupCandidatesDialog, setCleanupCandidatesDialog] = useState<{
    count: number; sizeMB: number; ids: string[]; printed: ApiPhotoSession['mode'];
  } | null>(null);

  // The question asked before the export. ONE state for both dialogs, so that they
  // can never stand on top of each other. What they list is derived, not stored: a
  // sync from the map may solve it while the dialog is open, and then it closes by
  // itself instead of listing what is no longer true.
  const labelProblems = useMemo(() => labelsInput && findLabelProblems(labelsInput), [labelsInput]);
  const [exportQuestion, setExportQuestion] = useState<'labels' | 'waitingTurning' | 'waitingTrack' | null>(null);
  if (exportQuestion === 'labels' && !labelProblems) setExportQuestion(null);
  if (exportQuestion === 'waitingTurning' && questionedTurningIds.length === 0) setExportQuestion(null);
  if (exportQuestion === 'waitingTrack' && (!waitingTrack || allWaitingTrack(waitingTrack).length === 0)) setExportQuestion(null);
  // A track PDF can bring two questions. The answer to the first one must hold while the
  // second is asked, or they would take turns for ever.
  const givenConsent = useRef<ExportConsent>({});

  // Every import of files runs through this, and it holds the one message about
  // what became of them.
  const { report: importReport, close: closeImportMessage, runImport } = useImportMessage();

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
  // The step before it: waiting for the letters of the map.
  const [readingMap, setReadingMap] = useState(false);
  // The message about changes from the map, which may be far above the PDF button. Each
  // refused export goes up by one, so that the page scrolls to it every time; done in
  // an effect, because the message may appear only with the same render.
  const mapChangesRef = useRef<HTMLDivElement>(null);
  const [heldExports, setHeldExports] = useState(0);
  useEffect(() => {
    if (heldExports === 0) return;
    // jsdom has no scrolling.
    mapChangesRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    mapChangesRef.current?.focus({ preventScroll: true });
  }, [heldExports]);
  const exportBusy = readingMap || pdfProgress !== null;
  // A PDF of this kind was made although the map could not be read again.
  const [mapNotRead, setMapNotRead] = useState<'track' | 'turningpoint' | null>(null);

  // Hint snackbar for cross-set slot→slot drags (out of scope in v1 per
  // docs/CANDIDATE_PHOTOS.md). Previously a silent no-op (PR #62 review I4).
  const [crossSetHintOpen, setCrossSetHintOpen] = useState(false);

  // Error snackbar for cleanup-dialog failures (PR #62 review IMP-5). The
  // hook's `deleteCandidates` rethrows on OPFS partial failure (CRIT-3); the
  // snackbar replaces the previous blocking `alert()` and is i18n-friendly.
  const [cleanupErrorToast, setCleanupErrorToast] = useState<string | null>(null);

  // The three ways files get in. `refused` are files the Windows app turned down
  // already; the hook checks the rest, places them, and says what it did.
  const handleAddToSet = (setKey: 'set1' | 'set2', files: File[], refused?: RefusedFile[]) =>
    runImport({ add: () => addPhotosToSet(files, setKey), refused, source: 'drop', aimedAt: 'sheet' });

  const handleAddCandidates = (
    files: File[], refused: RefusedFile[] | undefined, source: UsageEvents['photos_added']['source'],
    aimedAt: 'tray' | null = 'tray',
  ) => runImport({ add: () => addPhotosToCandidates(files), refused, source, aimedAt });

  // First drop on an empty turning-point sheet: fills page 1, then page 2 (rally).
  const handleInitialTurningPointDrop = (files: File[], refused?: RefusedFile[]) =>
    runImport({ add: () => addPhotosToTurningPoint(files), refused, source: 'drop', aimedAt: 'sheet' });

  // Beside every target: nobody said which sheet, so the photos wait in Candidates.
  useDropAnywhere((files) => { void handleAddCandidates(files, undefined, 'drop', null); });

  // Ctrl+V from Total Commander / Explorer / Finder, or from a screenshot
  // tool, lands here. Pasted photos go into the candidate tray (slotless
  // pool) because the user hasn't specified a slot — they can then drag to
  // the right grid position. Same destination the GridSizedDropZone uses
  // when initial drops overflow capacity. Disabled until a competition is
  // loaded so a pre-mount paste can't race the session bootstrap.
  const { pasteError, clearPasteError } = useClipboardPaste({
    addFiles: (files, refused) => handleAddCandidates(files, refused, 'paste'),
    disabled: !session,
  });

  // selectedPhoto.setKey === 'candidates' for tray-source photos. The modal
  // reuses the same editor and persistence dispatches to the right hook method.
  // Its label is not kept here but looked up at render (`selectedLabel`), so a
  // sync from the map while the dialog is open shows there too.
  const [openedPhoto, setSelectedPhoto] = useState<{
    photo: ApiPhoto;
    setKey: 'set1' | 'set2' | 'candidates';
  } | null>(null);
  // Where it is NOW. The sync may move it while it is open, and the label, the arrows and
  // the count belong to the new place (2026-12-30). When the map took it away altogether,
  // the dialog closes: edits of a photo that is not here would be stored nowhere.
  const openedPlace = openedPhoto && session ? findPhoto(session, openedPhoto.photo.id) : null;
  const selectedPhoto = openedPhoto && openedPlace ? { photo: openedPhoto.photo, setKey: openedPlace } : null;
  if (openedPhoto && session && !openedPlace) setSelectedPhoto(null);
  const isEditing = selectedPhoto !== null;

  const stats = getSessionStats();
  const SHOW_WELCOME_INSTRUCTIONS = false;

  // Humanize bytes
  const formatBytes = (b?: number | null) => {
    if (b == null) return '—';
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

  const handlePhotoClick = (photo: ApiPhoto, setKey: 'set1' | 'set2') => {
    setSelectedPhoto({ photo, setKey });
  };

  // Click handler for tray thumbs — opens the same editor modal.
  const handleCandidateClick = (photo: ApiPhoto) => {
    setSelectedPhoto({ photo, setKey: 'candidates' });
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
  // ends (no wrap).
  const navigateModalPhoto = useCallback((dir: -1 | 1) => {
    setSelectedPhoto(prev => {
      const setKey = prev && session && findPhoto(session, prev.photo.id);
      if (!prev || !setKey) return prev;
      const list = setKey === 'candidates'
        ? (session?.candidates?.photos || [])
        : (session?.sets[setKey]?.photos || []);
      const idx = list.findIndex((p: ApiPhoto) => p.id === prev.photo.id);
      if (idx === -1) return prev;
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= list.length) return prev;
      return { photo: list[nextIdx], setKey };
    });
  }, [session]);

  const modalIndex = selectedPhoto ? modalPhotoList.findIndex((p: ApiPhoto) => p.id === selectedPhoto.photo.id) : -1;
  // A tray photo is not printed, so it has no label.
  const selectedLabel = selectedPhoto && selectedPhoto.setKey !== 'candidates'
    ? sheetLabels?.[selectedPhoto.setKey][modalIndex] ?? ''
    : '';
  const canPrev = modalIndex > 0;
  const canNext = modalIndex >= 0 && modalIndex < modalPhotoList.length - 1;

  // Arrow-key navigation while the modal is open.
  useEffect(() => {
    if (!isEditing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); navigateModalPhoto(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); navigateModalPhoto(1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isEditing, navigateModalPhoto]);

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

  /** The sheet a photo did not get on by the button under it, for the message. */
  const [fullSheet, setFullSheet] = useState<'set1' | 'set2' | null>(null);
  // "Send to Set X" from the tray toolbar: the first free cell, or a message when there
  // is none. Which photo to replace is for the user to say, by dropping on it.
  const handleSendCandidateToSet = async (photoId: string, setKey: 'set1' | 'set2') => {
    if (!sendCandidateToSet) return;
    setFullSheet(await sendCandidateToSet(photoId, setKey) === 'full' ? setKey : null);
  };

  // "Send to TP photos": route a tray candidate into the turning-point set.
  // There is no always-on TP container — turning-point photos ARE set1/set2
  // while the editor is in turning-point mode. So: if already in TP mode, place
  // directly; otherwise switch mode first and let the effect below finish the
  // placement once `session.mode` has actually flipped (updateSessionMode is async).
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
  // Keying on session.mode + pendingTPSend is the intended trigger.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.mode, pendingTPSend]);

  /**
   * Store an edit of a photo. The sheet the editor names is where the photo was when it
   * was opened; a sync may have moved it since, so it is not used (2026-12-30).
   */
  const handlePhotoUpdate = useCallback((
    _openedFrom: 'set1' | 'set2' | 'candidates',
    photoId: string,
    canvasState: Partial<ApiPhoto['canvasState']>,
  ) => {
    // `void` = not waited for: the hook reports a failed save itself, and the update of
    // the open photo below has to happen at once.
    void updatePhotoState(photoId, canvasState);

    // Optimistically update the selected photo. FUNCTIONAL and id-guarded (the
    // guard lives in the updater, see mergeSelectedPhotoPatch): commits are
    // debounced, so one can land after the editor was closed or paged to the
    // next photo, and a closure-captured `selectedPhoto` would then re-open the
    // modal or revert the new selection.
    setSelectedPhoto(prev => mergeSelectedPhotoPatch(prev, photoId, canvasState));
  }, [updatePhotoState]);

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
      onFilesDropped: (...files: Parameters<OnPhotoFiles>) => { void handleAddToSetStable(setKey, ...files); },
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
    (setKey: 'set1' | 'set2', ...files: Parameters<OnPhotoFiles>) => { void handleAddToSetStable(setKey, ...files); },
  );
  const handleTurningPointInitialFiles = useMemo(
    () => (isPrecision
      ? (...files: Parameters<OnPhotoFiles>) => { void handleAddToSetStable('set1', ...files); }
      : (...files: Parameters<OnPhotoFiles>) => { void handleInitialTurningPointDropStable(...files); }),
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

  /**
   * Export button: read the map once more, then refuse, ask, or export right away.
   * `accepted` = what the user has just agreed to print. The order of the steps is
   * described in docs/CANDIDATE_PHOTOS.md, "PDF export".
   *
   * WHY the map first: with the map and the editor in two windows side by side, a
   * letter changed on the map was printed with its old value and the check saw
   * nothing wrong (review of 2026-12-29).
   */
  const handleGeneratePDF = async (accepted: ExportConsent = {}) => {
    if (!session || !sessionId) {
      console.error('No session available for PDF generation');
      return;
    }
    // Already exporting — ignore the click rather than queueing a second run. While
    // photos are being added, the line under the button says why nothing happens.
    if (exportBusy || savingPhotos) return;

    givenConsent.current = accepted;
    setReadingMap(true);
    // Changes that come from here on were not on screen at the click, not even those of
    // the first sync after opening, which is not announced otherwise.
    const mapWaitOver = mapChanges.waitForPdf();
    let mapRead: boolean;
    try {
      mapRead = await syncWithMap();
    } finally {
      mapWaitOver();
      setReadingMap(false);
    }
    // Another tab took the competition over during the wait. This page is locked by then
    // and could not read the map, so it would print what the other tab may have changed.
    if (competitionTab.getState().phase === 'moved') return;
    // From here on only `live`: `session` and everything derived from it in this
    // closure are from before the sync.
    const live = getLiveCompetition();
    // Another competition was opened, or this one closed, during the wait.
    if (!live || live.id !== currentCompetition?.id) return;

    // Photos past the page's last cell would be missing from the PDF without a
    // word. Refuse instead; the warning above the sheets says what to do.
    if (findOverfilledSets(live.session, pickEffectiveLayout(layoutMode, live.session.layoutMode), isPrecision).length > 0) {
      setPdfError(t('pdf.error.overfilled'));
      reportPdfFailure('overfilled');
      return;
    }

    // The map has changed what is printed, now or on the way back to this window. The
    // same button cannot confirm it: its click may have begun before the change.
    if (mapChanges.isHeld()) {
      setHeldExports(n => n + 1);
      return;
    }

    const input = labelsInputOf(live.session);
    const labels = computeSheetLabels(input);
    // The user himself changed the sheets while the map was being read. Letters from the
    // map belong to the photo, so there the order is free, but a photo added here takes
    // what is left and shifts the letters of the others added here.
    const { mode } = live.session;
    if (mode !== session.mode || !samePrinted(printedSheetsOf(session, mode), printedSheetsOf(live.session, mode))) {
      setPdfError(t('pdf.error.sheetsChanged'));
      return;
    }

    // Asked whenever such a photo waits, also when a place on the sheet is free:
    // taking one photo off is the natural first step after "it does not fit", and
    // until the waiting one is placed the last photo is still printed as FP.
    if (input.mode === 'turningpoint'
      && questionedTurning(findWaitingTurningPhotos(live.session, isPrecision)).some(id => !accepted.waitingTurning?.includes(id))) {
      setExportQuestion('waitingTurning');
      return;
    }
    // Before the labels: the answer may be to put the photo on the sheet, which changes them.
    if (input.mode === 'track'
      && allWaitingTrack(findWaitingTrackPhotos(live.session, isPrecision)).some(p => !accepted.waitingTrack?.includes(p.id))) {
      setExportQuestion('waitingTrack');
      return;
    }
    const problems = findLabelProblems(input);
    // Agreed to a list that is no longer the same: ask again with the new one.
    if (problems && !sameLabelProblems(problems, accepted.labels ?? null)) {
      setExportQuestion('labels');
      return;
    }
    // An unreadable file must not stop the export, but old letters, or a turning point
    // that was added on the map and is missing here, must not pass in silence either.
    // Sheets without a photo from the map do not depend on it.
    const sheets = isPrecision ? [input.set1] : [input.set1, input.set2];
    setMapNotRead(!mapRead && sheets.some(set => set.photos.some(isMapPhoto)) ? input.mode : null);
    await exportPdf(live.session, labels);
  };

  /**
   * Make and store the PDF of `session` with these labels. Only for
   * `handleGeneratePDF`, which does the checks. The parameter hides the `session` of
   * the render on purpose: that one may be older.
   */
  const exportPdf = async (session: ApiPhotoSession, labels: SheetLabels) => {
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
        isPrecision,
        set1: session.sets.set1,
        set2: session.sets.set2,
        labels,
      });

      await generatePDF(set1WithLabels, set2WithLabels, session.id, currentRatio.ratio, session.competition_name, effectiveLayout, t, session.mode, currentCompetition?.id, { onProgress: setPdfProgress });
      report.finished();

      // Post-export prompt: offer to clean up unused candidate photos so the
      // user doesn't accumulate them across competitions. ~3 MB per photo
      // is a rough estimate.
      // Snapshot the specific candidate ids so adding more candidates between
      // dialog open and confirm doesn't sweep them away (PR #62 review IMP-4).
      const leftovers = unusedAfterPdf(session, session.mode);
      if (leftovers.length > 0) {
        setCleanupCandidatesDialog({
          count: leftovers.length,
          sizeMB: Math.round(leftovers.length * 3),
          ids: leftovers.map((p) => p.id),
          printed: session.mode,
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
      // Asked again on the live session: while the dialog was open, a sync may have made
      // one of them a photo of the other kind (2026-12-30).
      const live = getLiveCompetition();
      const unused = new Set(live ? unusedAfterPdf(live.session, dialog.printed).map(p => p.id) : []);
      const result = await deleteCandidates(dialog.ids.filter(id => unused.has(id)));
      reportLeftovers('delete', result.deleted);
      setCleanupCandidatesDialog(null);
      // PR #62 review I6: when every snapshot id was promoted to a slot
      // between dialog-open and confirm, the dialog used to close with a
      // silent success — the user believed 5 photos of storage were freed
      // but 0 were. Surface the snapshot-drift via the same Snackbar so
      // expectations match reality.
      if (result.deleted === 0) {
        setCleanupErrorToast(t('candidates.cleanup.allPromoted', { count: dialog.count }));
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
        discipline={discipline}
        onLocaleChange={handleLocaleChange}
        onRetry={() => {
          track('editor_start_retried');
          void retryStartup();
        }}
        // Nothing to save without a session, and waiting for the storage that
        // may be what hangs would make this button dead.
        onGoToStart={() => { void goToStart(); }}
        onGoToPlacement={() => { void goToPlacement(); }}
      />
    );
  }

  // Leaving starts with a save, which also covers writes the hook does not count
  // (the competitions list). And while a photo is open for editing, its newest
  // change may still wait for the slider to stop, which storage knows nothing
  // about, so "saved" is not claimed then.
  const shownSaveStatus: ShellSaveStatus =
    leavingTo ? 'saving' : saveStatus === 'saved' && selectedPhoto ? 'idle' : saveStatus;

  // Sets saved by an older version with more photos than their page can show.
  const overfilledSets = findOverfilledSets(session, layoutMode, isPrecision);
  const blockedMoves = blockedMapMoves(session, isPrecision);
  // Named as on screen: turning-point sheets are "pages", track sheets "sets".
  const setLabel = (setKey: 'set1' | 'set2'): string =>
    session.mode === 'turningpoint'
      ? t(setKey === 'set1' ? 'turningpoint.page1' : 'turningpoint.page2')
      : t(`sets.${setKey}`);

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: 4 }}>
      <ShellBar
        current="editor"
        // The name comes from the competitions index, the place the start page
        // writes a rename to.
        competition={{ name: currentCompetition?.name ?? session.competition_name, discipline }}
        onNavigate={handleNavigate}
        leavingTo={leavingTo}
        saveStatus={shownSaveStatus}
        locale={locale}
        onLocaleChange={handleLocaleChange}
        onHelp={() => startTour('manual')}
        onSaveToFile={currentCompetition ? () => setSavingToFile(true) : undefined}
      />
      {/* The bar shows where the user is; a screen reader still needs a page
          heading, so it stays here, only out of sight. */}
      <Typography component="h1" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}>
        {t('app.title')}
      </Typography>

      {/* Tools row: full width, directly under the bar, as on the map. */}
      <Box
        data-testid="tools-row"
        sx={{
          display: 'flex', flexWrap: 'wrap', alignItems: 'center',
          columnGap: { xs: 2, md: 3 }, rowGap: 1,
          px: { xs: 2, sm: 3 }, py: 1.25, bgcolor: 'background.paper', borderBottom: '1px solid #E2E8F0',
        }}
      >
        {/* First, as on the map: loading files is where the work starts.
            Import is always visible (mirrors map-corridors' "Select KML"
            button) so the user has a click-or-drop entry point regardless of
            grid state (feedback M., 2026-05-15). Shuffle stays track-only since
            it's mode-specific. */}
        <ToolGroup label={t('actions.title')} labelHidden>
          <ImportPhotosControl
            onFilesPicked={(files, refused) => { void handleAddCandidates(files, refused, 'import'); }}
            processing={savingPhotos}
          />
          {session.mode === 'track' && (
            <Button
              onClick={handleShuffle}
              disabled={
                loading ||
                !supportsShuffle ||
                (session.sets.set1.photos.length <= 1 && session.sets.set2.photos.length <= 1)
              }
              variant="outlined"
              size="small"
              startIcon={<Shuffle />}
              sx={{ fontSize: '0.75rem', px: 1.5, py: 0.5, minWidth: 'auto' }}
            >
              {t('actions.shuffle.name')}
            </Button>
          )}
        </ToolGroup>

        <ToolGroup label={t('mode.title')}>
          <ModeSelector currentMode={session.mode || 'track'} onModeChange={updateSessionMode} compact />
        </ToolGroup>

        {/* Portrait / landscape */}
        <ToolGroup label={t('layout.title')} tour="layout">
          <LayoutModeSelector
            compact
            portraitMax={getGridCapacity({ mode: session.mode, layoutMode: 'portrait' }, isPrecision)}
            onModeChangeComplete={(newMode) => {
              // Sync with session when layout mode changes
              updateLayoutMode(newMode);
              track('layout_changed', { layout: newMode });
            }}
          />
        </ToolGroup>

        <ToolGroup label={t('photoFormat.title')}>
          <AspectRatioSelector compact />
        </ToolGroup>

        {/* Hidden for precision: rules mandate numbers, so there is no valid
            alternative to expose. */}
        {!isPrecision && (
          <ToolGroup label={t('photoLabels.title')}>
            <LabelingSelector compact lockedTo={sheetLabels?.usesMapLetters ? getLabelingMode(discipline) : undefined} />
          </ToolGroup>
        )}

      </Box>

      <Container maxWidth={false} sx={{ pt: 3, px: { xs: 2, sm: 3, md: 4, lg: 5 } }}>
        {isStorageLow && (
          <Alert severity="warning" sx={{ mb: 3 }}>
            {t('storage.warning', {
              percent: storagePercentFree != null ? storagePercentFree : '—',
              used: formatBytes(storageUsedBytes),
              quota: formatBytes(storageQuotaBytes)
            })}
            <Button size="small" variant="text" startIcon={<Refresh />} onClick={updateStorageEstimate} sx={{ ml: 2 }}>
              {t('storage.recheck')}
            </Button>
          </Alert>
        )}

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

        {mapChanges.changes.length > 0 && (
          <MapChangesNotice
            ref={mapChangesRef}
            changes={mapChanges.changes}
            version={mapChanges.version}
            sheetName={setLabel}
            oneSheet={isPrecision}
            byOrder={session.mode === 'turningpoint'}
            onConfirm={mapChanges.confirm}
          />
        )}
        {blockedMoves.length > 0 && (
          <BlockedMapMovesAlert photos={blockedMoves} onKeep={() => void settleMapPlacement(blockedMoves.map(p => p.id))} />
        )}

        {overfilledSets.map(({ setKey, count, hidden, limit }) => (
          <Alert key={setKey} severity="warning" sx={{ mb: 3 }}>
            {t('sets.overfilled', { setName: setLabel(setKey), count, hidden, limit })}
          </Alert>
        ))}

        {showWaitingTurning && waitingTurning && (
          <Alert
            severity="warning"
            sx={{ mb: 3 }}
            action={
              <IconButton color="inherit" size="small" onClick={() => setDismissedWaiting(waitingTurning.ids)} aria-label={t('common.close')}>
                <Close fontSize="small" />
              </IconButton>
            }
          >
            {t('turningWaiting.message', { count: waitingTurning.ids.length, limit: waitingTurning.limit })}
          </Alert>
        )}

        {newWaitingTrack && waitingTrack && (
          <WaitingTrackAlert photos={waitingTrack.inTray} onClose={() => setDismissedTrack(waitingTrack.inTray.map(p => p.id))} />
        )}

        {/* Photos that opening moved out of precision's hidden set 2 (LPH-14). */}
        {returnedFromSet2 > 0 && (
          <Alert
            severity="info"
            sx={{ mb: 3 }}
            action={
              <IconButton color="inherit" size="small" onClick={dismissReturnedFromSet2} aria-label={t('common.close')}>
                <Close fontSize="small" />
              </IconButton>
            }
          >
            {t('sets.returnedFromSet2', { count: returnedFromSet2 })}
          </Alert>
        )}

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
            onAddFiles={(files, refused) => { void handleAddCandidates(files, refused, 'tray'); }}
            onPhotoClick={handleCandidateClick}
            onSetFlag={(photoId, flag) => { if (setCandidateFlag) void setCandidateFlag(photoId, flag); }}
            onDelete={(photoId) => { if (removeCandidate) void removeCandidate(photoId); }}
            onSendToSet={handleSendCandidateToSet}
            // Track mode only — in turning-point mode set1/set2 ARE the TP photos,
            // so the extra button would be redundant (CandidateTray hides it when
            // onSendToTP is undefined).
            onSendToTP={session?.mode === 'turningpoint' ? undefined : handleSendCandidateToTP}
            onSlotDroppedIn={handleSlotDroppedToTray}
            hideSet2={isPrecision}
            // Tri-state for the thumbnail tier: a handle = read/persist thumbs
            // in `photos/thumbs`; null = resolution failed, generate in memory
            // only; undefined = still resolving (also right after a competition
            // switch, thanks to the reset in the effect above) so thumbs wait
            // instead of touching the wrong competition's directory.
            photosDir={pmcSyncUnavailable ? null : (pmcPhotosDir ?? undefined)}
          />
          </Box>
        )}
        {/* Also without the tray: the last photo may be the one that was removed. */}
        {removedPhotos.length > 0 && <RemovedMapPhotosLine photos={removedPhotos} onReturn={returnRemovedMapPhotos} />}

        {/* Conditional Layout based on mode */}
        {session?.mode === 'turningpoint' ? (
          <TurningPointLayout
            set1={session.sets.set1}
            set2={session.sets.set2}
            loading={loading}
            processing={savingPhotos}
            error={error}
            onFilesDropped={handleTurningPointFiles}
            /* Initial Rally drop can span both pages. */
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
                      processing={savingPhotos}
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
                        // legitimately carry 10 in landscape (a full portrait
                        // set switched over), and the PDF prints all 10 as
                        // 5×2 — so a fixed 3×3 here hid the 10th photo on screen
                        // right up until it appeared on the printed sheet.
                        labels={sheetLabels?.set1 ?? []}
                        labelMode="track"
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
                      processing={savingPhotos}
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
                        onPhotoUpdate={set2Handlers.onPhotoUpdate}
                        onPhotoRemove={set2Handlers.onPhotoRemove}
                        onPhotoClick={set2Handlers.onPhotoClick}
                        onPhotoMove={set2Handlers.onPhotoMove}
                        onFilesDropped={set2Handlers.onFilesDropped}
                        onCandidateDropped={set2Handlers.onCandidateDropped}
                        onCrossSetDropRejected={handleCrossSetDropRejected}
                        labels={sheetLabels?.set2 ?? []}
                        labelMode="track"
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
              onClick={() => void handleGeneratePDF()}
              // Photos on their way to the sheet: without them the last turning point
              // would be printed as FP in place of the one being added (2026-12-29).
              disabled={stats.totalPhotos === 0 || exportBusy || savingPhotos}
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

          {mapChanges.changes.length > 0 && !readingMap && (
            <Typography variant="caption" sx={{ textAlign: 'center', color: 'text.secondary' }}>
              {t('mapChanges.pdfWaits')}
            </Typography>
          )}

          {savingPhotos && stats.totalPhotos > 0 && !exportBusy && (
            <Typography variant="caption" role="status" sx={{ textAlign: 'center', color: 'text.secondary' }}>
              {t('pdf.waitsForPhotos')}
            </Typography>
          )}

          {readingMap && (
            <Box sx={{ width: '100%', maxWidth: 360 }} role="status">
              <LinearProgress sx={{ height: 6, borderRadius: 3 }} />
              <Typography variant="caption" sx={{ display: 'block', mt: 1, textAlign: 'center', color: 'text.secondary' }}>
                {t('pdf.progress.readingMap')}
              </Typography>
            </Box>
          )}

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

      {/* One quiet line, like the footer of the start page. */}
      <Box component="footer" data-print-hide="true" sx={{ px: 2, py: 2, textAlign: 'center', color: 'text.secondary' }}>
        <Typography variant="body2" component="p">
          <FlightTakeoff fontSize="small" sx={{ verticalAlign: 'text-bottom', mr: 0.75 }} />
          {t('footer.copy', { year: new Date().getFullYear(), name: 'Lukáš Běhounek' })}{' '}
          <Link href="https://behounek.it" target="_blank" rel="noopener noreferrer">
            {t('footer.cta')}
          </Link>
        </Typography>
      </Box>

      {/* On a phone it would lie under the messages at the bottom. */}
      <TourOffer open={tourOffer && !(importReport || pdfError || fullSheet || crossSetHintOpen || cleanupErrorToast)} locale={locale} onStart={() => startTour('auto')} onClose={() => setTourOffer(false)} />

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
                selected={{ ...selectedPhoto, label: selectedLabel }}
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

      {importReport && (
        <PhotoImportMessage
          report={importReport}
          turningPoint={session.mode === 'turningpoint'}
          onClose={closeImportMessage}
        />
      )}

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

      {/* Stays until closed: whoever prints this PDF has to know. */}
      {mapNotRead && (
        <Snackbar open anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
          <Alert severity="warning" variant="filled" onClose={() => setMapNotRead(null)} sx={{ maxWidth: 560 }}>
            {t(mapNotRead === 'turningpoint' ? 'pdf.mapNotReadTurning' : 'pdf.mapNotRead')}
          </Alert>
        </Snackbar>
      )}

      {/* The button under a candidate named a sheet with no free cell. */}
      <Snackbar
        open={fullSheet !== null}
        autoHideDuration={14000}
        onClose={(_event, reason) => { if (reason !== 'clickaway') setFullSheet(null); }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="info" variant="filled" onClose={() => setFullSheet(null)} sx={{ maxWidth: 560 }} data-testid="sheet-full">
          {fullSheet && t('candidates.sheetFull', { sheet: setLabel(fullSheet) })}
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
          blocking `alert()`; consistent with the `crossSetHint`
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

      {savingToFile && currentCompetition && (
        <SaveProjectDialog
          locale={locale}
          storage={getStorage()}
          competitionId={currentCompetition.id}
          app="editor"
          layoutMode={pickEffectiveLayout(layoutMode, session.layoutMode)}
          savePending={storeForFile}
          onClose={() => setSavingToFile(false)}
        />
      )}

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

      {exportQuestion === 'labels' && labelProblems && (
        <LabelCheckDialog
          problems={labelProblems}
          sheetName={setLabel}
          onBack={() => setExportQuestion(null)}
          onExport={() => {
            setExportQuestion(null);
            void handleGeneratePDF({ ...givenConsent.current, labels: labelProblems });
          }}
        />
      )}

      {exportQuestion === 'waitingTurning' && (
        <WaitingTurningDialog
          waiting={waitingTurningIds.length}
          onTrackSheets={waitingTurning?.onTrackSheets.length ?? 0}
          removed={waitingTurning?.removed.length ?? 0}
          unreadable={waitingTurning?.unreadable.map(p => p.filename) ?? []}
          unmarked={unmarkedTurning}
          onBack={() => setExportQuestion(null)}
          onExport={() => {
            setExportQuestion(null);
            void handleGeneratePDF({ waitingTurning: questionedTurningIds });
          }}
        />
      )}

      {exportQuestion === 'waitingTrack' && waitingTrack && (
        <WaitingTrackDialog
          waiting={waitingTrack}
          onBack={() => setExportQuestion(null)}
          onExport={() => {
            setExportQuestion(null);
            void handleGeneratePDF({ waitingTrack: allWaitingTrack(waitingTrack).map(p => p.id) });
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
          <Button onClick={handleCleanupCandidatesDecline} startIcon={<PhotoLibrary />}>
            {t('candidates.cleanup.keep')}
          </Button>
          <Button
            onClick={handleCleanupCandidatesConfirm}
            color="error"
            variant="contained"
            startIcon={<DeleteOutlined />}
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
