import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { MapProviderView } from './map/MapProviderView'
import type { MapProviderViewHandle } from './map/MapProviderView'
import { courseOverlays } from './map/courseOverlays'
// DropZone removed; map area acts as drop target
import {
  corridorConfig, type GroundMarker, labelHolders, measurableMarkers, type NoGpsPhoto, type PhotoMarker,
  resolveSetBreakName,
} from '@airq/shared-route-core'
import { type Discipline, getLabelsForDiscipline } from '@airq/shared-discipline'

import { Alert, Box, CircularProgress, Container, Typography } from '@mui/material'
import { ShellBar, TourOffer, watchPageReturn, type ShellLocale, type ShellStep } from '@airq/shared-shell'
import { findCompetition } from '@airq/competitions'
import { useTour } from './onboarding/useTour'
import { downloadBlob } from './utils/downloadBlob'
import { downloadKML } from './utils/exportKML'
import { kmlFileName, mapPrintFileName } from './utils/exportFileNames'
import { PrintContextLostError } from './utils/mapCapture'
import { canExportKml, createKmlExport } from './kmlExport/createKmlExport'
import { parseDisciplineFromSearch } from './utils/parseDiscipline'
import { buildEditorHref } from './utils/buildEditorHref'
import { saveFailureReporter, track } from '@airq/shared-usage'
import { SaveProjectDialog } from '@airq/shared-project-file/screens'
import { competitionTab, initStorage } from '@airq/shared-storage'
import { useMapStyle } from './hooks/useMapStyle'
import {
  getStyleForId,
  setProviderToken,
  subscribeToProvider,
  getProviderSnapshot,
  getMapboxAccessToken,
  type MapStyleId,
} from './config/mapProviders'
import { useI18n } from './contexts/I18nContext'
import { useCorridorSessionOPFS } from './hooks/useCorridorSessionOPFS'
import { AnswerSheetDialog } from './answerSheet/AnswerSheetDialog'
import { useCourseMatches } from './courseMatches/useCourseMatches'
import { classifyFiles } from './fileDrop/classifyFiles'
import { useFileDrop } from './fileDrop/useFileDrop'
import { useGroundMarkerProps } from './markers/useGroundMarkerProps'
import { useMarkerEdits } from './markers/useMarkerEdits'
import { usePhotoImport } from './photoImport/usePhotoImport'
import { useRouteImport } from './routeImport/useRouteImport'
import { useLeaving, type LeaveTarget } from './session/useLeaving'
import { useSaveEverything } from './session/useSaveEverything'
import { useSaveStatus } from './session/useSaveStatus'
import { MapTools } from './components/MapTools'
import { ImportProgressBar } from './components/ImportProgressBar'
import { MessageSnackbar, type AppMessage } from './components/MessageSnackbar'
import { RouteMessages } from './components/RouteMessages'
import { NoGpsTray } from './components/NoGpsTray'
import { SaveFailedAlert } from './components/SaveStatus'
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

