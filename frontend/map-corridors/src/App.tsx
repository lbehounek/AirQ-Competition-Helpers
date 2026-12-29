import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { MapProviderView } from './map/MapProviderView'
import type { MapProviderViewHandle, Overlay } from './map/MapProviderView'
// DropZone removed; map area acts as drop target
import type { GeoJSON } from 'geojson'
// import { buildBufferedCorridor } from './corridors/bufferCorridor'
import { DISCIPLINE_CONFIGS } from './corridors/preciseCorridor'
import type { Discipline } from './corridors/preciseCorridor'
import { courseWarningText, type CourseWarning } from './corridors/courseWarnings'

import { Box, Button, Checkbox, Container, FormControlLabel, Typography, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Table, TableHead, TableRow, TableCell, TableBody, IconButton, Tooltip, Alert, Snackbar, LinearProgress, CircularProgress } from '@mui/material'
import { Assignment, Category, Download, FolderOpen, Place, Print, UploadFile } from '@mui/icons-material'
import { ShellBar, TourOffer, watchPageReturn, type ShellLocale, type ShellStep } from '@airq/shared-shell'
import { findCompetition } from '@airq/competitions'
import { startMapCorridorsTour, scheduleAutoStartTour, markTourSeen } from './onboarding/mapCorridorsTour'
import { downloadKML } from './utils/exportKML'
import { appendFeaturesToKML } from './utils/kmlMerge'
import { rasterizeGroundMarkerSet } from './utils/groundMarkerPng'
import { parseDisciplineFromSearch } from './utils/parseDiscipline'
import { buildEditorHref } from './utils/buildEditorHref'
import { countBucket, saveFailureReporter, track, type TourStart } from '@airq/shared-usage'
import { competitionTab, initStorage, slugifyForFilename, type StorageInterface, type DirectoryHandle } from '@airq/shared-storage'
import { MapStyleSelector } from './components/MapStyleSelector'
import { TOOL_BUTTON, toolButtonSx } from './components/toolButton'
import { GROUND_MARKER_ICON } from './components/GroundMarkerIcons'
import { useMapStyle } from './hooks/useMapStyle'
import {
  getStyleForId,
  setProviderToken,
  subscribeToProvider,
  getProviderSnapshot,
  getMapboxAccessToken,
  type MapStyleId,
} from './config/mapProviders'
import { calculateDistance } from './corridors/segments'
import { matchPointsToCorridors as matchPointsToCorridorsPure, legKey } from './corridors/matchPoints'
import { measurableMarkers } from './corridors/measurableMarkers'
import { matchPointsIncremental } from './corridors/markerMatchCache'
import { extractStartName, extractEndName } from './corridors/extractStartName'
import { buildRouteWaypoints } from './corridors/buildRouteWaypoints'
import { useI18n } from './contexts/I18nContext'
import { useCorridorSessionOPFS, type SaveStatus } from './hooks/useCorridorSessionOPFS'
import type { PhotoFlag, PhotoLabel, GroundMarker, GroundMarkerType, GroundMarkerCallbacks } from './types/markers'
import { DEFAULT_GROUND_MARKER_TYPE, getLabelsForDiscipline, buildPhotoMarkerKmlName, noGpsPhotoDisplayName, photoMarkerDisplayName } from './types/markers'
import { importPhotosInChunks } from './photoImport/importPhotosInChunks'
import { createImportQueue } from './photoImport/importQueue'
import type { ImportFailureReason, ImportFailure, ImportedPhoto } from './photoImport/types'
import { computeRoute, prepareRoute, type RouteFailureReason } from './routeImport/prepareRoute'
import { NoGpsTray } from './components/NoGpsTray'
import { SaveFailedAlert } from './components/SaveStatus'
import { SessionLoadErrorDialog } from './components/SessionLoadErrorDialog'
import { LeaveUnsavedDialog } from './components/LeaveUnsavedDialog'
import { PhotoListPanel } from './components/PhotoListPanel'
import { PhotoCompareModal } from './components/PhotoCompareModal'
import { PhotoPreviewModal } from './components/PhotoPreviewModal'
import { resolveVariantFlags } from './photoVariants/resolveVariantFlags'
import { resolveActivePhotoId } from './activePhoto/activePhoto'
import { isProvisionalValid, type ProvisionalPlacement } from './provisionalPlacement/provisionalPlacement'
import { isMarkerVisibleOnMap } from './map/photoLayers/markerVisibility'
import type { NoGpsPhoto, PhotoMarker } from './types/markers'
import {
  buildMapPicks,
  flushPendingMapPicks,
  getMapPicksSaveState,
  scheduleWriteMapPicks,
  subscribeMapPicksSaveState,
} from './handoff/mapPicksWriter'
import { resolveSetBreakName } from './setSplit/partitionPicksBySet'
import { useEditorPicksSync } from './hooks/useEditorPicksSync'
import { useSerialQueue } from './hooks/useSerialQueue'
import {
  reportExport,
  reportGroundSign,
  reportLeaveChoice,
  reportLoadChoice,
  reportMapLeft,
  reportMapStyle,
  reportMarkerAdded,
  reportPhotoFlagged,
  reportPhotoImport,
  reportRouteImported,
  reportRouteRefused,
} from './usageReports'

// File-type routing for the dropzone. KML/GPX → existing corridor
// parser, JPEG/PNG → photo import pipeline (Phase 3 of photo-map-culling,
// ADR-021 — implicit routing, no mode toggle). Anything else lands in
// `unsupported` so the caller can surface a name-bearing toast.
// Shared stand-ins for "the session has none of these yet". `?? []` used to mint
// a fresh array on every App render, which changed the props of the memoized
// map view and photo panel (and every memo keyed on them) for a session that
// simply has no photos. The session's own arrays are already `readonly`.
const EMPTY_MARKERS: readonly PhotoMarker[] = []
const EMPTY_GROUND_MARKERS: readonly GroundMarker[] = []
const EMPTY_NO_GPS: readonly NoGpsPhoto[] = []

const SUPPORTED_KML_EXT_RX = /\.(kml|gpx)$/i
const SUPPORTED_IMAGE_EXT_RX = /\.(jpe?g|png)$/i

function classifyDroppedFiles(files: File[]): {
  kml: File[]
  image: File[]
  unsupported: File[]
} {
  const kml: File[] = []
  const image: File[] = []
  const unsupported: File[] = []
  for (const f of files) {
    if (SUPPORTED_KML_EXT_RX.test(f.name)) {
      kml.push(f)
    } else if (SUPPORTED_IMAGE_EXT_RX.test(f.name) || f.type === 'image/jpeg' || f.type === 'image/png') {
      image.push(f)
    } else {
      unsupported.push(f)
    }
  }
  return { kml, image, unsupported }
}

