import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { MapProviderView } from './map/MapProviderView'
import type { MapProviderViewHandle } from './map/MapProviderView'
import { courseOverlays } from './map/courseOverlays'
// DropZone removed; map area acts as drop target
import {
  corridorConfig, type GroundMarker, isMeasurablePhoto, labelHolders, type NoGpsPhoto, type PhotoMarker,
  resolveSetBreakName,
} from '@airq/shared-route-core'
import { DEFAULT_UL_CLASS, type Discipline, getLabelsForDiscipline, traitsOf, type UlClass } from '@airq/shared-discipline'

import { Alert, Box, CircularProgress, Container, Typography } from '@mui/material'
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined'
import { ShellBar, TourOffer, type ShellLocale, type ShellStep } from '@airq/shared-shell'
import { useTour } from './onboarding/useTour'
import { downloadKML } from './utils/exportKML'
import { kmlFileName } from './utils/exportFileNames'
import { canExportKml, createKmlExport } from './kmlExport/createKmlExport'
import { parseDisciplineFromSearch } from './utils/parseDiscipline'
import { ulClassFromSearch } from './utils/recordedDiscipline'
import { goToStart, isWindowsApp, openTool } from '@airq/shared-platform'
import { saveFailureReporter, track } from '@airq/shared-usage'
import { SaveProjectDialog } from '@airq/shared-project-file/screens'
import { competitionTab } from '@airq/shared-storage'
import { useMapPrint } from './hooks/useMapPrint'
import { PrintChoice } from './mapSheet/PrintChoice'
import { sheetFrame } from './mapSheet/features'
import { SheetIcon } from './mapSheet/SheetButton'
import { useSheetTexts } from './mapSheet/texts'
import { useMapStyle } from './hooks/useMapStyle'
import {
  getStyleForId,
  subscribeToProvider,
  getProviderSnapshot,
  getMapboxAccessToken,
  type MapStyleId,
} from './config/mapProviders'
import { DisciplineProvider, disciplineWords } from './contexts/DisciplineContext'
import { useI18n } from './contexts/I18nContext'
import { PlaceFactsContext, type PlaceFacts } from './contexts/PlaceFactsContext'
import { LaaChecksPanel } from './laaChecks/LaaChecksPanel'
import type { CheckLine } from './laaChecks/lines'
import { useLaaChecks } from './laaChecks/useLaaChecks'
import { useRenumberOffer } from './renumber/useRenumberOffer'
import { useCorridorSessionOPFS } from './hooks/useCorridorSessionOPFS'
import { useUltralightRecord } from './hooks/useUltralightRecord'
import { useCourseVariants } from './hooks/useCourseVariants'
import { AnswerSheetDialog } from './answerSheet/AnswerSheetDialog'
import { useCourseMatches } from './courseMatches/useCourseMatches'
import { classifyFiles } from './fileDrop/classifyFiles'
import { useFileDrop } from './fileDrop/useFileDrop'
import { useGroundMarkerProps } from './markers/useGroundMarkerProps'
import { useMarkerEdits } from './markers/useMarkerEdits'
import { usePhotoImport } from './photoImport/usePhotoImport'
import { useCourseChange } from './routeImport/useCourseChange'
import { useCourseDrawing } from './routeImport/useCourseDrawing'
import { useRouteImport } from './routeImport/useRouteImport'
import { useSample } from './sample/useSample'
import { useCompetitionName } from './session/useCompetitionName'
import { useLeaving, type LeaveTarget } from './session/useLeaving'
import { useFinishWork } from './session/useFinishWork'
import { useImportCounts } from './session/useImportCounts'
import { useGoingAway } from './session/useGoingAway'
import { useReload } from './session/useReload'
import { useSaveEverything } from './session/useSaveEverything'
import { useSaveStatus } from './session/useSaveStatus'
import { DrawingMode } from './drawing'
import type { Place } from './map/bounds'
import { MAP_AREA } from './map/mapRoom'
import { useOutsideCorridor } from './outsideCorridor/useOutsideCorridor'
import { useOpenWindow } from './openWindow/useOpenWindow'
import { usePhotoList } from './openWindow/usePhotoList'
import { useTrayOpen } from './openWindow/useTrayOpen'
import { PlacingBar } from './placing/PlacingBar'
import { usePlacing } from './placing/usePlacing'
import { useSmallScreen, useTouch } from './components/deviceShape'
import { isMarkerVisibleOnMap } from './map/photoLayers/markerVisibility'
import { MapTools } from './components/MapTools'
import { CourseChangeDialog } from './components/CourseChangeDialog'
import { EmptyMap } from './components/EmptyMap'
import { ImportProgressBar } from './components/ImportProgressBar'
import { MessageSnackbar, type AppMessage } from './components/MessageSnackbar'
import { PhotoSheet } from './components/PhotoSheet'
import { countPhotos } from './components/groupPhotosByFlag'
import { MapBanners } from './components/MapBanners'
import { NoGpsTray } from './components/NoGpsTray'
import { SaveFailedAlert } from './components/SaveStatus'
import { useSaveKey } from './hooks/useSaveKey'
import { SessionLoadErrorDialog } from './components/SessionLoadErrorDialog'
import { LeaveUnsavedDialog } from './components/LeaveUnsavedDialog'
import { DeletePhotoDialog } from './components/DeletePhotoDialog'
import { MapTokenNotice } from './components/MapTokenNotice'
import { PhotoListPanel } from './components/PhotoListPanel'
import { PhotoCompareModal } from './components/PhotoCompareModal'
import { PhotoPreviewModal } from './components/PhotoPreviewModal'
import { findPhoto } from './photoPreview/findPhoto'
import { resolveActivePhotoId } from './activePhoto/activePhoto'
import { useProvisionalPlacement } from './provisionalPlacement/useProvisionalPlacement'
import { flushPendingMapPicks, getMapPicksSaveState, scheduleWriteMarkers } from './handoff/mapPicksWriter'
import { reportExport, reportLoadChoice, reportMapLeft, reportMapStyle } from './usageReports'

// Shared stand-ins for "the session has none of these yet". `?? []` used to mint
// a fresh array on every App render, which changed the props of the memoized
// map view and photo panel (and every memo keyed on them) for a session that
// simply has no photos. The session's own arrays are already `readonly`.
const EMPTY_MARKERS: readonly PhotoMarker[] = []
const EMPTY_GROUND_MARKERS: readonly GroundMarker[] = []
const EMPTY_NO_GPS: readonly NoGpsPhoto[] = []

interface AppProps {
  /** The discipline in the list of competitions, read before the start (`Boot`); null when it has none. */
  recordedDiscipline?: Discipline | null
  /** The class of a competition of ultralights, from the same place. */
  recordedClass?: UlClass | null
}