function App() {
  const { t, locale, setLocale } = useI18n()
  // Keep document title in sync with current language
  useEffect(() => {
    try { document.title = `${t('app.title')} · AirQ` } catch {}
  }, [t])
  // Both provider tokens live in the shared `mapProviders.ts` module. We
  // don't mirror them into React state because the style resolver and the
  // `<MapProviderView>` token prop both read from that module directly —
  // keeping React state would introduce an extra render where `mapStyle`
  // and `mapboxAccessToken` could diverge.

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

  // Shown in the bar and used in the names of exported files; see the effect
  // below the session hook that reads it.
  const [competitionName, setCompetitionName] = useState<string | null>(null)

  // Fetch the Mapy.cz token from Electron config if running in desktop app,
  // falling back to the Vite env var in the browser build. It is pushed into
  // the shared mapProviders module so the MapStyleSelector only offers styles
  // the user can actually render. The Mapbox token is already there: it decides
  // the map library, so it is read before the first render (config/prepareMap.ts).
  useEffect(() => {
    // Vite replaces `import.meta.env.VITE_*` statically at build time — only
    // when the access is plain dot-form. Optional chaining / `(… as any)`
    // casts defeat that static analysis and leave literal `VITE_MAPY_TOKEN`
    // string lookups in the bundle, which of course return undefined at
    // runtime. Keep this direct.
    const envMapbox = import.meta.env.VITE_MAPBOX_TOKEN || null
    const envMapy = import.meta.env.VITE_MAPYCZ_TOKEN || null
    // Dev-only diagnostic: did Vite actually inline the env vars? (Log-free
    // in production to avoid leaking even 4-char token prefixes to DevTools.)
    if (import.meta.env.DEV) {
      const mask = (v: unknown) => typeof v === 'string' && v.length > 4 ? `${v.slice(0, 4)}…(${v.length})` : (v ? 'set' : 'missing')
      const env = import.meta.env as Record<string, unknown>
      const detected = Object.keys(env).filter(k => k.startsWith('VITE_MAP'))
      console.info('[map tokens] VITE_MAPBOX_TOKEN:', mask(envMapbox), 'VITE_MAPYCZ_TOKEN:', mask(envMapy), 'detected keys:', detected)
    }
    const electronAPI = window.electronAPI
    if (electronAPI?.getConfig) {
      electronAPI.getConfig('mapyToken').then((token: string | undefined) => {
        setProviderToken('mapy', token || envMapy)
      }).catch((err: unknown) => {
        console.warn('[map tokens] getConfig("mapyToken") failed, falling back to env:', err)
        setProviderToken('mapy', envMapy)
      })
    } else {
      setProviderToken('mapy', envMapy)
    }
  }, [])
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
    setUse1NmAfterSp,
    setComputedData,
    commitRoute,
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

  // Read the competition's name from the list. It used to be read through Electron
  // only, so on the web it was missing in the header, in the exported KML and in
  // the names of printed files (2026-12-28).
  useEffect(() => {
    if (!competitionId) return
    let cancelled = false
    const readName = async (): Promise<string | undefined> => {
      const desktop = window.electronAPI?.competitions
      if (desktop) return (await desktop.list())?.competitions?.find((c) => c.id === competitionId)?.name
      // Read only: repairing a damaged list is up to the start page.
      const opened = await initStorage()
      const { root } = await opened.init()
      return (await findCompetition(opened, root, competitionId))?.name
    }
    // Reads can overlap when the user switches windows quickly; the last one started wins.
    let latest = 0
    const refresh = () => {
      const run = ++latest
      readName()
        .then((name) => { if (name && !cancelled && run === latest) setCompetitionName(name) })
        .catch((err: unknown) => console.warn('[competition] name not available:', err))
    }
    refresh()
    // It can be renamed or deleted on the start page while the map stays open.
    const stopWatching = watchPageReturn(() => {
      refresh()
      void closeIfDeleted()
    })
    return () => { cancelled = true; stopWatching() }
    // `storage` is not used here, only waited for: when the storage did not open at
    // first and a retry has opened it, the name can be read as well.
  }, [competitionId, storage, closeIfDeleted])

  const { saveStatus, saveFailed } = useSaveStatus({ saveStatus: sessionSaveStatus, saveFailed: sessionSaveFailed })
  // Map-style selector — the hook resolves the user's persisted preference
  // against the currently-available styles (tokens can arrive async). The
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
  // The user's own choice. The hook also changes the style by itself (an old id,
  // a key that arrives late), which must not count as one.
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
  const resolvedStyle = useMemo(() => getStyleForId(mapStyleId), [mapStyleId, tokenVersion])
  // Whether a sample competition is bundled (local demo builds only).
  const [sampleAvailable, setSampleAvailable] = useState(false)
  useEffect(() => {
    let cancelled = false
    const api = (window as { electronAPI?: { sample?: { manifest?: () => Promise<{ available?: boolean }> } } }).electronAPI?.sample
    api?.manifest?.().then(m => { if (!cancelled) setSampleAvailable(!!m?.available) }).catch(() => {})
    return () => { cancelled = true }
  }, [])
  const mapRef = useRef<MapProviderViewHandle | null>(null)
  const markers = session?.markers ?? EMPTY_MARKERS
  // One reference for every no-GPS consumer below (preview lookup, provisional
  // pruning, the tray and the panel) so they don't each re-derive an array.
  const noGpsPhotos = session?.noGpsPhotos ?? EMPTY_NO_GPS
  // Phase 13 — the active photo marker (its map popup is open). Lifted here
  // from MapProviderView so both the map (marker glow) and the right-side
  // PhotoListPanel (row highlight) read one source of truth. `null` = none.
  const [activePhotoMarkerId, setActivePhotoMarkerId] = useState<string | null>(null)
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
  const effectiveDiscipline: Discipline = (urlDiscipline || session?.discipline || 'rally')
  // Precision discipline labels photos numerically (1..20) per FAI rules;
  // rally / web / legacy stays on letters (A..T). Mirrors photo-helper.
  const availableLabels = useMemo(() => getLabelsForDiscipline(effectiveDiscipline), [effectiveDiscipline])
  const effectiveConfig = useMemo(
    () => corridorConfig(effectiveDiscipline, use1NmAfterSp),
    [effectiveDiscipline, use1NmAfterSp],
  )

  const {
    course,
    markerMatchById,
    markerDistanceNmById,
    markerFromTpById,
    groundMarkerDistanceNmById,
    groundMarkerFromTpById,
  } = useCourseMatches({ session, markers, groundMarkers, config: effectiveConfig })
  const routeWaypoints = course.waypoints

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
    const api = (window as any)?.electronAPI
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

  const {
    importRoute, whenRouteImported, routeLoading, routeNotice, setRouteNotice, courseWarnings, dismissWarnings,
  } = useRouteImport({
    geojson: session?.geojson,
    discipline: effectiveDiscipline,
    use1NmAfterSp,
    config: effectiveConfig,
    commitRoute,
    setComputedData,
    rememberSourceDir,
  })
  const { importProgress, importPhotos, whenPhotosImported } = usePhotoImport({
    storage, photosDir, getExistingContentHashes, commitImportedPhotos, showMessage: setSnack,
  })

  const saveEverything = useSaveEverything({
    storage, competitionDir, closeIfDeleted, flushSession, getLiveSession, hasUnsavedSession, discipline: effectiveDiscipline,
  })

  // Another tab takes this competition over (competitionTab.ts, 2026-12-29). Running
  // imports are waited for as well: what they bring is in no file yet.
  const finishAndSave = useCallback(async () => {
    await whenRouteImported()
    await whenPhotosImported()
    return saveEverything()
  }, [whenRouteImported, whenPhotosImported, saveEverything])
  useEffect(() => competitionTab.onHandOver(finishAndSave), [finishAndSave])
  /** The dialog for saving the competition to a file is open. */
  const [savingToFile, setSavingToFile] = useState(false)

  /** Open the menu or the editor, without any further saving. */
  const navigateTo = useCallback((target: LeaveTarget) => {
    const live = getLiveSession()
    // Null when the stored map could not be opened: then there is nothing to count.
    if (live) reportMapLeft(target, live)
    const api = window.electronAPI
    if (target === 'home') {
      if (api?.goHome) api.goHome()
      else window.location.href = '/'
      return
    }
    if (!competitionId) return
    if (api?.navigateToApp) {
      api.navigateToApp('photo-helper', competitionId)
    } else {
      // Browser fallback (no Electron shell). We must stamp `discipline`
      // ourselves: the desktop path gets it from main.js' 'navigate-to-app',
      // which reads it out of the competitions index, but the web build has no
      // launcher in between. Without it the editor booted with no ?discipline=
      // and silently defaulted to rally, so a precision competition printed
      // letter labels and a spurious second answer sheet. `effectiveDiscipline`
      // (URL -> persisted session -> rally) is the exact value this app is
      // rendering with, so the two apps can never disagree.
      window.location.href = buildEditorHref(competitionId, effectiveDiscipline)
    }
  }, [competitionId, effectiveDiscipline, getLiveSession])

  const { leavingTo, leaveFor, unsavedChoices, leavesUnsaved } = useLeaving({ saveEverything, navigateTo })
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
      flushPendingMapPicks().catch((err: unknown) => {
        console.error('[mapPicks] flush while leaving failed:', err)
      })
    }
    window.addEventListener('pagehide', onPageHide)
    return () => window.removeEventListener('pagehide', onPageHide)
  }, [flushSessionOnUnload])

  // Let the browser ask before a tab with unsaved work is closed or reloaded.
  // Not in the desktop app: Electron shows no question there, it silently refuses
  // to close the window. Registered only while something may be unsaved, because a
  // permanent listener keeps some browsers from caching the page.
  useEffect(() => {
    if (window.electronAPI?.isElectron || (saveStatus !== 'saving' && saveStatus !== 'failed')) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // A selection that is merely debounced does not ask: `pagehide` writes it.
      const picksFailed = ['failed', 'retrying'].includes(getMapPicksSaveState())
      if ((hasUnsavedSession() || picksFailed) && !leavesUnsaved()) e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [saveStatus, hasUnsavedSession, leavesUnsaved])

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
  } = useMarkerEdits(persistMarkers)
  const groundMarkerProps = useGroundMarkerProps(groundMarkers, persistGroundMarkers)

  // Set/clear the set1↔set2 break from the panel's "Set 2 starts at" selector.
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

  const { tourOffered, dismissTourOffer, startTour } = useTour()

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
  const handlePhotoListMarkerClick = useCallback((markerId: string) => {
    mapRef.current?.flyToPhotoMarker(markerId)
  }, [])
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
  } = useProvisionalPlacement({ noGpsPhotos, placeNoGpsPhoto, mapRef, showMessage: setSnack })

  /** Route a drop or a file selection to the route and photo imports. */
  const importFiles = useCallback(async (files: File[]): Promise<void> => {
    // Until the stored session is open there is nothing to import into. The route
    // import would be refused and blame a full disk; the "Loading…" message is on
    // screen instead. The callers have already kept the browser from opening the
    // dropped file in place of the app.
    if (isLoading) return
    const { kml, image } = classifyFiles(files)
    // Mixed batches: parse the KML and import photos in parallel. Neither
    // path blocks the other (ADR-021 implicit routing).
    const tasks: Promise<unknown>[] = []
    if (kml.length) tasks.push(importRoute(kml))
    if (image.length) tasks.push(importPhotos(image))
    await Promise.all(tasks)
  }, [isLoading, importRoute, importPhotos])
  const { isDragOver, dropHandlers } = useFileDrop({ disabled: isLoading, onFiles: importFiles })

  // Load the bundled sample competition (local demo builds) through the normal
  // import pipeline: read each bundled file via Electron, rebuild File objects,
  // and route KML → importRoute, images → importPhotos (same as a manual drop).
  // Returns true only if the sample actually imported — the auto-import effect
  // uses this to decide whether to consume the `.sample-pending` marker, so a
  // failed/early-returned import is retried on the next open instead of being
  // permanently cleared.
  const loadSample = useCallback(async (): Promise<boolean> => {
    const electronAPI = window.electronAPI as undefined | {
      sample?: {
        manifest?: () => Promise<{ available?: boolean; label?: string; files?: { name: string; type: string }[] }>
        readFile?: (name: string) => Promise<string>
      }
      competitions?: { rename?: (id: string, name: string) => Promise<unknown> }
    }
    const api = electronAPI?.sample
    if (!api?.manifest || !api?.readFile) return false
    try {
      const manifest = await api.manifest()
      if (!manifest?.available || !manifest.files?.length) return false
      const files: File[] = []
      for (const f of manifest.files) {
        const b64 = await api.readFile(f.name)
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
        files.push(new File([bytes], f.name, { type: f.type }))
      }
      const { kml, image } = classifyFiles(files)
      const [routeLoaded] = await Promise.all([
        kml.length > 0 ? importRoute(kml) : true,
        importPhotos(image),
      ])
      // Auto-pick the imported sample photos as TRACK photos so the demo is
      // complete end to end: the picks cross the handoff and the Photo Editor
      // shows them (otherwise the editor stays empty — feedback). Only flags
      // un-categorised GPS markers (the freshly-imported sample); operates on the
      // latest markers via the updater, not the closure snapshot.
      let flaggedMarkers: typeof markers = []
      const sessionSaved = await persistMarkers((prev) => {
        const next = prev.map(m => (m.photoId && !m.flag) ? { ...m, flag: 'pick-track' as const } : m)
        flaggedMarkers = next
        return next
      })
      // The imports report their own failures instead of throwing. Without this
      // check the sample would count as loaded and never be retried.
      if (!routeLoaded || !sessionSaved) throw new Error('The sample was not stored')
      // Write ALL picks to the handoff file synchronously and flush, rather than
      // waiting for the debounced [markers] effect. Without this, opening the
      // editor right after import races the 300ms debounce and lands on a
      // partial/empty map-picks.json — the "editor shows only one photo" bug.
      if (storage && competitionDir) {
        scheduleWriteMarkers(storage, competitionDir, flaggedMarkers, {
          waypoints: course.waypoints,
          breakWaypointName: resolveSetBreakName(effectiveDiscipline, session?.setBreakWaypointName),
          trackMatchById: course.match(measurableMarkers(flaggedMarkers)),
        })
        await flushPendingMapPicks()
      }
      // Mark the competition as a sample/VZOR so it's clearly a demo, not a real
      // competition. Renames the competition + refreshes the header chip.
      const sampleName = t('app.sampleName', { label: manifest.label || 'Plasy Blue' })
      if (electronAPI?.competitions?.rename && competitionId) {
        await electronAPI.competitions.rename(competitionId, sampleName)
        setCompetitionName(sampleName)
      }
      return true
    } catch (err) {
      console.error('[sample] load failed:', err)
      setSnack({ severity: 'error', text: t('app.loadSampleFailed') })
      return false
    }
  }, [importRoute, importPhotos, persistMarkers, t, competitionId, storage, competitionDir, course, effectiveDiscipline, session?.setBreakWaypointName])

  // Auto-import the bundled sample into the preloaded "VZOR – Plasy Blue"
  // competition the first time it's opened (main.js marks it `.sample-pending`).
  // Runs once when the competition storage is ready.
  const sampleAutoImportRef = useRef(false)
  useEffect(() => {
    if (sampleAutoImportRef.current) return
    if (!competitionId || !storage || !competitionDir) return
    const api = (window as { electronAPI?: { sample?: {
      isPending?: (id: string) => Promise<boolean>
      clearPending?: (id: string) => Promise<void>
    } } }).electronAPI?.sample
    if (!api?.isPending) return
    sampleAutoImportRef.current = true
    void (async () => {
      try {
        if (!(await api.isPending!(competitionId))) return
        // Only consume the pending marker if the import actually succeeded —
        // otherwise leave it so the next open retries (loadSample swallows its
        // own errors and resolves either way).
        // The guard stays set: this effect also runs when the route changes, so
        // re-arming it here would import again and again while saving fails.
        if (await loadSample()) await api.clearPending?.(competitionId)
      } catch (e) {
        console.warn('[sample] auto-import failed:', e)
        sampleAutoImportRef.current = false
      }
    })()
  }, [competitionId, storage, competitionDir, loadSample])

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
          effectiveDiscipline === 'precision' ? null : session?.rightSegments,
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
      const api = (window as any)?.electronAPI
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

  const handlePrintMap = useCallback(async () => {
    if (!mapRef.current) return
    try {
      const { blob, warnings } = await mapRef.current.captureForPrint()
      const electronAPI = window.electronAPI

      const printFileName = mapPrintFileName(competitionName, new Date())

      if (electronAPI?.saveMapImage) {
        // Electron: save via native dialog. Raw bytes over structured-clone
        // IPC — the previous FileReader→base64 path inflated the payload by
        // 33% and materialized a giant string, tripping the main-process
        // size cap on high-DPI machines ("Image data too large").
        const imageData = new Uint8Array(await blob.arrayBuffer())
        // Round-5: chosen folder is no longer auto-promoted to workingDir.
        await electronAPI.saveMapImage(imageData, importedKmlDir || undefined, printFileName)
      } else {
        downloadBlob(blob, printFileName)
      }

      reportExport('map_print', 'ok')
      // Surface non-fatal warnings (e.g. ground markers rendered as fallback diamonds
      // because their SVG failed to load). On a competition map this matters.
      if (warnings.length) {
        alert(`${t('app.printMap')}:\n\n${warnings.join('\n')}`)
      }
    } catch (err) {
      console.error('Map print failed:', err)
      reportExport('map_print', 'failed')
      alert(err instanceof PrintContextLostError ? t('errors.printContextLost')
        : err instanceof Error ? err.message : t('errors.printFailed'))
    }
  }, [t, importedKmlDir, competitionName])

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
    }, effectiveDiscipline),
    [session?.geojson, session?.leftSegments, session?.rightSegments, session?.gates, session?.points, session?.exactPoints, effectiveDiscipline],
  )

  return (
    <>
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100%' }}>
        <ShellBar
          current="map"
          // Without a name (still loading, or not in the list) a neutral word: null
          // would mean "no competition yet" and lock the steps.
          competition={competitionId
            ? { name: competitionName ?? t('app.unnamedCompetition'), discipline: effectiveDiscipline }
            : null}
          onNavigate={handleNavigate}
          leavingTo={leavingTo}
          saveStatus={saveStatus}
          locale={locale}
          onLocaleChange={handleLocaleChange}
          onHelp={() => startTour('manual')}
          onSaveToFile={competitionId && storage ? () => setSavingToFile(true) : undefined}
        />
        <MapTools
          loading={isLoading}
          onFiles={importFiles}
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
          onPrintMap={session?.geojson ? handlePrintMap : undefined}
        />
        {saveFailed && (
          <SaveFailedAlert saving={saveStatus === 'saving'} onRetry={() => { void handleRetrySave() }} />
        )}
        <MapTokenNotice onSave={saveEverything} busy={importProgress !== null || routeLoading !== null} />
        <RouteMessages
          loading={routeLoading}
          notice={routeNotice}
          onCloseNotice={() => setRouteNotice(null)}
          warnings={courseWarnings}
          onCloseWarnings={dismissWarnings}
        />
        <Container disableGutters maxWidth={false} sx={{ flex: 1, minHeight: 0, width: '100vw', position: 'relative' }}>
          {importProgress && importProgress.total > 0 && <ImportProgressBar progress={importProgress} />}
          <Box
            sx={{ height: '100%', width: '100vw', position: 'relative' }}
            {...dropHandlers}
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
            <MapProviderView
              ref={mapRef as any}
              mapStyle={resolvedStyle}
              // Pull the Mapbox token from the same module-scoped store the
              // style resolver reads, not from React state — otherwise the
              // token prop can lag one render behind `resolvedStyle` when a
              // `mapbox://` URL resolves in the same batch the token arrived.
              mapboxAccessToken={getMapboxAccessToken()}
              geojsonOverlays={geojsonOverlays}
              markers={markers}
              activeMarkerId={activeMarkerId}
              usedLabels={usedLabels}
              availableLabels={availableLabels}
              markerDistanceNmById={markerDistanceNmById}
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
              onActivePhotoMarkerChange={setActivePhotoMarkerId}
              onPhotoPreview={handleOpenPhotoPreview}
              onCompareVariants={handleCompareVariants}
              provisionalPlacement={provisionalPlacement}
              onProvisionalDrag={handleProvisionalDrag}
              onProvisionalCommit={handleProvisionalCommit}
              onProvisionalCancel={handleProvisionalCancel}
            />
            {/* Phase 6 — no-GPS tray, pinned to bottom-left of the map. */}
            <NoGpsTray
              photos={noGpsPhotos}
              open={session?.noGpsTrayOpen ?? true}
              onToggleOpen={() => { void persistNoGpsTrayOpen(!(session?.noGpsTrayOpen ?? true)) }}
              storage={storage}
              photosDir={photosDir}
              onPhotoDelete={handleRequestDeletePhoto}
              onPreview={handleOpenPhotoPreview}
            />
            {/* Phase 7 — right-side photo list panel. Auto-hides when there
                are no imported photos (KML-only sessions look unchanged). */}
            <PhotoListPanel
              markers={markers}
              noGpsPhotos={noGpsPhotos}
              storage={storage}
              photosDir={photosDir}
              onMarkerClick={handlePhotoListMarkerClick}
              activePhotoId={activePhotoId}
              onPhotoSetFlag={handlePhotoSetFlag}
              onNoGpsPhotoClick={handleNoGpsPhotoClick}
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
              // "Set 2 starts at" selector — the sole way to set the break.
              // Omitted for precision so the selector is hidden.
              onSetBreakChange={effectiveDiscipline === 'precision' ? undefined : handleSetBreakChange}
            />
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
      <AnswerSheetDialog
        open={isAnswerSheetOpen}
        onClose={() => setAnswerSheetOpen(false)}
        labels={availableLabels}
        labelToMarker={labelToMarker}
        markerDistanceNmById={markerDistanceNmById}
        markerFromTpById={markerFromTpById}
        groundMarkers={groundMarkers}
        groundMarkerDistanceNmById={groundMarkerDistanceNmById}
        groundMarkerFromTpById={groundMarkerFromTpById}
      />
      <TourOffer
        // It sits where the messages and the photos without GPS appear, and on a
        // phone it would cover them. Whoever has those has already started.
        open={tourOffered && snack === null && noGpsPhotos.length === 0}
        locale={locale}
        onStart={() => startTour('auto')}
        onClose={dismissTourOffer}
      />
      <MessageSnackbar message={snack} onClose={() => setSnack(null)} />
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
    </>
  );
}

export default App