// Pick the dominant failure category for the result snackbar.
// HEIC complaints come first because that's the only "you need to do
// something different" failure — corrupt and storage are operational.
function summarizeFailures(
  failed: ImportFailure[],
  t: (key: string, params?: Record<string, string | number>) => string,
): { severity: 'error'; text: string } {
  const counts: Record<ImportFailureReason, number> = {
    heic: 0, corrupt: 0, unsupported: 0, storage: 0, read: 0,
  }
  for (const f of failed) counts[f.reason]++

  if (counts.heic > 0) {
    return {
      severity: 'error',
      text: counts.heic === 1
        ? t('photo.import.failureHeicOne')
        : t('photo.import.failureHeic', { count: counts.heic }),
    }
  }
  if (counts.storage > 0) {
    return {
      severity: 'error',
      text: counts.storage === 1
        ? t('photo.import.failureStorageOne')
        : t('photo.import.failureStorage', { count: counts.storage }),
    }
  }
  // Ranked above "corrupt": an unreadable file is worth retrying (the card was
  // pulled, the file moved), whereas a corrupt one never will be. Reporting it
  // at all is the point — these used to land silently in the no-GPS tray.
  if (counts.read > 0) {
    return {
      severity: 'error',
      text: counts.read === 1
        ? t('photo.import.failureReadOne')
        : t('photo.import.failureRead', { count: counts.read }),
    }
  }
  return {
    severity: 'error',
    text: counts.corrupt === 1
      ? t('photo.import.failureCorruptOne')
      : t('photo.import.failureCorrupt', { count: counts.corrupt }),
  }
}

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

  // Fetch Mapbox + Mapy.cz tokens from Electron config if running in desktop app,
  // falling back to Vite env vars in the browser build. Tokens are pushed into
  // the shared mapProviders module so the MapStyleSelector only offers styles
  // the user can actually render.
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
      electronAPI.getConfig('mapboxToken').then((token: string | undefined) => {
        setProviderToken('mapbox', token || envMapbox)
      }).catch((err: unknown) => {
        console.warn('[map tokens] getConfig("mapboxToken") failed, falling back to env:', err)
        setProviderToken('mapbox', envMapbox)
      })
      electronAPI.getConfig('mapyToken').then((token: string | undefined) => {
        setProviderToken('mapy', token || envMapy)
      }).catch((err: unknown) => {
        console.warn('[map tokens] getConfig("mapyToken") failed, falling back to env:', err)
        setProviderToken('mapy', envMapy)
      })
    } else {
      setProviderToken('mapbox', envMapbox)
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
    renamePhoto,
    setUse1NmAfterSp,
    setComputedData,
    commitRoute,
    loadOriginalKmlText,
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

  // An edit is saved once BOTH files are: session.json and map-picks.json, the
  // photo selection the editor opens with. The user sees one status for the two.
  const picksSaveState = useSyncExternalStore(subscribeMapPicksSaveState, getMapPicksSaveState, getMapPicksSaveState)
  const saveFailed = sessionSaveFailed || picksSaveState === 'failed' || picksSaveState === 'retrying'
  const saveStatus: SaveStatus =
    sessionSaveStatus === 'saving' || picksSaveState === 'retrying' ? 'saving'
      : sessionSaveStatus === 'failed' || picksSaveState === 'failed' ? 'failed'
        // Not while `idle`: opening a competition rewrites the selection too, which
        // is no edit of the user and worth showing only when it fails.
        : sessionSaveStatus === 'saved' && picksSaveState === 'pending' ? 'saving'
          : sessionSaveStatus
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
  const [isDragOver, setIsDragOver] = useState(false)
  // Whether a sample competition is bundled (local demo builds only).
  const [sampleAvailable, setSampleAvailable] = useState(false)
  useEffect(() => {
    let cancelled = false
    const api = (window as { electronAPI?: { sample?: { manifest?: () => Promise<{ available?: boolean }> } } }).electronAPI?.sample
    api?.manifest?.().then(m => { if (!cancelled) setSampleAvailable(!!m?.available) }).catch(() => {})
    return () => { cancelled = true }
  }, [])
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const mapRef = useRef<MapProviderViewHandle | null>(null)
  const markers = session?.markers ?? EMPTY_MARKERS
  // One reference for every no-GPS consumer below (preview lookup, provisional
  // pruning, the tray and the panel) so they don't each re-derive an array.
  const noGpsPhotos = session?.noGpsPhotos ?? EMPTY_NO_GPS
  const [activeMarkerId, setActiveMarkerId] = useState<string | null>(null)
  // Phase 13 — the active photo marker (its map popup is open). Lifted here
  // from MapProviderView so both the map (marker glow) and the right-side
  // PhotoListPanel (row highlight) read one source of truth. `null` = none.
  const [activePhotoMarkerId, setActivePhotoMarkerId] = useState<string | null>(null)
  // Phase 14 — provisional placement of a no-GPS photo. Clicking a no-GPS row
  // drops a draggable pin at the map center; the photo stays in "Bez GPS"
  // until the user commits a category in the popup. `null` = no placement in
  // progress.
  const [provisionalPlacement, setProvisionalPlacement] = useState<ProvisionalPlacement | null>(null)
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
  const answerSheetRef = useRef<HTMLDivElement | null>(null)
  const usedLabels = useMemo(() => {
    const set = new Set<PhotoLabel>()
    for (const m of markers) if (m.label) set.add(m.label)
    return Array.from(set)
  }, [markers])

  // Ground markers state
  const groundMarkers: readonly GroundMarker[] = session?.groundMarkers ?? EMPTY_GROUND_MARKERS
  const [activeGroundMarkerId, setActiveGroundMarkerId] = useState<string | null>(null)
  const labelToMarker = useMemo(() => {
    const mp = new Map<PhotoLabel, typeof markers[number]>()
    for (const m of markers) if (m.label) mp.set(m.label, m)
    return mp
  }, [markers])

  // Avoid infinite recompute loops by memoizing last compute signature
  const lastComputeSigRef = useRef<{ geojson: GeoJSON; discipline: Discipline; use1NmAfterSp: boolean } | null>(null)

  // Rally-only toggle: start the corridor 1 NM after SP instead of the 5 NM default.
  // Precision disciplines ignore this flag — the value came back in user feedback
  // 2026-04-18 and is persisted per-competition via `session.use1NmAfterSp`.
  const use1NmAfterSp = !!session?.use1NmAfterSp
  const effectiveDiscipline: Discipline = (urlDiscipline || session?.discipline || 'rally')
  // Precision discipline labels photos numerically (1..20) per FAI rules;
  // rally / web / legacy stays on letters (A..T). Mirrors photo-helper.
  const availableLabels = useMemo(() => getLabelsForDiscipline(effectiveDiscipline), [effectiveDiscipline])
  const effectiveConfig = useMemo(() => {
    const base = DISCIPLINE_CONFIGS[effectiveDiscipline]
    if (effectiveDiscipline === 'rally' && use1NmAfterSp) {
      return { ...base, spAfterNm: 1.0 }
    }
    return base
  }, [effectiveDiscipline, use1NmAfterSp])

  // Precompute corridor polygons and start TP coordinates
  const corridorPolygons = useMemo(() => {
    type Ring = [number, number][]
    const res: Array<{ name: string; ring: Ring; bbox: [number, number, number, number]; startName: string; startCoord?: [number, number] } > = []
    const left = (session?.leftSegments && (session.leftSegments as any).features) ? (session.leftSegments as any).features : []
    const right = (session?.rightSegments && (session.rightSegments as any).features) ? (session.rightSegments as any).features : []
    const byName: Record<string, { left?: Ring; right?: Ring }> = {}
    for (const f of left) {
      const name = f.properties?.segment
      if (!name) continue
      byName[name] = byName[name] || {}
      byName[name].left = f.geometry?.coordinates as Ring
    }
    for (const f of right) {
      const name = f.properties?.segment
      if (!name) continue
      byName[name] = byName[name] || {}
      byName[name].right = f.geometry?.coordinates as Ring
    }
    // Build lookup of exact point coords by name (SP, TP n)
    const exactLookup: Record<string, [number, number]> = {}
    if (session?.exactPoints && (session.exactPoints as any).features) {
      for (const f of (session.exactPoints as any).features) {
        const role = f.properties?.role
        const nm = f.properties?.name
        if (role === 'exact' && nm && Array.isArray(f.geometry?.coordinates)) {
          const [lng, lat] = f.geometry.coordinates
          exactLookup[nm] = [lng, lat]
        }
      }
    }
    for (const name of Object.keys(byName)) {
      const pair = byName[name]
      if (!pair.left || !pair.right || pair.left.length < 2 || pair.right.length < 2) continue
      // normalize to 2D positions [lng, lat]
      const left2D: [number, number][] = (pair.left as any[]).map((c: any) => [Number(c[0]), Number(c[1])] as [number, number])
      const right2D: [number, number][] = (pair.right as any[]).map((c: any) => [Number(c[0]), Number(c[1])] as [number, number])
      let ring: Ring = [...left2D, ...right2D.slice().reverse()]
      // close ring after 2D normalization
      if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) {
        ring.push([ring[0][0], ring[0][1]])
      }
      // ensure minimum valid ring size
      if (ring.length < 4) continue
      // bbox
      let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity
      for (const [lng, lat] of ring) {
        if (lng < minLng) minLng = lng
        if (lat < minLat) minLat = lat
        if (lng > maxLng) maxLng = lng
        if (lat > maxLat) maxLat = lat
      }
      const startName = extractStartName(name)
      const startCoord = exactLookup[startName]
      res.push({ name, ring, bbox: [minLng, minLat, maxLng, maxLat], startName, startCoord })
    }
    return res
  }, [session?.leftSegments, session?.rightSegments, session?.exactPoints])

  // Ordered route waypoints (SP, TP1, TP2, …, TPn, FP). Used by the
  // matcher's leg-projection fallback (feedback 2026-05-03): when the
  // corridor between TPn and TPn+1 was dropped because the leg is a
  // dashed/scenic chain, photos in the gap need to be attributed to TPn
  // (the preceding TP of the leg they're actually on), not to the
  // geographically-closer TPn+1 startCoord of the NEXT corridor.
  // Helper extracted to `corridors/buildRouteWaypoints.ts` so the ordering
  // rule and the NaN-coord filter are unit-testable.
  const routeWaypoints = useMemo(() => buildRouteWaypoints(session?.exactPoints), [session?.exactPoints])

  // Set of legs already covered by a corridor, keyed `${from}→${to}`.
  // A TIE-BREAK PREFERENCE ONLY — never an exclusion. See the `CoveredLegKey`
  // doc-comment in corridors/matchPoints.ts for why the hard exclusion was
  // removed (it misattributed 6 of 18 photos by up to 25.9 km on the MZB 2026
  // rally) and why it must not come back. Built from the corridor names so a
  // future change to the naming template only needs to update the
  // `extractStartName`/`extractEndName` parsers.
  const coveredLegs = useMemo(() => {
    const set = new Set<string>()
    for (const c of corridorPolygons) {
      const from = extractStartName(c.name)
      const to = extractEndName(c.name)
      if (from && to) set.add(legKey(from, to))
    }
    return set
  }, [corridorPolygons])

  // Delegates to the pure helper in `corridors/matchPoints.ts` (unit-tested
  // there). Kept as a hook-level `useCallback` so the `useMemo`s below get a
  // stable reference.
  const matchPointsToCorridors = useCallback(
    (pts: ReadonlyArray<{ id: string; lng: number; lat: number }>) =>
      matchPointsToCorridorsPure(pts, corridorPolygons, routeWaypoints, coveredLegs),
    [corridorPolygons, routeWaypoints, coveredLegs],
  )

  // Incremental: only markers whose position changed since the last pass with
  // the same matcher hit turf, so a flag toggle / label / rename costs nothing
  // and a drag-end re-matches exactly one marker. Identical output to calling
  // the matcher directly — it is per-point. See corridors/markerMatchCache.ts.
  // The site key keeps this pass's cache separate from the ground-marker pass
  // below, which shares the very same `matchPointsToCorridors`.
  // Turning-point photographs are a correct/incorrect task, never measured —
  // see corridors/measurableMarkers.ts for the rule and why a printed distance
  // would leak the answer.
  const markersToMeasure = useMemo(() => measurableMarkers(markers), [markers])
  const markerCorridorMatchById = useMemo(
    () => matchPointsIncremental(matchPointsToCorridors, markersToMeasure, 'photo-markers'),
    [markersToMeasure, matchPointsToCorridors],
  )
  // Ground markers (FAI signs) use the same corridor-matching as photo
  // markers so the answer sheet can list them with distance + from-TP
  // (feedback 2026-04-23: user saw only photo letters, no signs).
  const groundMarkerCorridorMatchById = useMemo(
    () => matchPointsIncremental(matchPointsToCorridors, groundMarkers, 'ground-markers'),
    [groundMarkers, matchPointsToCorridors],
  )

  const computeDistancesNm = useCallback(
    (
      pts: ReadonlyArray<{ id: string; lng: number; lat: number }>,
      matches: Record<string, { startCoord?: [number, number]; startName: string } | null>,
    ) => {
      const out: Record<string, number | null> = {}
      const NM = 1852
      for (const m of pts) {
        const match = matches[m.id]
        if (!match || !match.startCoord) { out[m.id] = null; continue }
        const meters = calculateDistance([match.startCoord[0], match.startCoord[1], 0], [m.lng, m.lat, 0])
        out[m.id] = Math.round((meters / NM) * 100) / 100
      }
      return out
    },
    [],
  )
  const markerDistanceNmById = useMemo(
    () => computeDistancesNm(markersToMeasure, markerCorridorMatchById),
    [markersToMeasure, markerCorridorMatchById, computeDistancesNm],
  )
  const groundMarkerDistanceNmById = useMemo(
    () => computeDistancesNm(groundMarkers, groundMarkerCorridorMatchById),
    [groundMarkers, groundMarkerCorridorMatchById, computeDistancesNm],
  )

  const markerFromTpById = useMemo(() => {
    const out: Record<string, string | null> = {}
    // Same exclusion as the distances above — a TP photo has no "from TP".
    for (const m of markersToMeasure) {
      const match = markerCorridorMatchById[m.id]
      out[m.id] = match ? (match.startName || null) : null
    }
    return out
  }, [markersToMeasure, markerCorridorMatchById])
  const groundMarkerFromTpById = useMemo(() => {
    const out: Record<string, string | null> = {}
    for (const m of groundMarkers) {
      const match = groundMarkerCorridorMatchById[m.id]
      out[m.id] = match ? (match.startName || null) : null
    }
    return out
  }, [groundMarkers, groundMarkerCorridorMatchById])

  // Directory the KML was imported from. Passed to Electron's save-* IPC
  // handlers so every export dialog opens in the user's own project folder
  // (feedback 2026-04-25 — same folder per *competition*, not per app).
  // Persisted to the competition index via `competitions.setWorkingDir` so
  // photo-helper and other apps inherit it on next launch.
  const [importedKmlDir, setImportedKmlDir] = useState<string | null>(null)

  // Photo-import UI state (Phase 3). `importProgress` drives the
  // LinearProgress bar; null = idle. `snack` is the one user-visible
  // feedback channel — progress, success/partial summary, unsupported
  // hints. Severity drives the MUI Alert color.
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null)
  const [snack, setSnack] = useState<{ severity: 'success' | 'info' | 'warning' | 'error'; text: string } | null>(null)
  // Everything the corridor builder had to work around in this course. Held in
  // its own persistent banner rather than the snackbar: these decide whether
  // the printed map is trustworthy, and a toast that fades after six seconds is
  // exactly how the MZB 2026 rally shipped with five wrong legs unnoticed.
  const [courseWarnings, setCourseWarnings] = useState<CourseWarning[]>([])
  const [warningsDismissed, setWarningsDismissed] = useState(false)
  // Route import: the file being processed, and what went wrong with the last
  // one. The notice is a banner for the same reason as the course warnings: the
  // snackbar is shared with the photo import, whose summary could replace it.
  const [routeLoading, setRouteLoading] = useState<string | null>(null)
  const [routeNotice, setRouteNotice] = useState<{ severity: 'warning' | 'error'; text: string } | null>(null)
  // `commitRoute` must not overlap, and the last dropped route must win.
  const enqueueRouteImport = useSerialQueue()
  // One serialized import queue per mounted App. Lazy `useState` initializer
  // rather than `useRef(createImportQueue(...))` so the queue is constructed
  // exactly once — the ref form would allocate (and throw away) a queue on every
  // render. It drives `importProgress` directly; `setImportProgress` is a stable
  // setState, so capturing it once here is safe. See `createImportQueue` for why
  // a second drop must be QUEUED rather than run in parallel or dropped.
  const [importQueue] = useState(() => createImportQueue(setImportProgress))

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

  /**
   * Load the first of the given route files. Nothing about the current route
   * changes until the new one has been parsed and built, and every failure is
   * shown. Resolves with whether the route is loaded AND stored.
   */
  const onFiles = useCallback((files: File[]): Promise<boolean> => enqueueRouteImport(async () => {
    const [file, ...ignored] = files
    if (!file) return false
    setRouteNotice(null)
    setRouteLoading(file.name)
    // The map shows one route. Said together with whatever happened to the first
    // file, so that a dropped RED + BLUE pair is never half-loaded in silence.
    const ignoredNames = ignored.map(f => f.name).join(', ')
    const fail = (reason: RouteFailureReason | 'storage') => {
      reportRouteRefused(file, reason)
      setRouteNotice({
        severity: 'error',
        text: t(`route.failed.${reason}`, { name: file.name })
          + (ignoredNames ? ` ${t('route.ignored', { ignored: ignoredNames })}` : ''),
      })
    }
    try {
      // Rally honors the `use1NmAfterSp` flag; see `effectiveConfig` for details.
      const prepared = await prepareRoute(file, effectiveConfig)
      if (!prepared.ok) {
        console.error(`Route import failed (${prepared.reason}):`, prepared.error)
        fail(prepared.reason)
        return false
      }
      const outcome = await commitRoute(prepared.route, prepared.originalKml)
      if (outcome === 'rejected') {
        fail('storage')
        return false
      }
      reportRouteImported(file, prepared.warnings.length)
      setCourseWarnings(prepared.warnings)
      setWarningsDismissed(false)
      rememberSourceDir(file)
      // `not-saved` needs no notice of its own: the route is on the map and the
      // "not saved" banner, with its retry, covers it like any other edit.
      if (ignoredNames) {
        setRouteNotice({ severity: 'warning', text: t('route.ignoredLoaded', { name: file.name, ignored: ignoredNames }) })
      }
      return outcome === 'saved'
    } finally {
      setRouteLoading(null)
    }
  }), [enqueueRouteImport, commitRoute, effectiveConfig, rememberSourceDir, t])

  // Recompute when discipline or the rally 1NM toggle changes
  useEffect(() => {
    if (!session?.geojson) return
    const input = session.geojson
    const last = lastComputeSigRef.current
    // Only recompute when input, discipline, or the 1NM flag changed
    if (last && last.geojson === input && last.discipline === effectiveDiscipline && last.use1NmAfterSp === use1NmAfterSp) return
    try {
      const { route, warnings } = computeRoute(input, effectiveConfig)
      setCourseWarnings(warnings)
      setWarningsDismissed(false)
      setComputedData(route)
    } catch (err) {
      console.error('buildPreciseCorridorsAndGates failed on recompute:', err)
      setCourseWarnings([{ key: 'failed', error: err instanceof Error ? err.message : String(err) }])
      setWarningsDismissed(false)
      setComputedData({ geojson: input, gates: null, points: null, exactPoints: null, leftSegments: null, rightSegments: null })
    } finally {
      lastComputeSigRef.current = { geojson: input, discipline: effectiveDiscipline, use1NmAfterSp }
    }
  }, [session?.geojson, effectiveDiscipline, use1NmAfterSp, effectiveConfig])

  /**
   * Record freshly stored photos in the session. Phase 4/6: photos WITH EXIF GPS
   * become PhotoMarkers and join the capture-dots layer (Phase 4). Photos WITHOUT
   * GPS get pushed to noGpsPhotos and surface in the bottom-left tray (Phase 6,
   * ADR-012); they receive a marker only once the user drags one onto the map.
   *
   * ONE session write for both lists. As two sequential writes, the second
   * rebuilt the session from a snapshot taken before the first, so a mixed batch
   * (any photo lacking GPS) could discard the entire marker batch and leave only
   * the tray entries. Resolves false when that write failed.
   */
  const recordImportedPhotos = useCallback((photos: readonly ImportedPhoto[]): Promise<boolean> => {
    const newMarkers = photos.flatMap((p): PhotoMarker[] => {
      const captured = p.exif.capturedAt
      if (!captured) return []
      return [{
        id: p.photoId,
        photoId: p.photoId,
        lng: captured.lng,
        lat: captured.lat,
        name: p.file.name,
        contentHash: p.contentHash,
        capturedAt: {
          lng: captured.lng,
          lat: captured.lat,
          ...(captured.altitude !== undefined ? { altitude: captured.altitude } : {}),
          ...(p.exif.timestamp ? { timestamp: p.exif.timestamp } : {}),
        },
      }]
    })
    const newNoGps: NoGpsPhoto[] = photos.filter(p => !p.exif.capturedAt).map((p) => ({
      photoId: p.photoId,
      filename: p.file.name,
      contentHash: p.contentHash,
      ...(p.exif.timestamp ? { timestamp: p.exif.timestamp } : {}),
    }))
    return commitImportedPhotos(newMarkers, newNoGps)
  }, [commitImportedPhotos])

  /**
   * Run ONE photo-import batch to completion. ALWAYS resolves — every failure is
   * turned into a snackbar here — because the import queue chains the next batch
   * on this promise and a rejection would also surface as an unhandled rejection
   * inside the React drop handler.
   *
   * Never call directly: `handlePhotoFiles` below is the entry point that
   * serializes batches. `storage` / `photosDir` arrive as parameters (already
   * null-checked by the caller) so this callback does not have to re-run every
   * time those handles are re-published by the session hook.
   *
   * `report(done)` is the queue's progress sink for THIS batch; the queue turns
   * it into the burst-wide aggregate shown on the bar.
   */
  const runPhotoImport = useCallback(async (
    storage: StorageInterface,
    photosDir: DirectoryHandle,
    files: File[],
    report: (done: number) => void,
  ): Promise<void> => {
    try {
      const result = await importPhotosInChunks(storage, photosDir, files, {
        // The queue owns the bar and aggregates across queued batches, so it only
        // needs this batch's running count — it already knows the batch size.
        report,
        // ADR-020 re-import dedup: the content hashes already in this competition
        // (placed markers + no-GPS tray), so that re-importing the same photo is
        // skipped and leaves the original (and its placement / flag / edits)
        // untouched.
        //
        // Read at RUN time from the session hook's live ref — NEVER from this
        // component's render closure. The closure snapshot is frozen at the render
        // that created the callback, so a drop arriving while an earlier import was
        // still hashing captured a set that predated that import's commit: no
        // duplicate was detected and every file was imported a second time under a
        // fresh random `pm-` id.
        getExistingContentHashes,
        commit: recordImportedPhotos,
      })
      reportPhotoImport(result)
      const dupCount = result.duplicates?.length ?? 0
      const dupSuffix = dupCount > 0 ? ` ${t('photo.import.duplicatesSkipped', { count: dupCount })}` : ''
      if (result.notSaved > 0) {
        // These photos are on the map, but only in memory. Success would be a lie
        // the user finds out about after a reload (PAR-MC-N11, UX-N04).
        const failText = result.failed.length > 0 ? ` ${summarizeFailures(result.failed, t).text}` : ''
        setSnack({ severity: 'error', text: t('photo.import.notSaved', { count: result.notSaved }) + failText + dupSuffix })
      } else if (result.ok.length === 0 && result.failed.length === 0 && dupCount > 0) {
        // Every selected file was already imported — nothing new, nothing failed.
        setSnack({ severity: 'info', text: t('photo.import.allDuplicates', { count: dupCount }) })
      } else if (result.failed.length === 0) {
        setSnack({
          severity: 'success',
          text: (result.ok.length === 1
            ? t('photo.import.successOne')
            : t('photo.import.success', { count: result.ok.length })) + dupSuffix,
        })
      } else if (result.ok.length === 0) {
        // Nothing imported — failures (and possibly some skipped duplicates).
        const failSnack = summarizeFailures(result.failed, t)
        setSnack(dupCount > 0 ? { ...failSnack, text: failSnack.text + dupSuffix } : failSnack)
      } else {
        setSnack({
          severity: 'warning',
          text: t('photo.import.partial', {
            ok: result.ok.length,
            total: files.length,
            failed: result.failed.length,
          }) + dupSuffix,
        })
      }
    } catch (err) {
      // importPhotosToStorage shouldn't throw — per-file failures land in
      // result.failed. A top-level throw means something foundational broke
      // (storage init, etc.). Surface it generically.
      // Deliberately swallowed and not rethrown: the queue has to keep draining,
      // and the batches the user dropped behind this one must still import.
      console.error('photo import failed:', err)
      setSnack({ severity: 'error', text: err instanceof Error ? err.message : String(err) })
    }
    // No `finally { setImportProgress(null) }` any more — the queue owns the bar
    // and clears it only once EVERY queued batch has drained. Clearing it here
    // would blank the bar the moment the first of two queued imports finished,
    // leaving the second running with no visible feedback at all.
  }, [t, recordImportedPhotos, getExistingContentHashes])

  /**
   * Entry point for every photo import (drag-drop, file picker, bundled sample).
   *
   * QUEUES the batch instead of running it immediately. The dropzone
   * (`onDrop`, below) and the hidden file input both stay live during an import,
   * so a second drop lands here while the first is still hashing — and used to
   * run fully concurrently, with both runs reading a dedup set built before
   * either had committed. Queueing rather than rejecting the second drop is
   * deliberate: discarding it would trade a duplicate for a silent data loss,
   * the worse failure for an organizer who just dropped 200 photos and gets no
   * error to explain the missing ones.
   *
   * Returns a promise settling when THIS batch has finished, so the existing
   * `Promise.all` call sites (mixed KML+photo drop, file input, `loadSample`)
   * still learn when the photos are actually committed.
   */
  const handlePhotoFiles = useCallback((files: File[]): Promise<void> => {
    if (files.length === 0) return Promise.resolve()
    if (!storage || !photosDir) {
      setSnack({ severity: 'warning', text: t('photo.import.noCompetition') })
      return Promise.resolve()
    }
    return importQueue.enqueue(files.length, (report) => runPhotoImport(storage, photosDir, files, report))
  }, [storage, photosDir, t, importQueue, runPhotoImport])

  // Leaving for the menu or the editor. `leavingTo` covers the wait for the last
  // save; `leaveTarget` is set when that save failed and the user has to decide.
  const [leavingTo, setLeavingTo] = useState<'home' | 'editor' | null>(null)
  const isLeaving = leavingTo !== null
  const [leaveTarget, setLeaveTarget] = useState<'home' | 'editor' | null>(null)
  // Set once the user has chosen to leave without saving, so the browser does
  // not ask the same question again (see the `beforeunload` effect).
  const leavingUnsavedRef = useRef(false)

  /**
   * Store the session and the picks for the editor. Resolves true once both files
   * hold the live state, false as soon as either write failed.
   */
  const saveEverything = useCallback(async (): Promise<boolean> => {
    // The map stays usable during the waits below, so an edit may arrive
    // meanwhile. Repeat until a pass ends with nothing newer than what it stored.
    for (;;) {
      // Another tab may have deleted the competition; then the map closes here.
      await closeIfDeleted()
      const sessionSaved = await flushSession()
      // Read AFTER the wait. The markers of the render that handled the click would
      // replace a photo selected meanwhile with the older list, and the editor
      // would open without it (review, 2026-12-23).
      const live = getLiveSession()
      // Closed or never opened: there is nothing to store and nobody to ask.
      if (!live) return true
      try {
        // Write the CURRENT picks here, THEN flush — don't rely on the debounced
        // [markers] effect having already scheduled the latest snapshot. A photo
        // placed immediately before clicking (typically a no-GPS photo just dragged
        // from the tray, the last action before sending) can be one render behind
        // the pending write, so the flushed file would miss it even though the
        // footer counts it: the "18 selected, 17 arrived" bug. Re-scheduling here
        // makes the handoff file authoritative over the visible count;
        // flushPendingMapPicks immediately drains this write.
        if (storage && competitionDir) {
          // Stamp each pick with its TP set-break sheet here too — this write must
          // agree with the debounced [markers] effect, else a break toggled just
          // before sending would be dropped from the authoritative handoff file.
          // `resolveSetBreakName` applies the precision→no-break rule.
          const breakName = resolveSetBreakName(effectiveDiscipline, live.setBreakWaypointName)
          scheduleWriteMapPicks(
            storage,
            competitionDir,
            buildMapPicks(live.markers, buildRouteWaypoints(live.exactPoints), breakName),
          )
        }
        await flushPendingMapPicks()
      } catch (err) {
        console.error('Storing map-picks.json failed:', err)
        return false
      }
      if (!sessionSaved) return false
      if (getLiveSession() === live && !hasUnsavedSession()) return true
    }
  }, [closeIfDeleted, flushSession, getLiveSession, hasUnsavedSession, storage, competitionDir, effectiveDiscipline])

  // Another tab takes this competition over (competitionTab.ts, 2026-12-29). Running
  // imports are waited for as well: what they bring is in no file yet.
  useEffect(() => competitionTab.onHandOver(async () => {
    await enqueueRouteImport(async () => {})
    await importQueue.whenIdle()
    return saveEverything()
  }), [enqueueRouteImport, importQueue, saveEverything])

  /** Open the menu or the editor, without any further saving. */
  const navigateTo = useCallback((target: 'home' | 'editor') => {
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

  /**
   * Save, then leave. When saving fails, stay and ask: the editor would open
   * against stale picks, and edits made since the last good save would be lost
   * (STO-20, UX-N11).
   */
  const leaveFor = useCallback(async (target: 'home' | 'editor') => {
    setLeavingTo(target)
    const saved = await saveEverything()
    // Reset even when navigating: the browser may restore this very page from its
    // back/forward cache, and the buttons must work then.
    setLeavingTo(null)
    setLeaveTarget(saved ? null : target)
    if (saved) navigateTo(target)
  }, [saveEverything, navigateTo])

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
    // `setBreakWaypointName` (the route TP that starts set 2) stamps each pick
    // with its target sheet by route position; `resolveSetBreakName` nulls it
    // for precision (single-set) so the editor uses its default fill.
    const breakName = resolveSetBreakName(effectiveDiscipline, session?.setBreakWaypointName)
    const picks = buildMapPicks(markers, routeWaypoints, breakName)
    scheduleWriteMapPicks(storage, competitionDir, picks)
  }, [markers, storage, competitionDir, routeWaypoints, session?.setBreakWaypointName, effectiveDiscipline])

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
      if ((hasUnsavedSession() || picksFailed) && !leavingUnsavedRef.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [saveStatus, hasUnsavedSession])

  // Phase C — read photo-helper-picks.json on competition load and on
  // visibilitychange. Newer-wins applies remote labels to local markers.
  // Failures surface via the snack — without this, a sync that rejected
  // (e.g. quota at persistMarkers) silently diverged from disk.
  const handleEditorSyncError = useCallback((_err: unknown) => {
    setSnack({ severity: 'warning', text: t('photo.handoff.editorSyncFailed') })
  }, [t])
  useEditorPicksSync(storage, competitionDir, persistMarkers, handleEditorSyncError)

  // Phase 5 photo-popup action handlers. `flag` lives on PhotoMarker as
  // an intermediate until Phase 8 moves the source of truth to
  // map-picks.json — see PhotoMarker type docstring.
  const setPhotoFlag = useCallback(async (markerId: string, flag: PhotoFlag | null) => {
    reportPhotoFlagged(flag)
    await persistMarkers((prev) =>
      prev.map(m => {
        if (m.id !== markerId) return m
        if (flag === null) {
          const { flag: _ignored, ...rest } = m
          return rest as typeof m
        }
        return { ...m, flag }
      }),
    )
  }, [persistMarkers])

  const handlePhotoIncludeTrack = useCallback((markerId: string) => {
    void setPhotoFlag(markerId, 'pick-track')
  }, [setPhotoFlag])

  const handlePhotoIncludeTurning = useCallback((markerId: string) => {
    void setPhotoFlag(markerId, 'pick-turning')
  }, [setPhotoFlag])

  const handlePhotoSkip = useCallback((markerId: string) => {
    // Skip = explicitly leave the photo neutral. If it was previously
    // rejected (user revisiting from Phase 7's panel), Skip restores it.
    void setPhotoFlag(markerId, null)
  }, [setPhotoFlag])

  const handlePhotoReject = useCallback((markerId: string) => {
    void setPhotoFlag(markerId, 'reject')
  }, [setPhotoFlag])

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

  // Phase 12 — atomic variant resolution. Promotes the winner to 'pick' and
  // demotes every loser to 'reject' in a single OPFS write so the user
  // can't observe a half-resolved session if they hard-reload mid-write.
  // The losers stay in OPFS (files + thumbs) — the rejected state alone
  // hides their markers from the map, and the user can undo by un-rejecting
  // from the list panel. This is a flag-only mutation — `resolveVariantFlags`
  // deliberately leaves `labelUpdatedAt` untouched (see its docstring) so it
  // can't masquerade as a newer label edit in the cross-app sync.
  const handleCompareResolve = useCallback(async (winnerId: string, loserIds: readonly string[]) => {
    track('variants_compared', { count: countBucket(loserIds.length + 1) })
    await persistMarkers((prev) => resolveVariantFlags(prev, winnerId, loserIds))
  }, [persistMarkers])

  // Onboarding tour. On the first visit it is only OFFERED: it used to start by
  // itself and dim the page before the user had seen it (2026-12-28).
  const [tourOffered, setTourOffered] = useState(false)
  // Mount-once, with "seen" marked only when the offer really appears; see
  // `scheduleAutoStartTour`.
  useEffect(() => scheduleAutoStartTour(() => setTourOffered(true)), [])
  /** `auto` = from the offer, `manual` = from the "?" button. */
  const startTour = (start: TourStart) => {
    // The offer would lie over the tour and offer what is already running.
    setTourOffered(false)
    markTourSeen()
    startMapCorridorsTour(t, locale, start)
  }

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
  const previewPhoto = useMemo(() => {
    if (!previewPhotoId) return null
    const m = markers.find(mm => mm.photoId === previewPhotoId)
    if (m) {
      return {
        photoId: previewPhotoId,
        filename: photoMarkerDisplayName(m),
        originalFilename: m.name,
        timestamp: m.capturedAt?.timestamp,
      }
    }
    const ng = noGpsPhotos.find(p => p.photoId === previewPhotoId)
    if (ng) {
      return {
        photoId: previewPhotoId,
        filename: noGpsPhotoDisplayName(ng),
        originalFilename: ng.filename,
        timestamp: undefined,
      }
    }
    return null
  }, [previewPhotoId, markers, noGpsPhotos])

  // Phase 6 — drop-from-tray handler. Atomic: a single persistSession
  // mutates BOTH markers and noGpsPhotos in one write, so a partial
  // failure can no longer leave the photo duplicated in both lists.
  const handleNoGpsPhotoPlaced = useCallback(async (photoId: string, lng: number, lat: number) => {
    try {
      // Honor the boolean return: a `false` means the entry was no longer in
      // the tray (e.g. removed mid-drag), so NO marker was created. Without
      // this the photo silently vanishes from both the tray and the map with
      // no feedback — one of the "a photo didn't make it" paths (feedback
      // 2026-06-19). Mirrors the provisional-commit handler's placeFailed snack.
      const ok = await placeNoGpsPhoto(photoId, lng, lat)
      if (!ok) setSnack({ severity: 'error', text: t('photo.tray.placeFailed') })
    } catch (err) {
      console.error('placeNoGpsPhoto failed:', err)
      setSnack({ severity: 'error', text: err instanceof Error ? err.message : String(err) })
    }
  }, [placeNoGpsPhoto, t])

  // Phase 14 — drag-to-recategorize: a row dropped on another group sets its
  // flag. Reuses the same setter the popup buttons use.
  const handlePhotoSetFlag = useCallback((markerId: string, flag: PhotoFlag | null) => {
    void setPhotoFlag(markerId, flag)
  }, [setPhotoFlag])

  // Phase 14 — start placing a no-GPS photo: drop a provisional pin at the
  // current map center. Nothing is committed; the photo stays in the tray /
  // "Bez GPS" group until the user picks a category in the provisional popup.
  const handleNoGpsPhotoClick = useCallback((photoId: string) => {
    const center = mapRef.current?.getCenter()
    if (!center) return
    const photo = noGpsPhotos.find(p => p.photoId === photoId)
    if (!photo) return
    // Re-clicking the row of an already-provisional photo must NOT reset the
    // pin — that would silently discard the location the user already dragged
    // it to. Keep the existing placement; only a different photo starts fresh.
    setProvisionalPlacement(prev => (
      prev?.photoId === photoId
        ? prev
        : { photoId, filename: photo.displayName ?? photo.filename, lng: center.lng, lat: center.lat }
    ))
  }, [noGpsPhotos])

  // Cancel a provisional placement if its photo leaves "Bez GPS" by another
  // path while the pin is still up (placed via the tray, or deleted) — without
  // this the orphan pin commits against a missing entry and shows a false
  // "placement failed" error.
  useEffect(() => {
    setProvisionalPlacement(prev => (isProvisionalValid(prev, noGpsPhotos) ? prev : null))
  }, [noGpsPhotos])

  const handleProvisionalDrag = useCallback((lng: number, lat: number) => {
    setProvisionalPlacement(prev => (prev ? { ...prev, lng, lat } : prev))
  }, [])

  const handleProvisionalCancel = useCallback(() => setProvisionalPlacement(null), [])

  // Commit the provisional placement at the dragged location with the chosen
  // category. Atomic via placeNoGpsPhoto (single persist write); on success the
  // photo leaves "Bez GPS" and becomes a marker.
  const handleProvisionalCommit = useCallback(async (flag: PhotoFlag | null) => {
    const p = provisionalPlacement
    if (!p) return
    setProvisionalPlacement(null)
    try {
      const ok = await placeNoGpsPhoto(p.photoId, p.lng, p.lat, flag)
      // Only now: a photo that was not placed has no category either.
      if (ok) reportPhotoFlagged(flag)
      else setSnack({ severity: 'error', text: t('photo.tray.placeFailed') })
    } catch (err) {
      console.error('provisional placeNoGpsPhoto failed:', err)
      setSnack({ severity: 'error', text: err instanceof Error ? err.message : String(err) })
    }
  }, [provisionalPlacement, placeNoGpsPhoto, t])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    const types = e.dataTransfer?.types ? Array.from(e.dataTransfer.types as any) : []
    const isMarkerDrag = types.includes('application/x-photo-marker') || types.includes('application/x-ground-marker')
    const isFileDrag = (types.includes('Files') || types.includes('public.file-url')) && !isMarkerDrag
    if (!isFileDrag) return
    e.preventDefault()
    e.stopPropagation()
    // No invitation to drop while a drop would be ignored; see `importFiles`.
    if (!isDragOver && !isLoading) setIsDragOver(true)
  }, [isDragOver, isLoading])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
  }, [])

  /** Route a drop or a file selection to the route and photo imports. */
  const importFiles = useCallback(async (files: File[]): Promise<void> => {
    // Until the stored session is open there is nothing to import into. The route
    // import would be refused and blame a full disk; the "Loading…" message is on
    // screen instead. The callers have already kept the browser from opening the
    // dropped file in place of the app.
    if (isLoading) return
    const { kml, image, unsupported } = classifyDroppedFiles(files)
    if (unsupported.length > 0) {
      setSnack({
        severity: 'warning',
        text: t('photo.import.unsupported', { name: unsupported.map(f => f.name).join(', ') }),
      })
    }
    // Mixed batches: parse the KML and import photos in parallel. Neither
    // path blocks the other (ADR-021 implicit routing).
    const tasks: Promise<unknown>[] = []
    if (kml.length) tasks.push(onFiles(kml))
    if (image.length) tasks.push(handlePhotoFiles(image))
    await Promise.all(tasks)
  }, [isLoading, onFiles, handlePhotoFiles, t])

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    const types = e.dataTransfer?.types ? Array.from(e.dataTransfer.types as any) : []
    const isMarkerDrag = types.includes('application/x-photo-marker') || types.includes('application/x-ground-marker')
    const isFileDrag = (types.includes('Files') || types.includes('public.file-url')) && !isMarkerDrag
    if (!isFileDrag) return
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
    const dt = e.dataTransfer
    const dropped: File[] = []
    if (dt.items && dt.items.length) {
      for (let i = 0; i < dt.items.length; i++) {
        const item = dt.items[i]
        if (item.kind === 'file') {
          const f = item.getAsFile()
          if (f) dropped.push(f)
        }
      }
    } else if (dt.files && dt.files.length) {
      for (let i = 0; i < dt.files.length; i++) dropped.push(dt.files[i])
    }
    await importFiles(dropped)
  }, [importFiles])

  const onClickSelectFile = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const onFileInputChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target
    const selected = Array.from(input.files ?? [])
    if (selected.length === 0) return
    try {
      await importFiles(selected)
    } finally {
      // allow selecting the same file again later, above all one that failed and
      // has been repaired meanwhile
      input.value = ''
    }
  }, [importFiles])

  // Load the bundled sample competition (local demo builds) through the normal
  // import pipeline: read each bundled file via Electron, rebuild File objects,
  // and route KML → onFiles, images → handlePhotoFiles (same as a manual drop).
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
      const { kml, image } = classifyDroppedFiles(files)
      const [routeLoaded] = await Promise.all([
        kml.length > 0 ? onFiles(kml) : true,
        handlePhotoFiles(image),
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
        const breakName = resolveSetBreakName(effectiveDiscipline, session?.setBreakWaypointName)
        scheduleWriteMapPicks(storage, competitionDir, buildMapPicks(flaggedMarkers, routeWaypoints, breakName))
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
  }, [onFiles, handlePhotoFiles, persistMarkers, t, competitionId, storage, competitionDir, routeWaypoints, effectiveDiscipline, session?.setBreakWaypointName])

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

  const handleExportKML = useCallback(async () => {
    const originalKmlText = await loadOriginalKmlText()
    if (!originalKmlText) {
      reportExport('kml', 'failed')
      alert(t('errors.noOriginalKml'))
      return
    }
    // Export photo markers and ground markers — no corridors, gates, or exact point labels
    const features: any[] = []
    // Rejected photos are hidden on the live map — keep the KML export
    // consistent so a rejected co-located variant doesn't ship a stray pin at
    // its original EXIF spot. Non-photo (KML / click-placed) markers always
    // export. (isMarkerVisibleOnMap — same gate the PNG print uses.)
    const exportableMarkers = markers.filter(isMarkerVisibleOnMap)
    if (exportableMarkers.length) {
      const markerFeatures = exportableMarkers.map(m => {
        // KML <name>: custom name (with original filename in parens) prefixed by
        // the competition label when present — e.g. "A - TP1 (DSC_0123.JPG)".
        // See buildPhotoMarkerKmlName for the exact branches (unit-tested).
        return {
          type: 'Feature',
          properties: {
            name: buildPhotoMarkerKmlName(m),
            role: 'track_photos',
            label: m.label || undefined
          },
          geometry: { type: 'Point', coordinates: [m.lng, m.lat] }
        }
      })
      features.push(...markerFeatures as any)
    }
    if (groundMarkers.length) {
      const gmFeatures = groundMarkers.map(gm => ({
        type: 'Feature',
        properties: {
          // Feedback 2026-04-18: ground-marker labels cluttered the KML view.
          // Keep the type in ExtendedData (markerType) so round-tripping works,
          // but hide it from the visible <name>.
          name: '',
          role: 'ground_markers',
          markerType: gm.type,
        },
        geometry: { type: 'Point', coordinates: [gm.lng, gm.lat] }
      }))
      features.push(...gmFeatures as any)
    }
    const combinedGeoJSON = {
      type: 'FeatureCollection' as const,
      features
    }
    // Rasterize each used ground-marker shape to a PNG data URI so the exported
    // KML renders the same icons as the app and print output (feedback 2026-04-18).
    // Missing types fall back to the default yellow-dot style inside kmlMerge;
    // we surface the list of failures so the user knows the KML is partial.
    const uniqueTypes = Array.from(new Set(groundMarkers.map(gm => gm.type)))
    let groundMarkerIcons: Record<string, string> | undefined
    if (uniqueTypes.length) {
      const { icons, failed } = await rasterizeGroundMarkerSet(uniqueTypes, 128)
      groundMarkerIcons = icons
      if (failed.length) {
        console.warn('[kmlExport] Ground-marker rasterization failed for:', failed)
        alert(t('errors.someGroundMarkersFailed', { types: failed.join(', ') }))
      }
    }
    // Filename uses a slug of the competition name so a folder of exports
    // stays sortable and self-identifying (e.g. corridors-plzen-2026.kml).
    // The inner KML <Document><name> keeps the human-readable name so
    // Google Earth's tree view shows "Plzeň 2026" rather than the slug.
    // Both fall back to the legacy 'corridors_export' when the name is not
    // known (no competitionId in the URL, or not in the list).
    const slug = competitionName ? slugifyForFilename(competitionName) : ''
    const kmlFilename = slug ? `corridors-${slug}.kml` : 'corridors_export.kml'
    const kmlDocName = competitionName || 'corridors_export'
    const mergedKml = appendFeaturesToKML(originalKmlText, combinedGeoJSON, kmlDocName, { groundMarkerIcons })
    // Prefer the Electron save dialog when running in the desktop app so the
    // dialog defaults to the folder the source KML was imported from
    // (feedback 2026-04-23 — users don't care about our internal storage).
    const api = (window as any)?.electronAPI
    if (api && typeof api.saveKml === 'function') {
      try {
        // `null` means user cancelled the native save dialog; no duplicate
        // browser download in that case. Any thrown error is a real failure
        // (disk full, 50 MB cap, bad IPC) — surface it to the user instead
        // of silently falling through to a browser download, which would
        // land in the default Downloads folder behind the user's back.
        // Round-5: we no longer promote the chosen save folder to the
        // competition's working dir (see comment near top of this file).
        // The return value is intentionally unused here; null vs path
        // only matters for diagnostics.
        await api.saveKml(mergedKml, kmlFilename, importedKmlDir || undefined, competitionId || undefined)
      } catch (err) {
        console.error('electronAPI.saveKml failed:', err)
        alert(err instanceof Error ? err.message : t('errors.exportFailed'))
      }
      return
    }
    // Reported on this path only: the desktop app above sends nothing.
    downloadKML(mergedKml, kmlFilename)
    reportExport('kml', 'ok')
  }, [markers, groundMarkers, loadOriginalKmlText, t, competitionId, competitionName, importedKmlDir])

  const handlePrintMap = useCallback(async () => {
    if (!mapRef.current) return
    try {
      const { blob, warnings } = await mapRef.current.captureForPrint()
      const electronAPI = window.electronAPI

      // Filename mirrors the KML / PDF exports — slug of the competition
      // name when available, falling back to the legacy date-only form.
      const printSlug = competitionName ? slugifyForFilename(competitionName) : ''
      const printDate = new Date().toISOString().slice(0, 10)
      const printFileName = printSlug
        ? `map-print-${printSlug}-${printDate}.png`
        : `map-print-${printDate}.png`

      if (electronAPI?.saveMapImage) {
        // Electron: save via native dialog. Raw bytes over structured-clone
        // IPC — the previous FileReader→base64 path inflated the payload by
        // 33% and materialized a giant string, tripping the main-process
        // size cap on high-DPI machines ("Image data too large").
        const imageData = new Uint8Array(await blob.arrayBuffer())
        // Round-5: chosen folder is no longer auto-promoted to workingDir.
        await electronAPI.saveMapImage(imageData, importedKmlDir || undefined, printFileName)
      } else {
        // Browser: download via anchor
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = printFileName
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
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
      alert(err instanceof Error ? err.message : t('errors.printFailed'))
    }
  }, [t, importedKmlDir, competitionName])

  // Drag source for placing photo markers
  const onDragStartMarker = useCallback((e: React.DragEvent) => {
    e.dataTransfer.setData('application/x-photo-marker', '1')
    e.dataTransfer.effectAllowed = 'copy'
  }, [])

  // Drag source for placing ground markers
  const onDragStartGroundMarker = useCallback((e: React.DragEvent) => {
    e.dataTransfer.setData('application/x-ground-marker', '1')
    e.dataTransfer.effectAllowed = 'copy'
  }, [])

  const handlePrintAnswerSheet = useCallback(() => {
    const container = answerSheetRef.current
    if (!container) return
    const html = container.innerHTML
    // `window.open()` + `w.print()` was racy in Electron — the new BrowserWindow
    // was often closed before the print dialog fired (feedback 2026-04-23).
    // A hidden iframe with `srcdoc` stays attached to the same webContents,
    // fires `onload` reliably, and prints the iframe's document directly.
    const styles = `@page { size: A4 portrait; margin: 12mm; } body { font-family: Arial, sans-serif; color: #111; margin: 0; } table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #999; padding: 6px 8px; font-size: 12px; text-align: left; vertical-align: middle; } th { background: #f2f2f2; } svg { display: inline-block; vertical-align: middle; }`
    const docHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${t('app.title')} - ${t('sheet.print')}</title><style>${styles}</style></head><body>${html}</body></html>`
    const iframe = document.createElement('iframe')
    iframe.setAttribute('aria-hidden', 'true')
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;'
    iframe.srcdoc = docHtml
    const cleanup = () => {
      try { iframe.remove() } catch {}
    }
    iframe.onload = () => {
      const win = iframe.contentWindow
      if (!win) { cleanup(); return }
      // Print dialog is modal; run it on a microtask so onload resolves first.
      setTimeout(() => {
        try {
          win.focus()
          win.print()
          reportExport('answer_sheet', 'ok')
        } catch (err) {
          // Match `handlePrintMap` — user should see why print failed, not
          // just a silent no-op. Common triggers: no printer configured,
          // iframe contentWindow detached, kiosk-restricted environment.
          console.error('Answer-sheet print failed:', err)
          reportExport('answer_sheet', 'failed')
          alert(err instanceof Error ? err.message : t('errors.printFailed'))
        }
        // Give Electron a moment to present / dismiss the print dialog before
        // the iframe gets torn down.
        setTimeout(cleanup, 800)
      }, 0)
    }
    document.body.appendChild(iframe)
  }, [t])

  // Marker callbacks passed to map.
  // IDs are prefixed per marker kind so the shared drag-state refs in MapProviderView
  // (dragStartLngLatRef, dragMovedPxRef) cannot collide between photo and ground markers.
  const handleMarkerAdd = useCallback((lng: number, lat: number) => {
    const id = `pm-${Math.random().toString(36).slice(2)}`
    persistMarkers(prev => [...prev, { id, lng, lat, name: '' }])
    reportMarkerAdded('photo')
    setActiveMarkerId(id)
  }, [persistMarkers])

  const handleMarkerDragEnd = useCallback((id: string, lng: number, lat: number) => {
    persistMarkers(prev => prev.map(m => m.id === id ? { ...m, lng, lat } : m))
  }, [persistMarkers])

  const handleMarkerClick = useCallback((id: string | null) => {
    setActiveMarkerId(id)
  }, [])

  const handleMarkerNameChange = useCallback((id: string, name: string) => {
    persistMarkers(prev => prev.map(m => m.id === id ? { ...m, name: name.slice(0, 30) } : m))
  }, [persistMarkers])

  const handleMarkerDelete = useCallback((id: string) => {
    persistMarkers(prev => prev.filter(m => m.id !== id))
    setActiveMarkerId(current => current === id ? null : current)
  }, [persistMarkers])

  const handleMarkerLabelChange = useCallback((id: string, label: PhotoLabel) => {
    persistMarkers(prev => {
      const current = prev.find(m => m.id === id)
      if (!current) return prev
      const isUsedElsewhere = prev.some(m => m.id !== id && m.label === label)
      if (isUsedElsewhere) return prev
      // Stamp labelUpdatedAt so the editor's sync reads "newer than mine"
      // and adopts the change. Required for bidirectional label sync
      // (Phase D of photo-map-culling).
      return prev.map(m => m.id === id ? { ...m, label, labelUpdatedAt: new Date().toISOString() } : m)
    })
  }, [persistMarkers])

  const handleMarkerLabelClear = useCallback((id: string) => {
    persistMarkers(prev => prev.map(m => m.id === id
      ? ({ ...m, label: undefined, labelUpdatedAt: new Date().toISOString() })
      : m,
    ))
  }, [persistMarkers])

  // Ground marker callbacks
  const handleGroundMarkerAdd = useCallback((lng: number, lat: number) => {
    const id = `gm-${Math.random().toString(36).slice(2)}`
    persistGroundMarkers(prev => [...prev, { id, lng, lat, type: DEFAULT_GROUND_MARKER_TYPE }])
    reportMarkerAdded('ground')
    setActiveGroundMarkerId(id)
  }, [persistGroundMarkers])

  const handleGroundMarkerDragEnd = useCallback((id: string, lng: number, lat: number) => {
    persistGroundMarkers(prev => prev.map(gm => gm.id === id ? { ...gm, lng, lat } : gm))
  }, [persistGroundMarkers])

  const handleGroundMarkerClick = useCallback((id: string | null) => {
    setActiveGroundMarkerId(id)
  }, [])

  const handleGroundMarkerTypeChange = useCallback((id: string, type: GroundMarkerType) => {
    persistGroundMarkers(prev => prev.map(gm => gm.id === id ? { ...gm, type } : gm))
    reportGroundSign(type)
  }, [persistGroundMarkers])

  const handleGroundMarkerDelete = useCallback((id: string) => {
    persistGroundMarkers(prev => prev.filter(gm => gm.id !== id))
    setActiveGroundMarkerId(current => current === id ? null : current)
  }, [persistGroundMarkers])

  /* ── Object props for the memoized MapProviderView ──
   * Both are compared shallowly by the memo boundary, so rebuilding them per
   * render would (a) defeat the memo outright and (b) re-attach the map
   * canvas's dragover/drop listeners on every App render — they are
   * dependencies of MapProviderView's DnD effect. */
  const geojsonOverlays = useMemo<Overlay[]>(() => {
    // Annotated so the nulls widen to `Overlay | null` rather than to a union of
    // six literal shapes, which the type guard below could not narrow.
    const all: (Overlay | null)[] = [
      session?.geojson ? { id: 'uploaded-geojson', data: session.geojson, type: 'line' as const, paint: { 'line-color': '#d32f2f', 'line-width': 3 } } : null,
      // Segmented corridor borders in green
      session?.leftSegments ? { id: 'left-segments', data: session.leftSegments, type: 'line' as const, paint: { 'line-color': '#00ff00', 'line-width': 2 } } : null,
      session?.rightSegments && effectiveDiscipline !== 'precision' ? { id: 'right-segments', data: session.rightSegments, type: 'line' as const, paint: { 'line-color': '#00ff00', 'line-width': 2 } } : null,
      // Gates as red perpendicular lines marking corridor start points
      session?.gates ? { id: 'gates', data: session.gates, type: 'line' as const, paint: { 'line-color': '#00ff00', 'line-width': 2 } } : null,
      // Hide original KML waypoint labels to avoid duplicates; keep exactPoints labels
      session?.points ? { id: 'waypoints', data: session.points, type: 'circle' as const, paint: { 'circle-opacity': 0 }, layout: { 'text-field': '' } } : null,
      // Exact waypoints: hide dot markers (keep labels via symbol layout below)
      session?.exactPoints ? { id: 'exact-points', data: session.exactPoints, type: 'circle' as const, paint: { 'circle-radius': 0, 'circle-color': '#111111' }, layout: { 'text-field': ['get', 'name'], 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-allow-overlap': true, 'text-ignore-placement': true } } : null,
    ]
    // Type guard rather than a cast: it both drops the nulls and proves the
    // result is Overlay[] (this used to be an `as any`).
    return all.filter((o): o is Overlay => o !== null)
  },
  [session?.geojson, session?.leftSegments, session?.rightSegments, session?.gates, session?.points, session?.exactPoints, effectiveDiscipline])

  const groundMarkerProps = useMemo<GroundMarkerCallbacks>(() => ({
    groundMarkers,
    activeGroundMarkerId,
    onGroundMarkerAdd: handleGroundMarkerAdd,
    onGroundMarkerDragEnd: handleGroundMarkerDragEnd,
    onGroundMarkerClick: handleGroundMarkerClick,
    onGroundMarkerTypeChange: handleGroundMarkerTypeChange,
    onGroundMarkerDelete: handleGroundMarkerDelete,
  }), [groundMarkers, activeGroundMarkerId, handleGroundMarkerAdd, handleGroundMarkerDragEnd, handleGroundMarkerClick, handleGroundMarkerTypeChange, handleGroundMarkerDelete])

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
        />
        {/* Tools of this step: import first, exports at the right end. On a phone it
            is one row that scrolls sideways: wrapped, the nine tools of a rally took
            half of the screen and left little of the map. */}
        <Box
          data-print-hide="true"
          data-testid="map-tools"
          sx={{
            px: { xs: 1, sm: 2 }, py: 1,
            display: 'flex', alignItems: 'center', gap: 1,
            flexWrap: { xs: 'nowrap', sm: 'wrap' }, overflowX: { xs: 'auto', sm: 'visible' },
            '& > *': { flexShrink: 0, whiteSpace: 'nowrap' },
            bgcolor: '#FFFFFF', borderBottom: '1px solid #E2E8F0',
          }}
        >
          <input type="file" multiple ref={fileInputRef} disabled={isLoading} onChange={onFileInputChange} accept=".kml,.gpx,.jpg,.jpeg,.png,application/vnd.google-earth.kml+xml,application/gpx+xml,image/jpeg,image/png" style={{ display: 'none' }} />
          <Button variant="contained" size="small" sx={toolButtonSx} onClick={onClickSelectFile} disabled={isLoading} startIcon={<UploadFile />} data-tour="import">{t('app.selectKml')}</Button>
          {sampleAvailable && (
            <Button {...TOOL_BUTTON} onClick={loadSample} disabled={isLoading} startIcon={<FolderOpen />}>{t('app.loadSample')}</Button>
          )}
          <Button {...TOOL_BUTTON} draggable onDragStart={onDragStartMarker} startIcon={<Place />} title={t('app.dragToPlace')}>{t('app.dragToPlace')}</Button>
          {/* Shapes, not a flag: the flag is the start page in the bar above. */}
          <Button {...TOOL_BUTTON} draggable onDragStart={onDragStartGroundMarker} startIcon={<Category />} title={t('app.dragToPlaceGround')}>{t('app.dragToPlaceGround')}</Button>
          <MapStyleSelector
            mapStyle={mapStyleId}
            setMapStyle={handleMapStyleChange}
            availableStyles={availableStyles}
          />
          {effectiveDiscipline === 'rally' && (
            <FormControlLabel
              sx={{ mx: 0, '& .MuiFormControlLabel-label': { fontSize: 13, color: 'text.primary' } }}
              control={
                <Checkbox
                  size="small"
                  checked={use1NmAfterSp}
                  onChange={(e) => {
                    track('first_mile_option_changed', { state: e.target.checked ? 'on' : 'off' })
                    void setUse1NmAfterSp(e.target.checked)
                  }}
                />
              }
              label={t('app.use1NmAfterSp')}
            />
          )}
          {/* Results: a group of their own, so that they stay together at the right
              end also when they wrap to a second row. */}
          <Box sx={{ display: 'flex', flexWrap: 'inherit', gap: 1, ml: { sm: 'auto' } }}>
          {/* Answer sheet is meaningful only for Rally — Precision has no
              corridor "from-TP" notion (corridors are 100 m one-sided and
              the polygon is degenerate, so distances would be misleading,
              feedback 2026-04-23). */}
          {effectiveDiscipline !== 'precision' && (
            <Button {...TOOL_BUTTON} onClick={() => setAnswerSheetOpen(true)} startIcon={<Assignment />}>{t('app.answerSheet')}</Button>
          )}
          {(session?.leftSegments || session?.rightSegments || session?.gates) && (
            <Button {...TOOL_BUTTON} onClick={handleExportKML} startIcon={<Download />}>{t('app.exportKml')}</Button>
          )}
          {session?.geojson && (
            <Button {...TOOL_BUTTON} onClick={handlePrintMap} startIcon={<Print />}>{t('app.printMap')}</Button>
          )}
          </Box>
        </Box>
        {saveFailed && (
          <SaveFailedAlert saving={saveStatus === 'saving'} onRetry={() => { void handleRetrySave() }} />
        )}
        {routeLoading !== null && (
          <Alert severity="info" icon={<CircularProgress size={18} />} sx={{ borderRadius: 0 }}>
            {t('route.loading', { name: routeLoading })}
          </Alert>
        )}
        {routeNotice && (
          <Alert
            severity={routeNotice.severity}
            onClose={() => setRouteNotice(null)}
            sx={{ borderRadius: 0, overflowWrap: 'anywhere' }}
            data-testid="route-notice"
          >
            {routeNotice.text}
          </Alert>
        )}
        {courseWarnings.length > 0 && !warningsDismissed && (
          <Alert
            severity="warning"
            onClose={() => setWarningsDismissed(true)}
            sx={{ borderRadius: 0, alignItems: 'flex-start' }}
            data-testid="course-warnings"
          >
            <Typography variant="subtitle2" component="div">{t('app.courseWarnings')}</Typography>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {courseWarnings.map((w, i) => <li key={i}>{courseWarningText(t, w)}</li>)}
            </Box>
          </Alert>
        )}
        <Container disableGutters maxWidth={false} sx={{ flex: 1, minHeight: 0, width: '100vw', position: 'relative' }}>
          {/* Progress of a batch import, over the top edge of the map: the page
              does not jump and the bar with its steps stays in sight. */}
          {importProgress && importProgress.total > 0 && (
            <Box role="status" sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 30 }}>
              <LinearProgress
                variant="determinate"
                value={Math.round((importProgress.done / importProgress.total) * 100)}
              />
              <Box sx={{ bgcolor: 'primary.main', color: 'white', px: 2, py: 0.5, fontSize: 13 }}>
                {t('photo.import.progress', { done: importProgress.done, total: importProgress.total })}
              </Box>
            </Box>
          )}
          <Box
            sx={{ height: '100%', width: '100vw', position: 'relative' }}
            onDragOver={handleDragOver}
            onDragEnter={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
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
      {leaveTarget && (
        <LeaveUnsavedDialog
          saving={isLeaving}
          onStay={() => {
            reportLeaveChoice('stay')
            setLeaveTarget(null)
          }}
          onRetry={() => {
            reportLeaveChoice('retry')
            void leaveFor(leaveTarget)
          }}
          onLeave={() => {
            reportLeaveChoice('leave')
            leavingUnsavedRef.current = true
            setLeaveTarget(null)
            navigateTo(leaveTarget)
          }}
        />
      )}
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
      <Dialog open={isAnswerSheetOpen} onClose={() => setAnswerSheetOpen(false)} maxWidth="sm" fullWidth>
        <DialogContent dividers sx={{ p: 1 }}>
          <Box sx={{ position: 'relative' }}>
            <Tooltip title={t('sheet.print')}>
              <IconButton onClick={handlePrintAnswerSheet} size="small" sx={{ position: 'absolute', top: 4, right: 4 }} aria-label={t('sheet.print')}>
                <Print fontSize="small" />
              </IconButton>
            </Tooltip>
            <div ref={answerSheetRef}>
              <Table size="small" sx={{ '& .MuiTableCell-root': { py: 0.75, px: 1.25, fontSize: 15 } }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('sheet.photoLabel')}</TableCell>
                <TableCell>{t('sheet.distance')}</TableCell>
                <TableCell>{t('sheet.fromTp')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {availableLabels.map((L) => {
                const m = labelToMarker.get(L)
                const dist = m ? markerDistanceNmById[m.id] : null
                const from = m ? (markerFromTpById[m.id] || '') : ''
                return (
                  <TableRow key={L} hover>
                    <TableCell>{L}</TableCell>
                    <TableCell>{dist != null ? dist.toFixed(2) : ''}</TableCell>
                    <TableCell>{from}</TableCell>
                  </TableRow>
                )
              })}
              {/* Ground markers (FAI signs) in order of placement. User asked
                  for signs in the answer sheet, not only photo letters
                  (feedback 2026-04-23). */}
              {groundMarkers.length > 0 && (
                <TableRow>
                  <TableCell
                    colSpan={3}
                    sx={{ bgcolor: 'grey.100', fontWeight: 600, fontSize: 13, py: 0.5 }}
                  >
                    {t('sheet.signs')}
                  </TableCell>
                </TableRow>
              )}
              {groundMarkers.map((gm, idx) => {
                const Icon = GROUND_MARKER_ICON[gm.type]
                const dist = groundMarkerDistanceNmById[gm.id]
                const from = groundMarkerFromTpById[gm.id] || ''
                return (
                  <TableRow key={gm.id} hover>
                    <TableCell sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Typography component="span" sx={{ fontSize: 13, color: 'text.secondary', minWidth: 18 }}>
                        {idx + 1}.
                      </Typography>
                      {Icon ? <Icon size={20} /> : <Typography component="span">{gm.type}</Typography>}
                    </TableCell>
                    <TableCell>{dist != null ? dist.toFixed(2) : ''}</TableCell>
                    <TableCell>{from}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
              </Table>
            </div>
          </Box>
        </DialogContent>
      </Dialog>
      {/* Phase 3 photo-import UX (docs/photo-map-culling).
          The snackbar shows the summary on completion + unsupported hints. It is
          at the bottom, as in the editor: at the top it covered the save state,
          language and help in the bar. */}
      <TourOffer
        // It sits where the messages and the photos without GPS appear, and on a
        // phone it would cover them. Whoever has those has already started.
        open={tourOffered && snack === null && noGpsPhotos.length === 0}
        locale={locale}
        onStart={() => startTour('auto')}
        onClose={() => setTourOffered(false)}
      />
      <Snackbar
        open={snack !== null}
        autoHideDuration={snack?.severity === 'error' ? null : 6000}
        onClose={() => setSnack(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {snack ? (
          <Alert severity={snack.severity} onClose={() => setSnack(null)} sx={{ width: '100%' }}>
            {snack.text}
          </Alert>
        ) : undefined}
      </Snackbar>
      {/* Delete-photo confirmation. Built lazily off `pendingDeletePhoto`:
          clicking X on a row (either the photo list panel or the no-GPS tray)
          stores the photoId; `Smazat` calls removePhoto, `Zrušit` clears the
          state. The display name is resolved at render time from the current
          marker / tray entry so a rename made between X-click and confirm
          still surfaces the right label. */}
      <Dialog
        open={pendingDeletePhoto !== null}
        onClose={() => setPendingDeletePhoto(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>{t('photo.deleteConfirm.title')}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t('photo.deleteConfirm.body', {
              name: pendingDeletePhoto
                ? (() => {
                    // Resolve the display name at render time so a rename made
                    // between X-click and confirm surfaces the right label.
                    const m = markers.find(m => m.photoId === pendingDeletePhoto)
                    if (m) return photoMarkerDisplayName(m)
                    const p = noGpsPhotos.find(p => p.photoId === pendingDeletePhoto)
                    if (p) return noGpsPhotoDisplayName(p)
                    return pendingDeletePhoto
                  })()
                : '',
            })}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingDeletePhoto(null)}>
            {t('photo.deleteConfirm.cancel')}
          </Button>
          <Button
            onClick={() => {
              if (pendingDeletePhoto) void removePhoto(pendingDeletePhoto)
              setPendingDeletePhoto(null)
            }}
            color="error"
            variant="contained"
            autoFocus
          >
            {t('photo.deleteConfirm.confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export default App