function App({ recordedDiscipline = null, recordedClass = null }: AppProps) {
  const { t, locale, setLocale } = useI18n()
  // Keep document title in sync with current language
  useEffect(() => {
    try { document.title = `${t('app.title')} · AirQ` } catch {}
  }, [t])
  // Both provider tokens live in the shared `mapProviders.ts` module, where
  // config/prepareMap.ts puts them before the first render. We don't mirror them
  // into React state because the style resolver and the `<MapProviderView>`
  // token prop both read from that module directly — keeping React state would
  // introduce an extra render where `mapStyle` and `mapboxAccessToken` could
  // diverge.

  // Read competition ID and discipline from URL (set by desktop launcher)
  const competitionId = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      return params.get('competitionId') || null
    } catch {
      return null
    }
  }, [])

  const urlDiscipline = useMemo(() => parseDisciplineFromSearch(window.location.search), [])
  const urlClass = useMemo(() => ulClassFromSearch(window.location.search), [])

  const {
    session,
    backendAvailable,
    storage,
    photosDir,
    competitionDir,
    setMapStyleId,
    setSetBreakWaypointName,
    setMarkers: persistMarkers,
    setGroundMarkers: persistGroundMarkers,
    setNoGpsTrayOpen: persistNoGpsTrayOpen,
    getExistingContentHashes,
    commitImportedPhotos,
    placeNoGpsPhoto,
    removePhoto,
    findInEditor,
    renamePhoto,
    setDiscipline: saveDiscipline,
    setUse1NmAfterSp,
    setComputedData,
    commitRoute,
    getRouteSnapshot,
    saveDrawing,
    saveDrawingDraft,
    saveMapSheet,
    draftIsOutdated,
    loadOriginalKml,
    isLoading,
    loadError,
    retryLoad,
    saveStatus: sessionSaveStatus,
    saveFailed: sessionSaveFailed,
    flushSession,
    flushSessionOnUnload,
    hasUnsavedSession,
    getLiveSession,
    closeIfDeleted,
  } = useCorridorSessionOPFS(competitionId)

  const [competitionName, setCompetitionName] = useCompetitionName(competitionId, { storage, closeIfDeleted })

  // Named copies of the drawn course. Loaded and stored with the map; the drawing shows them.
  const courseVariants = useCourseVariants({ storage, competitionDir, closeIfDeleted })
  const { flushVariants, flushVariantsOnUnload, hasUnsavedVariants } = courseVariants

  const { saveStatus, saveFailed } = useSaveStatus(
    { saveStatus: sessionSaveStatus, saveFailed: sessionSaveFailed },
    { saveStatus: courseVariants.saveStatus, saveFailed: courseVariants.saveProblem !== null },
  )
  // Map-style selector — the hook resolves the user's persisted preference
  // against the styles that can be used here. The
  // resolved id is passed through `getStyleForId` to obtain either a
  // `mapbox://` URL or an inline raster style spec for MapProviderView.
  const persistMapStyleId = useCallback((id: MapStyleId) => {
    // A failed write never rejects; the save status above the map reports it.
    void setMapStyleId(id)
  }, [setMapStyleId])
  const [mapStyleId, selectMapStyleId, availableStyles] = useMapStyle({
    preferredId: session?.mapStyleId,
    onChange: persistMapStyleId,
  })
  // The user's own choice. The hook also draws another map by itself (an old id,
  // a map that cannot be used here), which must not count as one.
  const handleMapStyleChange = useCallback((id: MapStyleId) => {
    if (id !== mapStyleId) reportMapStyle(id)
    selectMapStyleId(id)
  }, [mapStyleId, selectMapStyleId])

  const [reportSaveState] = useState(saveFailureReporter)
  useEffect(() => reportSaveState(saveFailed), [reportSaveState, saveFailed])
  const loadErrorKind = loadError?.kind
  useEffect(() => {
    // A deleted competition is not a failed load.
    if (loadErrorKind && loadErrorKind !== 'deleted') track('session_load_failed', { kind: loadErrorKind })
  }, [loadErrorKind])
  // Subscribe to token changes so `getStyleForId` is re-evaluated once an
  // async-arriving Mapbox/Mapy key lands. Without this, the memo would stay
  // on the first-render fallback style and handing a `mapbox://` URL to the
  // map before the token propagates throws "API access token required".
  const tokenVersion = useSyncExternalStore(subscribeToProvider, getProviderSnapshot, getProviderSnapshot)
  // The choice comes with the session; until then no tiles of another map are asked for.
  const isStyleKnown = session !== null || !isLoading
  const resolvedStyle = useMemo(() => getStyleForId(isStyleKnown ? mapStyleId : null), [isStyleKnown, mapStyleId, tokenVersion])
  const mapRef = useRef<MapProviderViewHandle | null>(null)
  const markers = session?.markers ?? EMPTY_MARKERS
  // One reference for every no-GPS consumer below (preview lookup, provisional
  // pruning, the tray and the panel) so they don't each re-derive an array.
  const noGpsPhotos = session?.noGpsPhotos ?? EMPTY_NO_GPS
  // The one open window of the map: of a photo, a point, a sign or a photo being placed.
  // Its photo is also highlighted in the list.
  const openWindow = useOpenWindow()
  const activePhotoMarkerId = openWindow.photo.id
  const photoList = usePhotoList(() => mapRef.current?.fillRoom())
  const photoCount = useMemo(() => countPhotos(markers, noGpsPhotos), [markers, noGpsPhotos])
  const tray = useTrayOpen(session?.noGpsTrayOpen ?? true, persistNoGpsTrayOpen)
  const [isAnswerSheetOpen, setAnswerSheetOpen] = useState(false)
  // User feedback 2026-05-17: the X badge on every photo row deletes
  // without confirmation. The new rename pencil sits adjacent and a
  // misclick used to be irreversible. Track the photoId pending deletion
  // here; clicking X stashes the id, the dialog completes the removal.
  // Lifted to App.tsx so both PhotoListPanel and NoGpsTray share one
  // dialog without each panel growing its own confirmation state.
  const [pendingDeletePhoto, setPendingDeletePhoto] = useState<string | null>(null)
  // Phase 12 — variant compare modal state. Holds the user's selected
  // markers (in click order) while the dialog is open. `null` = dialog
  // closed. Owned at App level so the resolve handler can hit the same
  // `persistMarkers` setter used by every other flag mutation.
  const [compareVariants, setCompareVariants] = useState<readonly PhotoMarker[] | null>(null)
  // Single-photo full-res preview (lightbox). Holds the photoId being viewed
  // large; `null` = closed. Opened by double-clicking the map popup thumbnail
  // or a photo-panel row. Keyed on photoId (not markerId) so it works for
  // no-GPS photos too — those have no marker and aren't in `markers`. View-
  // only — no marker mutation.
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null)
  // One source for the answer sheet and for the greyed-out letters of the
  // pickers. A rejected photo holds no letter; see photoLabels.ts.
  const labelToMarker = useMemo(() => labelHolders(markers), [markers])
  const usedLabels = useMemo(() => Array.from(labelToMarker.keys()), [labelToMarker])

  // Ground markers state
  const groundMarkers: readonly GroundMarker[] = session?.groundMarkers ?? EMPTY_GROUND_MARKERS

  // Rally-only toggle: start the corridor 1 NM after SP instead of the 5 NM default.
  // Precision disciplines ignore this flag — the value came back in user feedback
  // 2026-04-18 and is persisted per-competition via `session.use1NmAfterSp`.
  const use1NmAfterSp = !!session?.use1NmAfterSp
  // The list has the last word: the address may be from before a change on the start page.
  const effectiveDiscipline: Discipline = (recordedDiscipline || urlDiscipline || session?.discipline || 'rally')
  // In the same order. It decides only what is checked, so a competition that says none gets the default.
  const ulClass: UlClass = recordedClass ?? urlClass ?? session?.ulClass ?? DEFAULT_UL_CLASS
  useUltralightRecord({ session, discipline: effectiveDiscipline, ulClass, save: saveDiscipline })
  // Precision discipline labels photos numerically (1..20) per FAI rules;
  // rally / web / legacy stays on letters (A..T). Mirrors photo-helper.
  const availableLabels = useMemo(() => getLabelsForDiscipline(effectiveDiscipline), [effectiveDiscipline])
  const renumberNotice = useRenumberOffer({ competitionId, discipline: effectiveDiscipline, labels: availableLabels, markers, setMarkers: persistMarkers })
  const effectiveConfig = useMemo(
    () => corridorConfig(effectiveDiscipline, use1NmAfterSp),
    [effectiveDiscipline, use1NmAfterSp],
  )

  const {
    course,
    besideById,
    markerMatchById,
    markerDistanceById,
    markerFromTpById,
    groundMarkerDistanceById,
    groundMarkerFromTpById,
  } = useCourseMatches({ session, markers, groundMarkers, config: effectiveConfig })
  const routeWaypoints = course.waypoints
  // The names of points and the unit as this competition reads them; everything below the
  // provider at the end asks `useDiscipline()` for the same.
  const words = useMemo(() => disciplineWords(effectiveDiscipline, ulClass, locale), [effectiveDiscipline, ulClass, locale])
  // Only the windows of an ultralight competition say where on its leg a photo or a sign lies.
  const placeFacts = useMemo(() => (effectiveDiscipline !== 'ul' ? null : (id: string): PlaceFacts => ({
    distance: markerDistanceById[id] ?? groundMarkerDistanceById[id] ?? null,
    from: markerFromTpById[id] ?? groundMarkerFromTpById[id] ?? null,
    besideM: besideById[id] ?? null,
  })), [effectiveDiscipline, markerDistanceById, groundMarkerDistanceById, markerFromTpById, groundMarkerFromTpById, besideById])
  const laaLines = useLaaChecks({ discipline: effectiveDiscipline, ulClass, course, drawing: session?.drawing, photos: markers, signs: groundMarkers, t, words })

  // Directory the KML was imported from. Passed to Electron's save-* IPC
  // handlers so every export dialog opens in the user's own project folder
  // (feedback 2026-04-25 — same folder per *competition*, not per app).
  // Persisted to the competition index via `competitions.setWorkingDir` so
  // photo-helper and other apps inherit it on next launch.
  const [importedKmlDir, setImportedKmlDir] = useState<string | null>(null)

  // The one feedback channel for the photo import (success/partial summary, unsupported
  // hints) and for everything else that has no place of its own.
  const [snack, setSnack] = useState<AppMessage | null>(null)

  // Hydrate from the competition's persisted working dir on mount so that
  // re-opening map-corridors later (without a fresh KML import) still
  // remembers where the user wants files to land.
  useEffect(() => {
    if (!competitionId) return
    const api = window.electronAPI
    if (!api?.competitions?.getWorkingDir) return
    api.competitions.getWorkingDir(competitionId)
      .then((dir: string | null) => { if (dir) setImportedKmlDir(dir) })
      .catch(() => { /* non-fatal */ })
  }, [competitionId])

  // Round-5 follow-up to feedback 2026-05-03: previously this was a
  // useCallback that promoted whatever folder the user navigated to in a
  // save dialog into the competition's workingDir. Then it was reduced to
  // a no-op for call-site compatibility, which silently discarded its
  // argument and made the underlying drift mode invisible. We removed it
  // entirely — the only canonical sources of truth for workingDir are now
  // (a) the folder picked on the launcher's New-competition flow and
  // (b) the folder a KML was imported from. If those drift, re-import or
  // re-pick is the explicit fix path.

  /**
   * Remember the folder the route came from, as the default for every save
   * dialog. Only works inside the desktop app; browser uploads have no disk path.
   */
  const rememberSourceDir = useCallback((file: File) => {
    try {
      const api = window.electronAPI
      const fullPath = api?.getPathForFile?.(file) || ''
      const sepIdx = Math.max(fullPath.lastIndexOf('\\'), fullPath.lastIndexOf('/'))
      const dir = sepIdx > 0 ? fullPath.slice(0, sepIdx) : ''
      if (!dir) return
      setImportedKmlDir(dir)
      // Persist to the competition index so photo-helper picks the
      // same default dir on its next PDF export.
      if (competitionId) {
        api?.competitions?.setWorkingDir?.(competitionId, dir)
          .catch((err: unknown) => console.warn('[workingDir] persist failed:', err))
      }
    } catch { /* non-fatal */ }
  }, [competitionId])

  // Started imports and their messages, which leaving the map has to know about.
  const importCounts = useImportCounts()

  const {
    changeCourse, whenCourseChanged, isChangingCourse, question, answerQuestion, undo, takeBack, dismissUndo,
  } = useCourseChange({
    discipline: effectiveDiscipline, config: effectiveConfig, storage, competitionDir, commitRoute, getRouteSnapshot, getLiveSession,
  })
  const { drawing, openDrawing } = useCourseDrawing({
    session, config: effectiveConfig, competitionId, variants: courseVariants, changeCourse, getLiveSession, saveDrawing, saveDrawingDraft,
  })
  // The map sheet is laid and printed in the drawing; from the photo map the drawing opens with its panel.
  const [isSheetAsked, setSheetAsked] = useState(false)
  useEffect(() => { if (!drawing) setSheetAsked(false) }, [drawing])
  const sheetTexts = useSheetTexts()
  // Without photos there is no list, and while drawing there is another one.
  const photoSheet = photoCount > 0 && !drawing ? photoList.sheet : null
  // Pins placed by hand too: they are on the photo map, and a changed course counts them.
  const placedPhotos = useMemo(
    () => markers.filter(isMarkerVisibleOnMap).map(({ id, lng, lat, label, flag }) => ({ id, lng, lat, label, isMeasured: isMeasurablePhoto(flag) && flag !== 'reject' })),
    [markers],
  )
  const {
    importRoute, routeLoading, routeNotice, setRouteNotice, courseWarnings, dismissWarnings,
  } = useRouteImport({
    geojson: session?.geojson,
    discipline: effectiveDiscipline,
    use1NmAfterSp,
    config: effectiveConfig,
    changeCourse,
    setComputedData,
    rememberSourceDir,
    onTrouble: importCounts.noteTrouble,
  })
  // Optional calls: the drawing has another map, and then there is none of this kind.
  const showImported = useCallback((photos: readonly PhotoMarker[]) => mapRef.current?.showEverything?.(photos), [])
  const { importProgress, importPhotos, isImportingPhotos, whenPhotosImported } = usePhotoImport({
    storage, photosDir, getExistingContentHashes, commitImportedPhotos, showMessage: setSnack,
    onTrouble: importCounts.noteTrouble, onImported: showImported,
  })

  const saveEverything = useSaveEverything({
    storage, competitionDir, closeIfDeleted, flushSession, getLiveSession, hasUnsavedSession, flushVariants, hasUnsavedVariants,
    discipline: effectiveDiscipline,
  })

  const { finishAndSave, finishUnseen } = useFinishWork({
    whenCourseChanged, isChangingCourse, whenPhotosImported, isImportingPhotos, saveEverything,
    importsStarted: importCounts.started,
  })
  // Another tab takes this competition over (competitionTab.ts, 2026-12-29).
  useEffect(() => competitionTab.onHandOver(finishUnseen), [finishUnseen])
  const { markGoingAway, markStaying, isGoingAway } = useGoingAway()
  /** For `useReload`, which loads the page anew as soon as it gets true. */
  const finishToReload = useCallback(async () => {
    const isSaved = await finishAndSave()
    if (isSaved) markGoingAway()
    return isSaved
  }, [finishAndSave, markGoingAway])
  const { isReloading, saveAndReload } = useReload({ save: finishToReload })
  /** From the photo map. The drawing has a place of its own to say that the page stays. */
  const handleReload = useCallback(() => {
    void saveAndReload().then(() => setSnack({ severity: 'error', text: t('reload.failed') }))
  }, [saveAndReload, t])
  /** The dialog for saving the competition to a file is open. */
  const [savingToFile, setSavingToFile] = useState(false)
  const openSaveToFile = useCallback(() => setSavingToFile(true), [])
  /** Missing where nothing is stored, and so there is nothing to save. */
  const saveToFile = competitionId && storage ? openSaveToFile : undefined

  /** Open the menu or the editor, without any further saving. */
  const navigateTo = useCallback((target: LeaveTarget) => {
    const live = getLiveSession()
    // Null when the stored map could not be opened: then there is nothing to count.
    if (live) reportMapLeft(target, live)
    if (target === 'home') {
      markGoingAway()
      void goToStart().then(isGoing => { if (!isGoing) markStaying() })
      return
    }
    if (!competitionId) return
    markGoingAway()
    // `effectiveDiscipline` (list of competitions -> URL -> persisted session -> rally) is the exact value this
    // app is rendering with, so the two apps can never disagree.
    openTool('photo-helper', { competitionId, discipline: effectiveDiscipline })
      .catch((err: unknown) => {
        markStaying()
        console.error('Failed to open the editor:', err)
      })
  }, [competitionId, effectiveDiscipline, getLiveSession, markGoingAway, markStaying])

  const { leavingTo, leaveFor, unsavedChoices, leavesUnsaved } = useLeaving({
    save: finishAndSave, navigateTo, troubles: importCounts.troubles,
  })
  const isLeaving = leavingTo !== null

  // Phase 9 — Send-to-editor button of the photo panel.
  const handleSendToEditor = useCallback(() => { void leaveFor('editor') }, [leaveFor])

  /**
   * A step in the bar. Always through `leaveFor`, never `navigateTo` directly: the
   * map-picks writer waits 300 ms, so going straight away could drop the last flag
   * or label. The bar does not call this for the step the user is on.
   */
  const handleNavigate = useCallback((step: ShellStep) => {
    if (step !== 'map') void leaveFor(step)
  }, [leaveFor])

  const handleLocaleChange = (language: ShellLocale) => {
    setLocale(language)
    track('language_changed', { language })
  }

  /** Retry a failed save on request, and say when it has worked. */
  const handleRetrySave = useCallback(async () => {
    track('save_retried')
    // Replaces a "not saved" message of a photo import, which would otherwise
    // stay on screen after it stopped being true.
    if (await saveEverything() && getLiveSession()) setSnack({ severity: 'success', text: t('save.recovered') })
  }, [getLiveSession, saveEverything, t])

  // Ctrl+S on the photo map. Everything is saved by itself, and that is what somebody who presses
  // it wants to hear; a failed save has its own alert with the retry. The drawing has keys of its own.
  const handleSaveKey = useCallback(async () => {
    if (!await saveEverything() || !getLiveSession()) return
    setSnack({
      severity: 'success', text: t('save.allSaved'),
      ...(saveToFile && { action: { text: t('save.toFile'), icon: <ArchiveOutlined />, onClick: saveToFile } }),
    })
  }, [getLiveSession, saveEverything, saveToFile, t])
  // In the window for the file the key does nothing, but it must not reach the browser either.
  useSaveKey(!drawing, () => { if (!savingToFile) void handleSaveKey() })

  // Phase 8a — mirror the in-memory photo markers into map-picks.json
  // every time they change. The writer debounces (300ms) so rapid flag
  // toggles coalesce into one disk write. Pagehide flushes best-effort.
  useEffect(() => {
    if (!storage || !competitionDir) return
    // The same matches as on the answer sheet, so a photo goes to the sheet of the
    // leg it is printed with.
    scheduleWriteMarkers(storage, competitionDir, markers, {
      waypoints: routeWaypoints,
      // `setBreakWaypointName` (the route TP that starts set 2) stamps each pick
      // with its target sheet (see partitionPicksByRouteTP); `resolveSetBreakName` nulls it
      // for precision (single-set) so the editor uses its default fill.
      breakWaypointName: resolveSetBreakName(effectiveDiscipline, session?.setBreakWaypointName),
      trackMatchById: markerMatchById,
    })
  }, [markers, markerMatchById, storage, competitionDir, routeWaypoints, session?.setBreakWaypointName, effectiveDiscipline])

  // Pagehide-flush. Fire-and-forget per ADR-009 (async OPFS won't fully
  // settle before unload, but kicking the timer is strictly better than
  // letting the debounce drop the latest changes). It is also the only chance to
  // save when the desktop menu (Alt+Home, Alt+1) loads another page: the main
  // process does not ask this renderer first.
  useEffect(() => {
    const onPageHide = () => {
      flushSessionOnUnload()
      flushVariantsOnUnload()
      flushPendingMapPicks().catch((err: unknown) => {
        console.error('[mapPicks] flush while leaving failed:', err)
      })
    }
    window.addEventListener('pagehide', onPageHide)
    return () => window.removeEventListener('pagehide', onPageHide)
  }, [flushSessionOnUnload, flushVariantsOnUnload])

  // Let the browser ask before a tab with unsaved work is closed or reloaded.
  // Not in the desktop app: Electron shows no question there, it silently refuses
  // to close the window. Registered only while something may be unsaved, because a
  // permanent listener keeps some browsers from caching the page.
  useEffect(() => {
    if (isWindowsApp() || (saveStatus !== 'saving' && saveStatus !== 'failed')) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // A selection that is merely debounced does not ask: `pagehide` writes it.
      const picksFailed = ['failed', 'retrying'].includes(getMapPicksSaveState())
      if ((hasUnsavedSession() || hasUnsavedVariants() || picksFailed) && !leavesUnsaved()) e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [saveStatus, hasUnsavedSession, hasUnsavedVariants, leavesUnsaved])

  const {
    activeMarkerId,
    handleMarkerClick,
    handleMarkerAdd,
    handleMarkerDragEnd,
    handleMarkerNameChange,
    handleMarkerDelete,
    handleMarkerLabelChange,
    handleMarkerLabelClear,
    handlePhotoIncludeTrack,
    handlePhotoIncludeTurning,
    handlePhotoSkip,
    handlePhotoReject,
    handlePhotoSetFlag,
    handleCompareResolve,
  } = useMarkerEdits(persistMarkers, openWindow.point)
  const groundMarkerProps = useGroundMarkerProps(groundMarkers, persistGroundMarkers, openWindow.sign, effectiveDiscipline)

  // Set/clear the set1↔set2 break from the panel's "Sheet 2 starts at" selector.
  // The selector passes the chosen ROUTE turning point's waypoint name (e.g.
  // "TP4"), or null to clear the split.
  const handleSetBreakChange = useCallback((waypointName: string | null) => {
    track('set_break_changed', { state: waypointName ? 'set' : 'cleared' })
    void setSetBreakWaypointName(waypointName)
  }, [setSetBreakWaypointName])

  // Coordinate of the chosen break TP, for the map's scissors badge (read-only
  // confirmation of where set 2 starts). Null when no break / precision / the
  // name isn't a current waypoint.
  // The designated set1↔set2 break, resolved once per change instead of at each
  // of its consumers. Declared here (not further down with the other memoized
  // props) because the coordinate memo below lists it as a dependency.
  const effectiveSetBreakName = useMemo(
    () => resolveSetBreakName(effectiveDiscipline, session?.setBreakWaypointName),
    [effectiveDiscipline, session?.setBreakWaypointName],
  )
  const setBreakWaypointCoord = useMemo<[number, number] | null>(() => {
    if (!effectiveSetBreakName) return null
    return routeWaypoints.find(w => w.name === effectiveSetBreakName)?.coord ?? null
  }, [effectiveSetBreakName, routeWaypoints])

  const { tourOffered, dismissTourOffer, startTour } = useTour(drawing !== null, effectiveDiscipline)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const handleCompareVariants = useCallback((selected: readonly PhotoMarker[]) => {
    if (selected.length < 2) return
    setCompareVariants(selected)
  }, [])

  // Open the single-photo preview for a given photoId. The map popup, GPS
  // panel rows and no-GPS panel rows all pass a photoId; the metadata is
  // derived from the live `markers` / `noGpsPhotos` lists so a rename
  // reflects without re-opening.
  const handleOpenPhotoPreview = useCallback((photoId: string) => {
    setPreviewPhotoId(photoId)
  }, [])
  /* ── Stable props for the memoized MapProviderView / PhotoListPanel ──
   * Each of these replaced an inline lambda or an inline expression in the JSX
   * below. They exist purely so the two memo boundaries see unchanged props
   * when App re-renders for something neither of them reads (snack, import
   * progress, dialogs, the drop-hint overlay). */
  const { openFromList, close: closeWindow } = openWindow
  const { makeRoom, comeBack } = photoList
  const handlePhotoListMarkerClick = useCallback((markerId: string) => {
    makeRoom()
    mapRef.current?.flyToPhotoMarker(markerId)
    openFromList(markerId)
  }, [openFromList, makeRoom])
  // The photo list of a phone, or an open window, would cover what is to be seen.
  const showOutside = useCallback((places: readonly Place[]) => {
    closeWindow()
    makeRoom()
    mapRef.current?.showPlaces?.(places)
  }, [closeWindow, makeRoom])
  /** Show what a line of the checks is about, and open the window of a single photo or sign. */
  const showCheck = useCallback(({ places, open }: CheckLine) => {
    closeWindow()
    makeRoom()
    mapRef.current?.showPlaces?.(places.map(([lng, lat]) => ({ lng, lat })))
    if (open) openWindow[open.kind].show(open.id)
    // `openWindow[kind].show` is stable, see useOpenWindow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeWindow, makeRoom])
  const outside = useOutsideCorridor({ undo, photos: markers, signs: groundMarkers, onShow: showOutside })
  const handleBackToList = useCallback(() => {
    closeWindow()
    comeBack()
  }, [closeWindow, comeBack])
  // Shared by PhotoListPanel AND NoGpsTray — this was two identical lambdas.
  const handleRequestDeletePhoto = useCallback((photoId: string) => {
    setPendingDeletePhoto(photoId)
  }, [])
  const handlePhotoRename = useCallback((photoId: string, newName: string) => {
    void renamePhoto(photoId, newName)
  }, [renamePhoto])
  const activePhotoId = useMemo(
    () => resolveActivePhotoId(markers, activePhotoMarkerId),
    [markers, activePhotoMarkerId],
  )
  // Resolve preview metadata from either a GPS marker or a no-GPS photo.
  // `null` = nothing to preview (closed, or the photo vanished).
  const previewPhoto = useMemo(
    () => (previewPhotoId ? findPhoto(previewPhotoId, markers, noGpsPhotos) : null),
    [previewPhotoId, markers, noGpsPhotos],
  )

  const {
    provisionalPlacement,
    handleNoGpsPhotoPlaced,
    handleNoGpsPhotoClick,
    handleProvisionalDrag,
    handleProvisionalCancel,
    handleProvisionalCommit,
  } = useProvisionalPlacement({ window: openWindow.pin, noGpsPhotos, placeNoGpsPhoto, mapRef, showMessage: setSnack })
  const placing = usePlacing({
    window: openWindow.placing, noGpsPhotos, mapRef, placePhoto: handleNoGpsPhotoPlaced,
    addPoint: handleMarkerAdd, addSign: groundMarkerProps.onGroundMarkerAdd, openPhoto: openWindow.photo.show,
  })
  // A pin that has to be dragged is for a mouse, and its window needs room beside it.
  const isTouch = useTouch(), isSmall = useSmallScreen(), usesCrosshair = isTouch || isSmall
  const { startPhoto: startPlacingPhoto } = placing
  const handlePlaceFromList = useCallback((photoId: string) => {
    if (!usesCrosshair) return handleNoGpsPhotoClick(photoId)
    startPlacingPhoto(photoId)
    makeRoom()
  }, [usesCrosshair, handleNoGpsPhotoClick, startPlacingPhoto, makeRoom])
  const { start: startPlacing } = placing
  /** From the tools. The list of a phone may be all the way up, and the crosshair would be under it. */
  const handlePlaceFromTools = useCallback((kind: 'point' | 'sign') => {
    startPlacing(kind)
    makeRoom()
  }, [startPlacing, makeRoom])

  /** Route a drop or a file selection to the route and photo imports. */
  const importFiles = useCallback(async (files: File[]): Promise<void> => {
    // Until the stored session is open there is nothing to import into. The route
    // import would be refused and blame a full disk; the "Loading…" message is on
    // screen instead. The callers have already kept the browser from opening the
    // dropped file in place of the app.
    if (isLoading) return
    // Everything is stored and the next page is loading: it would cut the import off.
    if (isGoingAway()) return setSnack({ severity: 'warning', text: t('files.goingAway') })
    const { kml, image } = classifyFiles(files)
    // Mixed batches: parse the KML and import photos in parallel. Neither
    // path blocks the other (ADR-021 implicit routing).
    const tasks: Promise<unknown>[] = []
    importCounts.noteStarted()
    if (kml.length) tasks.push(importRoute(kml))
    if (image.length) tasks.push(importPhotos(image))
    await Promise.all(tasks)
  }, [isLoading, isGoingAway, importCounts, importRoute, importPhotos, t])
  const { isDragOver, dropHandlers } = useFileDrop({ disabled: isLoading, onFiles: importFiles })

  const { sampleAvailable, loadSample } = useSample({
    competitionId, storage, competitionDir, setMarkers: persistMarkers, importRoute, importPhotos, saveEverything,
    onImportStarted: importCounts.noteStarted,
    onRenamed: setCompetitionName, showMessage: setSnack,
  })

  // Reading the original, drawing the ground marker icons and the save window all
  // take time, and a second click would open a second window.
  const [exportingKml, setExportingKml] = useState(false)
  const handleExportKML = useCallback(async () => {
    setExportingKml(true)
    try {
      const original = await loadOriginalKml()
      // Another tab took the competition over meanwhile: the file just read may already
      // belong to its new route, while the photos here are the old ones (2026-12-30).
      if (competitionTab.getState().phase === 'moved') return
      const { kml, fromOriginal, failedIcons } = await createKmlExport({
        originalKml: original.text,
        route: session?.geojson ?? null,
        // As on the map: precision has a corridor on the left only.
        corridorLines: [
          session?.leftSegments,
          traitsOf(effectiveDiscipline).bothSides ? session?.rightSegments : null,
          session?.gates,
        ],
        markers,
        groundMarkers,
        docName: competitionName || 'corridors_export',
      })
      if (failedIcons.length) {
        console.warn('[kmlExport] Ground-marker rasterization failed for:', failedIcons)
        alert(t('errors.someGroundMarkersFailed', { types: failedIcons.join(', ') }))
      }
      // The route is complete either way, but the look and the extra content of
      // the source file are missing, so it must not pass in silence.
      if (!fromOriginal && original.expected) {
        setRouteNotice({ severity: 'warning', text: t('errors.originalKmlUnavailable') })
      }
      // The file name is a slug; the inner KML <Document><name> keeps the
      // human-readable name so Google Earth's tree view shows "Plzeň 2026" rather
      // than the slug.
      const kmlFilename = kmlFileName(competitionName)
      // Prefer the Electron save dialog when running in the desktop app so the
      // dialog defaults to the folder the source KML was imported from
      // (feedback 2026-04-23 — users don't care about our internal storage).
      const api = window.electronAPI
      if (api && typeof api.saveKml === 'function') {
        // `null` means the user cancelled the save dialog: nothing to do. An error
        // is a real failure (full disk, 50 MB cap) and must not fall through to a
        // browser download, which would land in Downloads behind the user's back.
        // Round-5: we no longer promote the chosen save folder to the
        // competition's working dir (see comment near top of this file).
        await api.saveKml(kml, kmlFilename, importedKmlDir || undefined, competitionId || undefined)
        return
      }
      // Reported on this path only: the desktop app above sends nothing.
      downloadKML(kml, kmlFilename)
      reportExport('kml', 'ok')
    } catch (err) {
      console.error('KML export failed:', err)
      reportExport('kml', 'failed')
      alert(t('errors.exportFailed'))
    } finally {
      setExportingKml(false)
    }
  }, [markers, groundMarkers, session, effectiveDiscipline, loadOriginalKml, setRouteNotice, t, competitionId, competitionName, importedKmlDir])

  const { printMap, printingMap, printAs, askingWhatToPrint, stopAsking } = useMapPrint({ mapRef, competitionName, folder: importedKmlDir, onNotice: setSnack, sheet: session?.mapSheet , discipline: effectiveDiscipline })

  const handleTakeBack = useCallback(async () => {
    try {
      if (await takeBack() !== 'rejected') return
    } catch (err) {
      console.error('The previous course was not restored:', err)
    }
    setSnack({ severity: 'error', text: t('course.undo.failed') })
  }, [takeBack, t])
  // Nothing anybody has begun with yet: then the map says how to begin.
  const isEmpty = session !== null && !isLoading && !loadError && !drawing && routeLoading === null && importProgress === null
    && !session.geojson && !session.drawingDraft && markers.length + noGpsPhotos.length + groundMarkers.length === 0

  // Where the unfinished drawing is, for a map with no course to show yet.
  const draftPoints = session?.drawingDraft?.points
  const draftPlaces = useMemo(() => draftPoints?.map(({ at }) => at), [draftPoints])

  // Compared shallowly by the memo boundary of MapProviderView, so it must keep its
  // identity until the course changes.
  const geojsonOverlays = useMemo(
    () => courseOverlays({
      geojson: session?.geojson,
      leftSegments: session?.leftSegments,
      rightSegments: session?.rightSegments,
      gates: session?.gates,
      points: session?.points,
      exactPoints: session?.exactPoints,
    }, effectiveDiscipline, words.pointName),
    [session?.geojson, session?.leftSegments, session?.rightSegments, session?.gates, session?.points, session?.exactPoints, effectiveDiscipline, words],
  )
  // The frame of the map sheet, so that the photo map shows what the printed sheet will hold. Not printed with the course.
  const storedSheet = session?.mapSheet
  const shownOverlays = useMemo(() => (storedSheet ? [...geojsonOverlays, sheetFrame(storedSheet)] : geojsonOverlays), [geojsonOverlays, storedSheet])

  return (
    <DisciplineProvider discipline={effectiveDiscipline} ulClass={ulClass}>
    <PlaceFactsContext.Provider value={placeFacts}>
      {/* On a phone 100vh goes under the bars of the browser, and the photo list begins at the very bottom. */}
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh', '@supports (height: 100dvh)': { height: '100dvh' }, width: '100%' }}>
        <ShellBar
          current="map"
          // While drawing, a phone needs every line for the map; the way out is "Zavřít" in the drawing.
          hidesStepsOnPhone={drawing !== null}
          // Without a name (still loading, or not in the list) a neutral word: null
          // would mean "no competition yet" and lock the steps.
          competition={competitionId
            ? { name: competitionName ?? t('app.unnamedCompetition'), discipline: effectiveDiscipline, ulClass }
            : null}
          onNavigate={handleNavigate}
          leavingTo={leavingTo}
          saveStatus={saveStatus}
          locale={locale}
          onLocaleChange={handleLocaleChange}
          onHelp={() => startTour('manual')}
          onSaveToFile={saveToFile}
        />
        {/* The drawing has tools of its own. */}
        {!drawing && <MapTools
          loading={isLoading}
          onFiles={importFiles}
          fileInputRef={fileInputRef}
          // Not to come back to a window, or to the crosshair, after the drawing.
          onDraw={() => { closeWindow(); openDrawing() }}
          drawWhat={session?.geojson ? 'edit' : 'draw'}
          onPlace={handlePlaceFromTools}
          onLoadSample={sampleAvailable ? loadSample : undefined}
          mapStyleId={mapStyleId}
          onMapStyleChange={handleMapStyleChange}
          availableStyles={availableStyles}
          discipline={effectiveDiscipline}
          use1NmAfterSp={use1NmAfterSp}
          onUse1NmAfterSpChange={(on) => {
            track('first_mile_option_changed', { state: on ? 'on' : 'off' })
            void setUse1NmAfterSp(on)
          }}
          onOpenAnswerSheet={() => setAnswerSheetOpen(true)}
          onExportKml={canExportKml({ route: session?.geojson ?? null, markers, groundMarkers }) ? handleExportKML : undefined}
          exportingKml={exportingKml}
          onPrintMap={session?.geojson ? printMap : undefined}
          printingMap={printingMap}
          mapSheet={{ label: sheetTexts.t('tool'), icon: <SheetIcon />, onOpen: () => { closeWindow(); setSheetAsked(true); openDrawing() } }}
        />}
        {saveFailed && (
          <SaveFailedAlert
            saving={saveStatus === 'saving'} detail={courseVariants.saveProblem && !sessionSaveFailed ? t(`variants.save.${courseVariants.saveProblem}`) : undefined}
            onRetry={() => { void handleRetrySave() }}
          />
        )}
        <MapTokenNotice onReload={saveAndReload} busy={importProgress !== null || routeLoading !== null} />
        <MapBanners
          loading={question ? null : routeLoading}
          notice={routeNotice}
          onCloseNotice={() => setRouteNotice(null)}
          // These are about the stored course, which the drawing is just changing.
          warnings={drawing ? [] : courseWarnings}
          onCloseWarnings={dismissWarnings}
          renumber={drawing ? null : renumberNotice}
          undo={undo && !drawing ? { kind: undo.kind, outside: outside.notice, onTakeBack: handleTakeBack, onClose: dismissUndo } : null}
          draft={session?.drawingDraft && !drawing ? {
            kind: draftIsOutdated ? 'outdated' : session.geojson ? 'change' : 'new',
            disabled: isLoading,
            onContinue: openDrawing,
            onDiscard: () => { void saveDrawingDraft(null) },
          } : null}
        />
        <Container disableGutters maxWidth={false} sx={{ flex: 1, minHeight: 0, width: '100vw', position: 'relative' }}>
          {importProgress && importProgress.total > 0 && <ImportProgressBar progress={importProgress} />}
          <Box
            sx={{ height: '100%', width: '100vw', position: 'relative', display: 'flex', ...(photoSheet && { flexDirection: 'column' }) }}
            {...dropHandlers} {...{ [MAP_AREA]: '' }}
          >
          {/* The map with everything over it. On a phone the photo list is a sheet under it, held sideways it stands beside it. */}
          <Box
            className="map-surface"
            sx={{
              flex: 1, minWidth: 0, position: 'relative', ...(photoSheet ? { minHeight: 0, ...photoSheet.aboveSx } : { height: '100%' }),
              '& .maplibregl-ctrl-attrib, & .mapboxgl-ctrl-attrib': { fontSize: 11 },
              // The logo of the map maker is in the left corner (100 px and its margins) and must never be covered.
              // The corner of the credits ends before it, so they get more lines and not more width.
              '& .maplibregl-ctrl-bottom-right, & .mapboxgl-ctrl-bottom-right': { left: 116 },
              // The pins must not catch a finger that moves the map under the crosshair.
              ...(placing.placed && { '& .maplibregl-marker, & .mapboxgl-marker': { pointerEvents: 'none' } }),
            }}
          >
            {backendAvailable === false && (
              <Box sx={{ position: 'absolute', top: 8, left: 8, right: 8, zIndex: 20 }}>
                <Alert severity="warning">{t('opfs.warning')}</Alert>
              </Box>
            )}
            {/* Over the map, not above it: the map must not change its size when
                the message goes away. A failed load has its own dialog, which
                shows the retry as well. */}
            {isLoading && !loadError && (
              <Box sx={{ position: 'absolute', top: 8, left: 8, right: 8, zIndex: 20 }}>
                <Alert severity="info" icon={<CircularProgress size={18} />} data-testid="session-loading">
                  {t('load.loading')}
                </Alert>
              </Box>
            )}
            {/* Waiting for an import can take minutes. The drawing shows the wait in its button. */}
            {isReloading && !drawing && (
              <Box sx={{ position: 'absolute', top: 8, left: 8, right: 8, zIndex: 20 }}>
                <Alert severity="info" icon={<CircularProgress size={18} />} data-testid="reloading">{t('reload.saving')}</Alert>
              </Box>
            )}
            {isDragOver && (
              <Box sx={{
                position: 'absolute', inset: 0, zIndex: 10,
                bgcolor: 'rgba(25,118,210,0.06)',
                border: '2px dashed', borderColor: 'primary.main',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                pointerEvents: 'none'
              }}>
                <Typography variant="h6" sx={{
                  color: "primary.main"
                }}>{t('app.dropHint')}</Typography>
              </Box>
            )}
            {isEmpty && !isDragOver && <EmptyMap onDraw={openDrawing} onChooseFile={() => fileInputRef.current?.click()} />}
            {/* One map at a time: a second one would take the memory and the graphics
                context a phone hardly has for the first. */}
            {drawing ? (
              <DrawingMode
                {...drawing}
                variants={courseVariants}
                onSaveToFile={saveToFile}
                photos={placedPhotos}
                discipline={effectiveDiscipline}
                ulClass={ulClass}
                mapStyleId={mapStyleId}
                onMapStyleChange={handleMapStyleChange}
                reload={saveAndReload}
                sheet={session?.mapSheet ?? null} onSheet={saveMapSheet} isSheetAsked={isSheetAsked}
                competitionName={competitionName} folder={importedKmlDir}
              />
            ) : (<>
            <MapProviderView
              ref={mapRef as any}
              mapStyle={resolvedStyle}
              mapStyleId={mapStyleId}
              // Pull the Mapbox token from the same module-scoped store the
              // style resolver reads, not from React state — otherwise the
              // token prop can lag one render behind `resolvedStyle` when a
              // `mapbox://` URL resolves in the same batch the token arrived.
              mapboxAccessToken={getMapboxAccessToken()}
              geojsonOverlays={shownOverlays}
              markers={markers}
              activeMarkerId={activeMarkerId}
              usedLabels={usedLabels}
              availableLabels={availableLabels}
              markerDistanceById={markerDistanceById}
              distanceUnit={effectiveConfig.unit}
              onMarkerAdd={handleMarkerAdd}
              onMarkerDragEnd={handleMarkerDragEnd}
              onMarkerClick={handleMarkerClick}
              onMarkerNameChange={handleMarkerNameChange}
              onMarkerDelete={handleMarkerDelete}
              onMarkerLabelChange={handleMarkerLabelChange}
              onMarkerLabelClear={handleMarkerLabelClear}
              groundMarkerProps={groundMarkerProps}
              photoStorage={storage}
              photoDir={photosDir}
              onPhotoIncludeTrack={handlePhotoIncludeTrack}
              onPhotoIncludeTurning={handlePhotoIncludeTurning}
              onPhotoSkip={handlePhotoSkip}
              onPhotoReject={handlePhotoReject}
              // The break is a route TP chosen in the panel selector; the map
              // shows a scissors badge at that TP's coordinate as read-only
              // confirmation of where set 2 starts.
              setBreakWaypointCoord={setBreakWaypointCoord}
              onNoGpsPhotoPlaced={handleNoGpsPhotoPlaced}
              activePhotoMarkerId={activePhotoMarkerId}
              onActivePhotoMarkerChange={openWindow.photo.show}
              onBackToList={openWindow.isFromList ? handleBackToList : undefined}
              onMapClick={openWindow.closeByMapClick}
              isPlacing={placing.placed !== null}
              highlighted={outside.highlighted}
              onPhotoRename={handlePhotoRename}
              onPhotoDelete={handleRequestDeletePhoto}
              draft={draftPlaces}
              onPhotoPreview={handleOpenPhotoPreview}
              onCompareVariants={handleCompareVariants}
              provisionalPlacement={provisionalPlacement}
              onProvisionalDrag={handleProvisionalDrag}
              onProvisionalCommit={handleProvisionalCommit}
              onProvisionalCancel={handleProvisionalCancel}
              onReload={handleReload}
            />
            {/* Quiet: a button with a number, until somebody opens it. */}
            {laaLines && <LaaChecksPanel lines={laaLines} ulClass={ulClass} onShow={showCheck} isSmall={photoSheet !== null}
              beside={drawing || photoCount === 0 || photoSheet ? null : photoList.isOpen ? 'list' : 'button'} />}
            {/* Phase 6 — no-GPS tray, pinned to bottom-left of the map. An open list of a phone has them itself. */}
            {placing.placed ? (
              <PlacingBar placed={placing.placed} onPlace={placing.place} onCancel={placing.cancel} />
            ) : !photoList.hasNoGps && <NoGpsTray
              photos={noGpsPhotos}
              open={tray.isOpen}
              onToggleOpen={tray.toggle}
              storage={storage}
              photosDir={photosDir}
              onPhotoDelete={handleRequestDeletePhoto}
              onPreview={handleOpenPhotoPreview}
              onPlace={placing.startPhoto}
            />}
            </>)}
          </Box>
            {/* Phase 7 — right-side photo list panel. Auto-hides when there
                are no imported photos (KML-only sessions look unchanged). */}
            {!drawing && <PhotoSheet sheet={photoSheet} total={photoCount} noGps={noGpsPhotos.length}><PhotoListPanel
              markers={markers}
              noGpsPhotos={noGpsPhotos}
              storage={storage}
              photosDir={photosDir}
              onMarkerClick={handlePhotoListMarkerClick}
              activePhotoId={activePhotoId}
              onPhotoSetFlag={handlePhotoSetFlag}
              onNoGpsPhotoClick={handlePlaceFromList}
              onSendToEditor={competitionId ? handleSendToEditor : undefined}
              sending={isLeaving}
              onPhotoDelete={handleRequestDeletePhoto}
              onPhotoRename={handlePhotoRename}
              onCompareVariants={handleCompareVariants}
              onPreviewPhoto={handleOpenPhotoPreview}
              // Visualize the set1↔set2 break in the pick groups (rally only;
              // precision is single-set, so no break → no divider).
              setBreakWaypointName={effectiveSetBreakName}
              routeWaypoints={routeWaypoints}
              trackMatchById={markerMatchById}
              // "Sheet 2 starts at" selector — the sole way to set the break.
              // Omitted for precision so the selector is hidden.
              onSetBreakChange={traitsOf(effectiveDiscipline).sheets === 1 ? undefined : handleSetBreakChange}
              isOpen={photoList.isOpen}
              isInSheet={photoSheet !== null}
              onOpenChange={photoList.setOpen}
            /></PhotoSheet>}
          </Box>
        </Container>
      </Box>
      {loadError && (
        <SessionLoadErrorDialog
          error={loadError}
          loading={isLoading}
          onRetry={() => {
            reportLoadChoice('retry')
            retryLoad()
          }}
          onStartEmpty={() => {
            reportLoadChoice('start_empty')
            retryLoad({ discardDamaged: true })
          }}
          // Nothing to save on the way out: there is no open session.
          onHome={competitionId ? () => navigateTo('home') : undefined}
        />
      )}
      {savingToFile && competitionId && storage && (
        <SaveProjectDialog
          locale={locale}
          storage={storage}
          competitionId={competitionId}
          app="map"
          savePending={finishAndSave}
          onClose={() => setSavingToFile(false)}
        />
      )}
      {question && (
        <CourseChangeDialog
          key={JSON.stringify(question)}
          question={question}
          photos={markers}
          signs={groundMarkers}
          waiting={isLeaving ? 'leave' : isReloading ? 'reload' : savingToFile ? 'file' : null}
          onAnswer={answerQuestion}
        />
      )}
      {unsavedChoices && <LeaveUnsavedDialog saving={isLeaving} {...unsavedChoices} />}
      <PhotoCompareModal
        open={compareVariants !== null}
        markers={compareVariants ?? []}
        storage={storage}
        photosDir={photosDir}
        onClose={() => setCompareVariants(null)}
        onResolve={handleCompareResolve}
      />
      <PhotoPreviewModal
        open={previewPhoto !== null}
        photoId={previewPhoto?.photoId ?? null}
        filename={previewPhoto?.filename}
        originalFilename={previewPhoto?.originalFilename}
        timestamp={previewPhoto?.timestamp}
        storage={storage}
        photosDir={photosDir}
        onClose={() => setPreviewPhotoId(null)}
      />
      {askingWhatToPrint && session?.mapSheet && <PrintChoice discipline={effectiveDiscipline} sheet={session.mapSheet} onChoose={(what) => void printAs(what)} onClose={stopAsking} />}
      <AnswerSheetDialog
        open={isAnswerSheetOpen}
        onClose={() => setAnswerSheetOpen(false)}
        labels={availableLabels}
        labelToMarker={labelToMarker}
        markerDistanceById={markerDistanceById}
        markerFromTpById={markerFromTpById}
        groundMarkers={groundMarkers}
        groundMarkerDistanceById={groundMarkerDistanceById}
        groundMarkerFromTpById={groundMarkerFromTpById}
      />
      <TourOffer
        // It sits where the messages and the photos without GPS appear, and on a
        // phone it would cover them. Whoever has those has already started.
        open={tourOffered && !drawing && !undo && !session?.drawingDraft && snack === null && noGpsPhotos.length === 0 && !openWindow.isOpen}
        locale={locale}
        onStart={() => startTour('auto')}
        onClose={dismissTourOffer}
      />
      <MessageSnackbar message={snack} place={drawing ? 'drawing' : photoSheet ? 'mapWithSheet' : 'map'} onClose={() => setSnack(null)} />
      {/* Delete-photo confirmation: clicking X on a row (either the photo list
          panel or the no-GPS tray) stores the photoId. The display name is
          resolved at render time from the current marker / tray entry so a
          rename made between X-click and confirm still surfaces the right label. */}
      {pendingDeletePhoto !== null && (
        <DeletePhotoDialog
          key={pendingDeletePhoto}
          photoId={pendingDeletePhoto}
          name={findPhoto(pendingDeletePhoto, markers, noGpsPhotos)?.filename ?? pendingDeletePhoto}
          findInEditor={findInEditor}
          onCancel={() => setPendingDeletePhoto(null)}
          onDelete={() => {
            void removePhoto(pendingDeletePhoto)
            setPendingDeletePhoto(null)
          }}
        />
      )}
    </PlaceFactsContext.Provider>
    </DisciplineProvider>
  );
}

export default App
