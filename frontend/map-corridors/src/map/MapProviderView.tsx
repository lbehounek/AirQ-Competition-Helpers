import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { MapGL, Layer, Source, Marker, Popup } from '../mapEngine'
import type { LayerProps, MapRef } from 'react-map-gl/mapbox'
import { lineLayers } from './lineLayers'
import type { GeoJSON, Geometry, Position } from 'geojson'
import type { LngLatBoundsLike, LngLatLike, StyleSpecification } from 'mapbox-gl'
import { isWindowsApp } from '@airq/shared-platform'
import { useI18n } from '../contexts/I18nContext'
import { shouldClearActivePhoto } from '../activePhoto/activePhoto'
import { isPhotoMarkerVisible, isMarkerVisibleOnMap } from './photoLayers/markerVisibility'
import { getStyleAttribution, LABEL_OPTIONS } from '../config/mapProviders'
import { useBaseMapWatch } from '../hooks/useMapStyle'
import { MapCredits } from '../components/MapCredits'
import { createNoticeBoard } from '../components/notices'
import { baseMapNotices } from '../drawing/baseMapNotices'
import { MapNotices } from '../drawing/MapNotice'
import { creditHtml } from './creditHtml'
import { PhotoMapAirspace } from './PhotoMapAirspace'
import { captureMapForPrint } from '../utils/mapCapture'
import type { PrintCaptureResult } from '../utils/mapCapture'
import { applyMapKeyAction, interpretMapKey, shouldIgnoreMapKey } from './keyboardNav'
import {
  buildPhotoMarkerPrintLabel, GROUND_MARKER_TYPES, type GroundMarker, type GroundMarkerType, type PhotoFlag,
  type PhotoMarker,
} from '@airq/shared-route-core'
import { ALL_PHOTO_LABELS, type PhotoLabel } from '@airq/shared-discipline'
import { CaptureDotsLayer } from './photoLayers/CaptureDotsLayer'
import { useMarkerFan } from './photoLayers/useMarkerFan'
import { resolveFanOffset } from './photoLayers/markerOffset'
import { useEdgePanDrag } from './useEdgePanDrag'
import type { ClickMods } from './useEdgePanDrag'
import { PhotoMarkerPin } from './PhotoMarkerPin'
import { isPhotoMoved } from './photoLayers/captureFeatures'
import { FAN_PILL_BUTTON_STYLE, FAN_PILL_MARKER_STYLE } from './photoLayers/photoMarkerStyle'
import { decideCompareOrSelect } from './compareSelection'
import { MarkerDragHandle } from './MarkerDragHandle'
import { PhotoMarkerPopup } from '../components/PhotoMarkerPopup'
import { MAX_COMPARE_VARIANTS } from '../components/PhotoListPanel'
import { NO_GPS_PHOTO_DRAG_TYPE } from '../components/NoGpsTray'
import type { StorageInterface, DirectoryHandle } from '@airq/shared-storage'
import { isPickFlag } from '@airq/shared-handoff'
import { GROUND_MARKER_ICON } from '../components/GroundMarkerIcons'
import {
  LIVE_GROUND_MARKER_ICON_PX,
  LIVE_MARKER_DOT_BORDER_RADIUS_PX,
  LIVE_MARKER_DOT_PX,
} from '../utils/markerSizes'
import { PRESERVE_DRAWING_BUFFER_OPTIONS } from '../config/drawingBuffer'

// Cast because the props are typed against mapbox-gl, which has no
// `canvasContextAttributes`; the key is real for MapLibre.
// See config/drawingBuffer.ts for why both keys are passed.
const preserveDrawingBufferProps =
  PRESERVE_DRAWING_BUFFER_OPTIONS as unknown as React.ComponentProps<typeof MapGL>

export type Overlay = {
  id: string
  data: GeoJSON
  type: 'line' | 'fill' | 'circle'
  // Mapbox paint/layout prop shapes are a large discriminated union keyed by layer type.
  // `Record<string, unknown>` is narrow enough to catch typos without enumerating the union here.
  paint?: Record<string, unknown>
  layout?: Record<string, unknown>
  /** Only for lines: those that fit this filter are dashed. */
  dashedWhen?: unknown[]
  /** Whom to credit for the data, '' for nobody. On the map and on the print. */
  credit?: string
}

export type MapProviderViewHandle = {
  captureForPrint: () => Promise<PrintCaptureResult>
  /**
   * Phase 7 — fly the map to a photo marker's location. Uses subject
   * coordinates for picks (`m.lng/lat`) and capture coordinates for
   * neutral/reject (`m.capturedAt.lng/lat`) so the user lands on the
   * dot they clicked in the side panel. No-op for unknown id or for
   * markers without coordinates we can land on.
   */
  flyToPhotoMarker: (markerId: string) => void
  /**
   * Phase 14 — current map center in lng/lat, or null if the map isn't ready.
   * Used to drop a provisional no-GPS placement pin at the view center.
   */
  getCenter: () => { lng: number; lat: number } | null
}

const NO_DATA = { type: 'FeatureCollection' as const, features: [] }

/**
 * A credit among those of the base map. The map library shows only the credits of sources
 * something is drawn from, and a source cannot get another one later, so this one has a
 * source of its own with nothing in it.
 */
const Credit = ({ text }: { text: string }) => (
  <Source id="course-credit" type="geojson" data={NO_DATA} attribution={creditHtml(text)}>
    <Layer id="course-credit" type="line" />
  </Source>
)

/** Ground markers and the edits of them. One object, so that the memo compares one prop. */
export type GroundMarkerCallbacks = {
  groundMarkers: readonly GroundMarker[]
  activeGroundMarkerId: string | null
  onGroundMarkerAdd: (lng: number, lat: number) => void
  onGroundMarkerDragEnd: (id: string, lng: number, lat: number) => void
  onGroundMarkerClick: (id: string | null) => void
  onGroundMarkerTypeChange: (id: string, type: GroundMarkerType) => void
  onGroundMarkerDelete: (id: string) => void
}

/**
 * Every input the map view reads. Extracted from the inline generic argument so
 * App can type its memoized prop objects against the same shape (WP2f) and so
 * the props can be referenced in tests.
 */
export type MapProviderViewProps = {
  /**
   * Already-resolved Mapbox style: either a `mapbox://` URL, a
   * hosted style JSON URL, or an inline `StyleSpecification` (raster
   * or vector). The caller resolves this from the selected style id
   * via `getStyleForId()` so the map doesn't need to know about the
   * provider registry.
   */
  mapStyle: string | StyleSpecification
  /** Id of the map that is drawn, for its logo. */
  mapStyleId?: string
  /** Mapbox access token — required for `mapbox://` styles, optional otherwise. */
  mapboxAccessToken?: string
  geojsonOverlays?: Overlay[]
  // Now `PhotoMarker[]` — the type gained optional `capturedAt`/`photoId`
  // in Phase 0. Markers without `capturedAt` are KML/click-placed (today's
  // behaviour); markers WITH `capturedAt` are EXIF-imported photos and
  // render through the photo-layers path (CaptureDotsLayer for unlabelled,
  // Phase 5 subject-pin for labelled).
  markers?: readonly PhotoMarker[]
  activeMarkerId?: string | null
  usedLabels?: string[]
  /**
   * Discipline-specific label set for the marker label picker. Defaults to
   * the legacy A..T letters when omitted (preserves rally / web behaviour).
   * Precision sessions pass the numeric set (1..20) so the popup buttons
   * match what photo-helper prints on the photos.
   */
  availableLabels?: readonly PhotoLabel[]
  markerDistanceNmById?: Record<string, number | null>
  onMarkerAdd?: (lng: number, lat: number) => void
  onMarkerDragEnd?: (id: string, lng: number, lat: number) => void
  onMarkerClick?: (id: string | null) => void
  onMarkerNameChange?: (id: string, name: string) => void
  onMarkerDelete?: (id: string) => void
  onMarkerLabelChange?: (id: string, label: PhotoLabel) => void
  onMarkerLabelClear?: (id: string) => void
  groundMarkerProps?: GroundMarkerCallbacks
  // Phase 5 of photo-map-culling — popup wiring for capture dots.
  // `storage` + `photosDir` let the popup load its thumbnail on demand.
  // The three action callbacks mutate `marker.flag` in the parent.
  // All five are optional so existing call sites (KML-only flows) don't
  // have to touch them; absence simply means no photo popup is shown.
  photoStorage?: StorageInterface | null
  photoDir?: DirectoryHandle | null
  // Two pick categories — track vs turning-point — so the cross-app handoff
  // can route the photo into the editor's matching print set (A3, 2026-05-30).
  onPhotoIncludeTrack?: (markerId: string) => void
  onPhotoIncludeTurning?: (markerId: string) => void
  onPhotoSkip?: (markerId: string) => void
  onPhotoReject?: (markerId: string) => void
  // Coordinate of the current set-break route turning point, for the map's
  // scissors badge. The break is SET from the panel selector, not here — this is
  // read-only confirmation. `null` = no break designated.
  setBreakWaypointCoord?: [number, number] | null
  // Phase 6 — fires when a no-GPS thumbnail from NoGpsTray is dropped
  // on the map. Receives the photoId and the unprojected drop coords.
  onNoGpsPhotoPlaced?: (photoId: string, lng: number, lat: number) => void
  // Phase 13 — the active photo (its popup is open) is now lifted to App so
  // the side panel can highlight the same photo. This component is controlled:
  // it reads `activePhotoMarkerId` and requests changes via
  // `onActivePhotoMarkerChange`. `null` = no photo popup / nothing active.
  activePhotoMarkerId?: string | null
  onActivePhotoMarkerChange?: (id: string | null) => void
  // Double-clicking the popup thumbnail opens the full-res single-photo
  // preview. Receives the photoId (keyed the same as the panel rows).
  onPhotoPreview?: (photoId: string) => void
  // Compare co-located photos straight from the map (cluster pill +
  // modifier-select). Reuses App's existing compare handler — the same one the
  // side panel feeds. When omitted, all map-side compare UI is hidden.
  onCompareVariants?: (markers: readonly PhotoMarker[]) => void
  // Phase 14 — provisional placement of a no-GPS photo: a draggable pin at the
  // map center whose popup commits the photo to a chosen category. `null` =
  // no placement in progress.
  provisionalPlacement?: { photoId: string; filename: string; lng: number; lat: number } | null
  onProvisionalDrag?: (lng: number, lat: number) => void
  onProvisionalCommit?: (flag: PhotoFlag | null) => void
  onProvisionalCancel?: () => void
  /** Saves everything and loads the page anew. */
  onReload: () => void
}

/**
 * The Mapbox map surface: overlays, photo/KML/ground markers, popups and the
 * compare bar.
 *
 * Memoized because App re-renders on state this view does not read — snack,
 * import progress, dialog/preview flags, the drop-hint overlay — and each of
 * those used to rebuild the whole map tree. App and its hooks (markers/,
 * provisionalPlacement/, courseMatches/) keep every object, array and callback prop
 * referentially stable so the shallow comparison here actually hits. `forwardRef` is preserved inside the
 * memo so `useImperativeHandle` still exposes the print/fly/getCenter handle.
 */
export const MapProviderView = memo(forwardRef<MapProviderViewHandle, MapProviderViewProps>(function MapProviderView(props, ref) {
  const { mapStyle, mapboxAccessToken, geojsonOverlays } = props

  const { t } = useI18n()

  const mapRef = useRef<MapRef | null>(null)
  const baseMap = useBaseMapWatch(mapRef, mapStyle), { events: tileEvents } = baseMap
  const [noticeBoard] = useState(createNoticeBoard)
  const [isMapLoaded, setIsMapLoaded] = useState(false)
  // Live map bearing (degrees). Kept in sync via onMove so the reset-to-north
  // compass can rotate its needle and hide itself once the map is north-up.
  const [bearing, setBearing] = useState(0)
  const isRotated = Math.abs(((bearing % 360) + 360) % 360) > 0.5
  // Google-Earth-style "reset to north": animate bearing back to 0. easeTo
  // picks the shortest rotation path automatically. Used by the compass
  // button; the `N` shortcut goes through keyboardNav's equivalent action.
  const resetNorth = useCallback(() => {
    mapRef.current?.getMap()?.easeTo({ bearing: 0, duration: 400 })
  }, [])
  const [confirmDeleteForId, setConfirmDeleteForId] = useState<string | null>(null)
  // Phase 5/13: which photo marker has its popup open. Lifted to App (Phase
  // 13) so the side panel can highlight the same photo — this component is now
  // controlled. Aliased to the same names the rest of the file already uses so
  // the read/set call sites below stay unchanged. Null = no photo popup.
  const activePhotoMarkerId = props.activePhotoMarkerId ?? null
  const onActivePhotoMarkerChange = props.onActivePhotoMarkerChange
  const setActivePhotoMarkerId = useCallback(
    (id: string | null) => { onActivePhotoMarkerChange?.(id) },
    [onActivePhotoMarkerChange],
  )
  // Custom marker drag with auto-pan when the cursor nears a viewport edge
  // (replaces react-map-gl's built-in `draggable`, which can't scroll the map
  // mid-drag without the dot sliding off the cursor — see useEdgePanDrag).
  // `activeDrag` is the live override position of whichever marker is mid-drag.
  const { activeDrag, controller: dragController } = useEdgePanDrag(mapRef)
  // Position a marker at its live drag override (if it's the one being dragged)
  // or its committed prop position otherwise.
  const liveDragPos = useCallback(
    (id: string, lng: number, lat: number) =>
      activeDrag && activeDrag.id === id ? { lng: activeDrag.lng, lat: activeDrag.lat } : { lng, lat },
    [activeDrag],
  )
  const photoFan = useMarkerFan({
    mapRef,
    isMapLoaded,
    markers: props.markers,
    // Auto-fan excludes the dragging marker so its dot snaps to the cursor
    // instead of sitting at its fan offset.
    draggingMarkerId: activeDrag?.id ?? null,
  })

  // Map-side multi-select for side-by-side compare. Holds markerIds in click
  // order (mirrors PhotoListPanel's `selectedIds`). Driven by Ctrl/Cmd/Shift-
  // click on dots and by the cluster pill; the floating bar compares 2–3.
  const [selectedPhotoMarkerIds, setSelectedPhotoMarkerIds] = useState<readonly string[]>([])
  const clearPhotoSelection = useCallback(() => setSelectedPhotoMarkerIds([]), [])
  const togglePhotoSelection = useCallback((markerId: string) => {
    setSelectedPhotoMarkerIds(prev =>
      prev.includes(markerId) ? prev.filter(id => id !== markerId) : [...prev, markerId],
    )
  }, [])

  // Resolve a list of markerIds to live, still-visible PhotoMarkers in the
  // given order, skipping any that have since vanished (deleted) or been
  // demoted to a non-visible flag. Shared by the cluster pill and the selection
  // below.
  const markersByIdForCompare = useCallback((ids: readonly string[]): PhotoMarker[] => {
    if (ids.length === 0) return []
    const byId = new Map<string, PhotoMarker>()
    for (const m of props.markers ?? []) {
      if (isPhotoMarkerVisible(m)) byId.set(m.id, m)
    }
    const out: PhotoMarker[] = []
    for (const id of ids) {
      const m = byId.get(id)
      if (m) out.push(m)
    }
    return out
  }, [props.markers])

  // The selection resolved to live markers, pruned to those still visible.
  // Derived during render (not synced back into state via an effect) so the
  // count/highlight stay honest without a cascading setState — a vanished
  // marker's id simply stops resolving here.
  const selectedCompareMarkers = useMemo(
    () => markersByIdForCompare(selectedPhotoMarkerIds),
    [markersByIdForCompare, selectedPhotoMarkerIds],
  )
  // O(1) membership for the per-marker `isSelected` ring + the Esc/clear gates.
  const selectedIdSet = useMemo(
    () => new Set(selectedCompareMarkers.map(m => m.id)),
    [selectedCompareMarkers],
  )

  // Esc clears the map selection (parallels the panel's clear button).
  useEffect(() => {
    if (selectedIdSet.size === 0) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') clearPhotoSelection() }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [selectedIdSet.size, clearPhotoSelection])

  // Open the compare modal for a set of markers, or — when there are too many
  // for the 2–3 modal — drop them into the selection so the user can trim via
  // the floating bar. Shared by the cluster pill and (for ≤3) direct calls.
  // `onCompareVariants` is destructured so the callback depends on the handler
  // itself, not the whole (always-fresh) `props` object.
  const { onCompareVariants } = props
  const compareOrSelect = useCallback((markers: readonly PhotoMarker[]) => {
    const decision = decideCompareOrSelect(markers, MAX_COMPARE_VARIANTS)
    if (decision.kind === 'compare') {
      onCompareVariants?.(decision.markers)
      clearPhotoSelection()
    } else if (decision.kind === 'select') {
      setSelectedPhotoMarkerIds(decision.ids)
    }
  }, [onCompareVariants, clearPhotoSelection])

  // Id of the pin currently being dragged (or null). Extracted as a primitive so
  // each PhotoMarkerPin can be told "you are/aren't the dragged one" without
  // every OTHER pin's props changing on every drag frame.
  const draggingId = activeDrag?.id ?? null
  // Destructured so the pins receive App's stable useCallback, not a member read
  // off the always-fresh `props` object.
  const { onMarkerDragEnd } = props
  // Plain click → open the popup AND drop any pending compare selection (don't
  // leave a hidden mode on); modifier click → toggle into the selection instead.
  // ONE stable reference shared by every pin, so a re-render caused by an
  // unrelated pin never invalidates this prop.
  const handlePhotoMarkerClick = useCallback((id: string, mods: ClickMods) => {
    if (mods.ctrl || mods.meta || mods.shift) {
      togglePhotoSelection(id)
    } else {
      clearPhotoSelection()
      setActivePhotoMarkerId(id)
    }
  }, [togglePhotoSelection, clearPhotoSelection, setActivePhotoMarkerId])

  // Google-Earth-style keyboard navigation (client request 2026-07): arrows
  // pan, Shift+arrows or Ctrl+arrows rotate/tilt, PageUp/PageDown and +/− zoom,
  // N north-up, U top-down, R reset — full key map in keyboardNav.ts.
  // Window-level (not the built-in canvas handler, which is disabled below via
  // keyboard={false}) so it works no matter where focus sits — users click side
  // panels constantly and Google Earth keys "just work" without clicking the
  // map first. Suppressed while typing in a field (marker-name inputs live in
  // popups) and for modifier combos we don't own (e.g. Cmd/Ctrl+N "new
  // window"). Key auto-repeat is intentionally allowed — holding an arrow keeps
  // panning, matching Google Earth.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Full gate (typing, modifiers, defaultPrevented, open MUI popups /
      // dialogs) lives in keyboardNav.ts so it's unit-testable — see
      // shouldIgnoreMapKey's doc comment for why each case exists.
      if (shouldIgnoreMapKey(e)) return
      const action = interpretMapKey({ key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey })
      if (!action) return
      const map = mapRef.current?.getMap()
      if (!map) return
      // Claim the key only once we know we'll act on it — stops the browser
      // from also scrolling a panel on PageUp/PageDown or arrows.
      e.preventDefault()
      applyMapKeyAction(map, action)
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [])

  // Attach native DnD listeners on the canvas to support custom marker drops.
  // The three props are destructured OUTSIDE the effect so its dependency list
  // names the handlers themselves rather than `props`: with App memoizing
  // `groundMarkerProps`, the canvas listeners are attached once instead of being
  // torn down and re-added on every App render. (Also silences the long-standing
  // exhaustive-deps warning this effect carried.)
  const { onMarkerAdd, groundMarkerProps, onNoGpsPhotoPlaced } = props
  useEffect(() => {
    if (!isMapLoaded || !mapRef.current) return
    const map = mapRef.current.getMap()
    const canvas = map.getCanvas()
    const onDragOver = (e: DragEvent) => {
      const dt = e.dataTransfer
      if (!dt) return
      const types = Array.from(dt.types)
      const wantsPhoto = types.includes('application/x-photo-marker') && !!onMarkerAdd
      const wantsGround = types.includes('application/x-ground-marker') && !!groundMarkerProps
      const wantsNoGps = types.includes(NO_GPS_PHOTO_DRAG_TYPE) && !!onNoGpsPhotoPlaced
      if (wantsPhoto || wantsGround || wantsNoGps) {
        e.preventDefault()
        dt.dropEffect = wantsNoGps ? 'move' : 'copy'
      }
    }
    const onDrop = (e: DragEvent) => {
      if (!mapRef.current) return
      const dt = e.dataTransfer
      if (!dt) return
      const types = Array.from(dt.types)
      const unprojectAt = (clientX: number, clientY: number) => {
        const rect = (canvas as HTMLCanvasElement).getBoundingClientRect()
        return mapRef.current!.getMap().unproject([clientX - rect.left, clientY - rect.top])
      }
      if (types.includes('application/x-photo-marker')) {
        if (!onMarkerAdd) {
          console.error('[MapProviderView] Photo marker drop received but onMarkerAdd is not configured')
          return
        }
        e.preventDefault()
        const lngLat = unprojectAt(e.clientX, e.clientY)
        onMarkerAdd(lngLat.lng, lngLat.lat)
      } else if (types.includes('application/x-ground-marker')) {
        if (!groundMarkerProps) {
          console.error('[MapProviderView] Ground marker drop received but groundMarkerProps is not configured')
          return
        }
        e.preventDefault()
        const lngLat = unprojectAt(e.clientX, e.clientY)
        groundMarkerProps.onGroundMarkerAdd(lngLat.lng, lngLat.lat)
      } else if (types.includes(NO_GPS_PHOTO_DRAG_TYPE)) {
        if (!onNoGpsPhotoPlaced) return
        const photoId = dt.getData(NO_GPS_PHOTO_DRAG_TYPE)
        if (!photoId) return
        e.preventDefault()
        const lngLat = unprojectAt(e.clientX, e.clientY)
        onNoGpsPhotoPlaced(photoId, lngLat.lng, lngLat.lat)
      }
    }
    canvas.addEventListener('dragover', onDragOver)
    canvas.addEventListener('drop', onDrop)
    return () => {
      canvas.removeEventListener('dragover', onDragOver)
      canvas.removeEventListener('drop', onDrop)
    }
  }, [isMapLoaded, onMarkerAdd, groundMarkerProps, onNoGpsPhotoPlaced])

  // No MapGL.onClick / interactiveLayerIds needed in the
  // "every-photo-is-a-Marker" model — clicks land directly on the
  // <Marker> div, not on a GeoJSON layer feature.

  // Close the photo popup ONLY when the active marker disappears entirely
  // (deleted elsewhere). We must NOT close on flag/label transitions —
  // including reject — because clicking a rejected row in the side panel
  // re-opens its popup so the user can un-reject it; closing on reject breaks
  // that. Rejecting *via this popup* is dismissed by the explicit onReject
  // handler below, not here.
  useEffect(() => {
    if (shouldClearActivePhoto(props.markers ?? [], activePhotoMarkerId)) {
      setActivePhotoMarkerId(null)
    }
  }, [props.markers, activePhotoMarkerId, setActivePhotoMarkerId])

  const uploadedGeojson = useMemo(() => {
    return geojsonOverlays?.find((o) => o.id === 'uploaded-geojson')?.data
  }, [geojsonOverlays])

  function computeBbox(geojson: GeoJSON | null | undefined): [[number, number], [number, number]] | null {
    if (!geojson) return null
    let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity

    function processPosition(pos: Position | Position[] | Position[][] | Position[][][]) {
      if (!Array.isArray(pos)) return
      if (typeof pos[0] === 'number' && typeof pos[1] === 'number') {
        const lng = pos[0] as number
        const lat = pos[1] as number
        if (Number.isFinite(lng) && Number.isFinite(lat)) {
          if (lng < minLng) minLng = lng
          if (lat < minLat) minLat = lat
          if (lng > maxLng) maxLng = lng
          if (lat > maxLat) maxLat = lat
        }
        return
      }
      for (const p of pos as Position[] | Position[][] | Position[][][]) processPosition(p)
    }

    function processGeometry(geom: Geometry | null | undefined) {
      if (!geom) return
      if (geom.type === 'GeometryCollection') {
        for (const g of geom.geometries) processGeometry(g)
        return
      }
      processPosition(geom.coordinates)
    }

    if (geojson.type === 'FeatureCollection') {
      for (const f of geojson.features) processGeometry(f.geometry)
    } else if (geojson.type === 'Feature') {
      processGeometry(geojson.geometry)
    } else {
      processGeometry(geojson)
    }

    if (!Number.isFinite(minLng) || !Number.isFinite(minLat) || !Number.isFinite(maxLng) || !Number.isFinite(maxLat)) {
      return null
    }
    return [[minLng, minLat], [maxLng, maxLat]]
  }

  useEffect(() => {
    if (!isMapLoaded || !uploadedGeojson) return
    const bounds = computeBbox(uploadedGeojson)
    const ref = mapRef.current
    if (!bounds || !ref) return

    // If it's a single point, fly to it with a high zoom
    const isPoint = bounds[0][0] === bounds[1][0] && bounds[0][1] === bounds[1][1]
    if (isPoint) {
      ref.flyTo({ center: bounds[0] as LngLatLike, zoom: 18, duration: 600 })
      return
    }
    ref.fitBounds(bounds as LngLatBoundsLike, { padding: 40, maxZoom: 19, duration: 600 })
  }, [isMapLoaded, uploadedGeojson])

  // Only block the map when the currently selected style *needs* a Mapbox
  // token we don't have. Non-mapbox styles (OSM, Mapy.cz, ESRI) work with
  // no token, so we must not show the "configure token" wall for them.
  const needsToken = !mapboxAccessToken && typeof mapStyle === 'string' && mapStyle.startsWith('mapbox://')

  useImperativeHandle(ref, () => ({
    async captureForPrint() {
      // Compute bbox from the track overlay
      const trackOverlay = (geojsonOverlays || []).find(ov => ov.id === 'uploaded-geojson')
      if (!trackOverlay) throw new Error('No track data to print')
      const bbox = computeBbox(trackOverlay.data)
      if (!bbox) throw new Error('Could not compute track bounds')

      // Only include track line and exact-point labels — no corridors, no gates.
      // Gates (perpendicular start lines) cluttered the printed A4 (2026-04-18 feedback).
      const printOverlayIds = new Set(['uploaded-geojson', 'exact-points'])
      const printOverlays = (geojsonOverlays || [])
        .filter(ov => printOverlayIds.has(ov.id))
        .map(ov => ({
          id: ov.id,
          data: ov.data,
          type: ov.type as 'line' | 'circle',
          paint: ov.paint,
          layout: ov.layout,
          dashedWhen: ov.dashedWhen,
        }))

      // Match the live map: rejected photos are hidden on screen, so the print
      // must skip them too — otherwise a rejected co-located variant prints a
      // stray dot at its original EXIF location next to the kept photo the user
      // dragged into place, looking like a duplicate. (isMarkerVisibleOnMap.)
      // Photo names must reach the print, not just the answer-sheet label —
      // before this the print only ever drew `m.label`, which is unset unless
      // the organizer clicked through the popup grid, so renamed photos (TP1,
      // …) printed as anonymous dots (client feedback 2026-07-23).
      const printMarkers = (props.markers || [])
        .filter(isMarkerVisibleOnMap)
        .map(m => ({
          lng: m.lng,
          lat: m.lat,
          text: buildPhotoMarkerPrintLabel(m),
        }))

      const printGroundMarkers = (props.groundMarkerProps?.groundMarkers || []).map(gm => ({
        lng: gm.lng,
        lat: gm.lat,
        type: gm.type,
      }))

      return captureMapForPrint({
        bbox: bbox as [[number, number], [number, number]],
        style: mapStyle,
        attribution: getStyleAttribution(mapStyle),
        courseCredit: trackOverlay.credit,
        accessToken: mapboxAccessToken,
        overlays: printOverlays,
        markers: printMarkers,
        groundMarkers: printGroundMarkers,
      })
    },
    flyToPhotoMarker(markerId: string) {
      const marker = props.markers?.find(m => m.id === markerId)
      if (!marker) return
      const map = mapRef.current?.getMap()
      if (!map) return
      // Picks live at subject coords; neutral/reject live at capture
      // coords. Both use lng/lat or capturedAt.lng/lat — subject is
      // initialised to capturedAt on import (ADR-007), so for unmoved
      // markers either works. Picks may have been dragged.
      const center: [number, number] = isPickFlag(marker.flag)
        ? [marker.lng, marker.lat]
        : [marker.capturedAt?.lng ?? marker.lng, marker.capturedAt?.lat ?? marker.lat]
      map.flyTo({ center, zoom: Math.max(map.getZoom(), 14), duration: 700 })
      // Also open the photo popup so the panel click is a one-step
      // action (fly + preview + actions). KML/click markers don't have
      // a photo popup — gated on photoId (NOT capturedAt) so a no-GPS
      // photo placed from the tray still opens its flag popup from the list.
      if (marker.photoId) {
        setActivePhotoMarkerId(markerId)
      }
    },
    getCenter() {
      const map = mapRef.current?.getMap()
      if (!map) return null
      const c = map.getCenter()
      return { lng: c.lng, lat: c.lat }
    },
  }), [geojsonOverlays, props.markers, props.groundMarkerProps?.groundMarkers, mapStyle, mapboxAccessToken, setActivePhotoMarkerId])

  if (needsToken) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: '100%', height: '100%',
        color: '#1A202C', background: '#F8FAFC',
        textAlign: 'center', padding: 24
      }}>
        <div style={{ maxWidth: 400 }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🗺️</div>
          <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 12 }}>{t('errors.mapboxTokenRequired')}</div>
          <div style={{ fontSize: 14, color: '#4A5568', lineHeight: 1.6, marginBottom: 20 }}>
            {t('errors.mapboxTokenDescription')}
          </div>
          {isWindowsApp() ? (
            <button
              onClick={() => window.electronAPI?.openMapboxSettings?.()}
              style={{
                padding: '12px 24px',
                fontSize: 15,
                fontWeight: 500,
                background: '#1976D2',
                color: 'white',
                border: 'none',
                borderRadius: 8,
                cursor: 'pointer'
              }}
            >
              {t('errors.configureToken')}
            </button>
          ) : (
            <div style={{ fontSize: 13, color: '#718096' }}>
              {t('errors.setTokenWeb')}
            </div>
          )}
          <div style={{ marginTop: 16 }}>
            <a
              href="https://mapbox.com"
              target="_blank"
              rel="noopener noreferrer"
              style={{ fontSize: 13, color: '#1976D2', textDecoration: 'none' }}
            >
              {t('errors.getTokenLink')}
            </a>
          </div>
        </div>
      </div>
    )
  }

  return (
    <>
    <MapGL
      mapStyle={mapStyle}
      mapboxAccessToken={mapboxAccessToken}
      {...preserveDrawingBufferProps}
      // Mapbox GL reads this one, and only its own type knows it.
      {...LABEL_OPTIONS as object}
      onError={tileEvents.onError}
      onSourceData={tileEvents.onSourceData}
      // Built-in keyboard handler off: it only works while the canvas has
      // focus and would double-handle keys next to our window-level
      // Google-Earth-style handler above (see keyboardNav.ts).
      keyboard={false}
      initialViewState={{ longitude: 14.42076, latitude: 50.08804, zoom: 6 }}
      style={{ width: '100%', height: '100%' }}
      onLoad={() => setIsMapLoaded(true)}
      // Keep the local bearing in sync so the reset-to-north compass can rotate
      // its needle and show/hide itself. Bail when the rounded value is
      // unchanged to avoid a re-render on every drag-rotate frame.
      onMove={(e) => {
        const b = e.viewState.bearing ?? 0
        setBearing(prev => (Math.round(prev) === Math.round(b) ? prev : b))
      }}
      // A click on the empty map (not a marker — those are DOM overlays and
      // don't raise the map's `click`) clears any pending compare selection,
      // the same way clicking off a selection deselects elsewhere.
      onClick={() => { if (selectedPhotoMarkerIds.length) clearPhotoSelection() }}
      ref={mapRef}
    >
      {geojsonOverlays?.map((ov) => (
        <Source id={ov.id} key={ov.id} type="geojson" data={ov.data}>
          {ov.type === 'line' && lineLayers(ov).map(layer => <Layer key={layer.id} {...layer as LayerProps} />)}
          {ov.type === 'fill' && (
            <Layer id={`${ov.id}-fill`} type="fill" paint={{ 'fill-color': '#1d4ed8', 'fill-opacity': 0.25, ...(ov.paint || {}) }} layout={ov.layout ?? {}} />
          )}
          {ov.type === 'circle' && [
            // Optional visible dots
            <Layer 
              key={`${ov.id}-circles`}
              id={`${ov.id}-circles`} 
              type="circle"
              paint={{ 'circle-radius': 0, 'circle-color': '#000000', ...(ov.paint || {}) }}
            />,
            // Labels
            <Layer 
              key={`${ov.id}-labels`}
              id={`${ov.id}-labels`} 
              type="symbol" 
              paint={{ 'text-color': '#000000', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }} 
              layout={{ 
                'text-field': ['get', 'name'], 
                'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'], 
                'text-size': 16, 
                'text-offset': [0, -2],
                'text-anchor': 'bottom',
                ...(ov.layout ?? {}) 
              }} 
            />
          ]}
        </Source>
      ))}
      {geojsonOverlays?.map(ov => ov.credit && <Credit key={ov.credit} text={ov.credit} />)}
      {/* Photo overlay layers: ghost dot at captured location + dashed
          line back to the live subject pin. Both only emit features for
          photos the user has dragged (capturedAt ≠ lng/lat). Unmoved
          photos see only their live <Marker> pin. */}
      {props.markers && <CaptureDotsLayer markers={props.markers} />}
      {/* Auto-fan leader lines: thin spokes from each overlapping cluster's
          centroid out to the fanned dots, so a stack of photos at one point
          reads as "these N belong here". Sits below the DOM markers (GL is
          always under react-map-gl <Marker> elements), so no z-fighting. */}
      {photoFan.leaders.features.length > 0 && (
        <Source id="photo-fan-leaders" type="geojson" data={photoFan.leaders}>
          <Layer
            id="photo-fan-leaders"
            type="line"
            paint={{
              'line-color': '#888888',
              'line-width': 1,
              'line-opacity': 0.7,
            }}
          />
        </Source>
      )}
      {/* "Compare N" pill at each fanned cluster's centroid — the screen-space
          centroid where the leader lines converge (no dot sits there, since
          dots fan outward). Click compares the cluster's photos: ≤3 opens the
          side-by-side modal directly; >3 drops them into the selection so the
          floating bar can trim to 3. Only shown when comparison is wired. */}
      {props.onCompareVariants && photoFan.clusters.map(c => (
        <Marker
          key={`fan-pill-${c.ids.join('-')}`}
          longitude={c.centroidLngLat.lng}
          latitude={c.centroidLngLat.lat}
          style={FAN_PILL_MARKER_STYLE}
        >
          <button
            type="button"
            title={t('photo.map.comparePill')}
            onClick={(e) => {
              e.stopPropagation()
              compareOrSelect(markersByIdForCompare(c.ids))
            }}
            style={FAN_PILL_BUTTON_STYLE}
          >⇄ {c.ids.length}</button>
        </Marker>
      ))}
      {/* KML / click-placed markers — existing render path. Photo
          markers (m.photoId !== undefined) are handled in the photo-
          pin block below to keep the click + popup semantics distinct
          (photo popup vs KML label picker). */}
      {props.markers?.filter(m => !m.photoId).map(m => {
        const pos = liveDragPos(m.id, m.lng, m.lat)
        return (
        <React.Fragment key={m.id}>
          <Marker
            longitude={pos.lng}
            latitude={pos.lat}
          >
            <MarkerDragHandle
              controller={dragController}
              id={m.id}
              lng={m.lng}
              lat={m.lat}
              // Drag: update position then open the popup (parity with the old
              // native onDragEnd). Tap: just open the popup.
              onCommit={(lng, lat) => { props.onMarkerDragEnd?.(m.id, lng, lat); props.onMarkerClick?.(m.id) }}
              onClick={() => props.onMarkerClick?.(m.id)}
            >
              <div style={{
                width: LIVE_MARKER_DOT_PX,
                height: LIVE_MARKER_DOT_PX,
                borderRadius: LIVE_MARKER_DOT_BORDER_RADIUS_PX,
                background: '#FFFF00',
                border: '1px solid #333333',
                cursor: 'pointer',
                position: 'relative'
              }} />
              {/* Letter label near the marker */}
              {m.label && (
                <div style={{
                  position: 'absolute',
                  transform: 'translate(10px, -6px)',
                  background: 'rgba(255,255,255,0.85)',
                  borderRadius: 4,
                  padding: '1px 4px',
                  fontSize: 14,
                  lineHeight: '18px',
                  fontWeight: 600,
                  color: '#111',
                  border: '1px solid #e5e7eb'
                }}>{m.label}</div>
              )}
            </MarkerDragHandle>
          </Marker>
          {props.activeMarkerId === m.id && (
            <Popup longitude={m.lng} latitude={m.lat} anchor="top" closeButton={true} closeOnMove={false}
              onClose={() => props.onMarkerClick?.(null)}
            >
              <div style={{ minWidth: 220, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ fontSize: 12, color: '#374151' }}>{t('popup.name')}</label>
                <input
                  type="text"
                  value={m.name}
                  onChange={(e) => props.onMarkerNameChange?.(m.id, e.target.value.slice(0, 30))}
                  placeholder={t('photo.renamePlaceholder')}
                  style={{
                    padding: '6px 8px',
                    border: '1px solid #cbd5e1',
                    borderRadius: 6,
                    fontSize: 14
                  }}
                />
                {/* Distance info */}
                <div style={{ fontSize: 12, color: '#374151' }}>
                  {props.markerDistanceNmById && props.markerDistanceNmById[m.id] != null
                    ? (<span>{t('popup.distance', { nm: props.markerDistanceNmById[m.id]!.toFixed(2) })}</span>)
                    : (<span>{t('popup.outside')}</span>)}
                </div>
                <div style={{ fontSize: 12, color: '#374151', marginTop: 6 }}>{t('popup.label')}</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 6 }}>
                  {(props.availableLabels ?? ALL_PHOTO_LABELS).map((L) => {
                    const used = (props.usedLabels || []).includes(L)
                    const isCurrent = m.label === L
                    const disabled = used && !isCurrent
                    return (
                      <button
                        key={L}
                        onClick={() => !disabled && props.onMarkerLabelChange?.(m.id, L)}
                        disabled={disabled}
                        title={disabled ? t('photo.popup.labelUsed') : `${t('photo.popup.labelSet')} ${L}`}
                        style={{
                          padding: '4px 0',
                          borderRadius: 6,
                          border: '1px solid #cbd5e1',
                          background: isCurrent ? '#1d4ed8' : '#ffffff',
                          color: isCurrent ? '#ffffff' : (disabled ? '#9ca3af' : '#111827'),
                          cursor: disabled ? 'not-allowed' : 'pointer',
                          fontWeight: 600,
                          fontSize: 12
                        }}
                      >{L}</button>
                    )
                  })}
                </div>
                {confirmDeleteForId === m.id ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 6 }}>
                    <div style={{ fontSize: 12, color: '#374151' }}>{t('popup.confirmDelete')}</div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        onClick={() => setConfirmDeleteForId(null)}
                        style={{
                          padding: '6px 10px',
                          borderRadius: 6,
                          border: '1px solid #e5e7eb',
                          background: '#ffffff',
                          color: '#111827',
                          cursor: 'pointer',
                          fontSize: 13
                        }}
                      >
                        {t('popup.cancel')}
                      </button>
                      <button
                        onClick={() => { props.onMarkerDelete?.(m.id); setConfirmDeleteForId(null); props.onMarkerClick?.(null) }}
                        style={{
                          background: '#ef4444',
                          color: 'white',
                          border: 'none',
                          borderRadius: 6,
                          padding: '6px 10px',
                          fontSize: 13,
                          cursor: 'pointer'
                        }}
                      >
                        {t('popup.delete')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                    <button
                      onClick={() => props.onMarkerLabelClear?.(m.id)}
                      style={{
                        padding: '6px 10px',
                        borderRadius: 6,
                        border: '1px solid #e5e7eb',
                        background: '#ffffff',
                        color: '#111827',
                        cursor: 'pointer',
                        fontSize: 13
                      }}
                    >
                      {t('popup.clear')}
                    </button>
                    <button
                      onClick={() => setConfirmDeleteForId(m.id)}
                      style={{
                        background: '#ef4444',
                        color: 'white',
                        border: 'none',
                        borderRadius: 6,
                        padding: '6px 10px',
                        fontSize: 13,
                        cursor: 'pointer'
                      }}
                    >
                      {t('popup.delete')}
                    </button>
                    <button
                      onClick={() => props.onMarkerClick?.(null)}
                      style={{
                        padding: '6px 10px',
                        borderRadius: 6,
                        border: '1px solid #1d4ed8',
                        background: '#1d4ed8',
                        color: '#ffffff',
                        cursor: 'pointer',
                        fontSize: 13
                      }}
                    >
                      {t('popup.ok')}
                    </button>
                  </div>
                )}
              </div>
            </Popup>
          )}
        </React.Fragment>
        )
      })}
      {/* Photo markers — every photo is draggable. Pin position is the
          subject (m.lng/lat); fill is solid when the user has moved the
          marker away from its EXIF capture spot (= processed), hollow
          when still at the capture point (= awaiting placement).
          Click → photo popup (Phase 5). Drag → onMarkerDragEnd updates
          subject coords. The ghost dot + dashed line in
          PhotoOverlayLayers render only for moved photos.
          Rejected photos (flag='reject') are hidden from the map
          entirely — they remain in the list's "Odmítnuté" group as the
          undo path. Variant resolution (Phase 12) reuses this.

          The pin itself lives in PhotoMarkerPin (memoized): this loop only
          derives per-marker VALUES, so a render caused by one dragging pin,
          one fan frame or an unrelated App state change re-renders only the
          pins whose values actually changed. `key` must stay `m.id` alone —
          any other key remounts the pin's MarkerDragHandle mid-drag and drops
          its native pointerdown listener. */}
      {props.markers?.filter(isPhotoMarkerVisible).map(m => {
        const dragging = draggingId === m.id
        // undefined when this marker isn't part of a fanned cluster → 0/0.
        const fan = photoFan.offsets.get(m.id)
        return (
          <PhotoMarkerPin
            key={m.id}
            id={m.id}
            lng={m.lng}
            lat={m.lat}
            liveLng={dragging ? activeDrag!.lng : m.lng}
            liveLat={dragging ? activeDrag!.lat : m.lat}
            label={m.label}
            flag={m.flag}
            moved={isPhotoMoved(m)}
            isActive={activePhotoMarkerId === m.id}
            isSelected={selectedIdSet.has(m.id)}
            isDragging={dragging}
            fanDx={fan ? fan[0] : 0}
            fanDy={fan ? fan[1] : 0}
            controller={dragController}
            onDragEnd={onMarkerDragEnd}
            onClick={handlePhotoMarkerClick}
          />
        )
      })}
      {/* Set-break marker — a scissors badge pinned at the chosen route turning
          point, read-only confirmation of where set 2 starts (set from the
          panel selector). */}
      {props.setBreakWaypointCoord && (
        <Marker longitude={props.setBreakWaypointCoord[0]} latitude={props.setBreakWaypointCoord[1]} style={{ zIndex: 1 }}>
          <div style={{
            background: '#0891b2',
            color: '#ffffff',
            borderRadius: '50%',
            width: 20,
            height: 20,
            fontSize: 12,
            lineHeight: '20px',
            textAlign: 'center',
            border: '2px solid #ffffff',
            boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
            pointerEvents: 'none',
          }}>✂</div>
        </Marker>
      )}
      {/* Ground markers */}
      {props.groundMarkerProps?.groundMarkers.map(gm => {
        const gmp = props.groundMarkerProps!
        const Icon = GROUND_MARKER_ICON[gm.type]
        // Defense in depth: a persisted session with an unknown type would crash React here
        // without this guard. Session load already runs sanitizeGroundMarkers, but any future
        // code path that bypasses that validation (KML import, tests, migrations) is covered.
        if (!Icon) {
          console.error('[MapProviderView] Unknown ground marker type in session:', gm.type, gm.id)
          return null
        }
        const pos = liveDragPos(gm.id, gm.lng, gm.lat)
        return (
          <React.Fragment key={`gm-${gm.id}`}>
            <Marker
              longitude={pos.lng}
              latitude={pos.lat}
            >
              <MarkerDragHandle
                controller={dragController}
                id={gm.id}
                lng={gm.lng}
                lat={gm.lat}
                // Drag → move then open the type picker; tap → just open it
                // (parity with the old native handlers).
                onCommit={(lng, lat) => { gmp.onGroundMarkerDragEnd(gm.id, lng, lat); gmp.onGroundMarkerClick(gm.id) }}
                onClick={() => gmp.onGroundMarkerClick(gm.id)}
              >
                <div style={{
                  width: LIVE_MARKER_DOT_PX,
                  height: LIVE_MARKER_DOT_PX,
                  borderRadius: LIVE_MARKER_DOT_BORDER_RADIUS_PX,
                  background: '#FF9800',
                  border: '1px solid #333333',
                  cursor: 'pointer',
                  position: 'relative'
                }} />
                {/* Type icon label near the marker */}
                <div style={{
                  position: 'absolute',
                  transform: 'translate(10px, -6px)',
                  background: 'rgba(255,255,255,0.9)',
                  borderRadius: 4,
                  padding: '2px',
                  border: '1px solid #e5e7eb',
                  display: 'flex',
                  alignItems: 'center',
                }}>
                  <Icon size={LIVE_GROUND_MARKER_ICON_PX} />
                </div>
              </MarkerDragHandle>
            </Marker>
            {gmp.activeGroundMarkerId === gm.id && (
              <Popup longitude={gm.lng} latitude={gm.lat} anchor="top" closeButton closeOnMove={false}
                onClose={() => gmp.onGroundMarkerClick(null)}
              >
                <div style={{ minWidth: 200, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 12, color: '#374151' }}>{t('groundPopup.type')}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 4 }}>
                    {GROUND_MARKER_TYPES.map(type => {
                      const TypeIcon = GROUND_MARKER_ICON[type]
                      const isCurrent = gm.type === type
                      return (
                        <button
                          key={type}
                          onClick={() => gmp.onGroundMarkerTypeChange(gm.id, type)}
                          title={t(`groundTypes.${type}`)}
                          style={{
                            padding: 4,
                            borderRadius: 6,
                            border: isCurrent ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                            background: isCurrent ? '#eff6ff' : '#ffffff',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <TypeIcon size={20} />
                        </button>
                      )
                    })}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                    <button
                      onClick={() => { gmp.onGroundMarkerDelete(gm.id); gmp.onGroundMarkerClick(null) }}
                      style={{
                        background: '#ef4444', color: 'white', border: 'none', borderRadius: 6,
                        padding: '6px 10px', fontSize: 13, cursor: 'pointer'
                      }}
                    >
                      {t('popup.delete')}
                    </button>
                    <button
                      onClick={() => gmp.onGroundMarkerClick(null)}
                      style={{
                        padding: '6px 10px', borderRadius: 6, border: '1px solid #1d4ed8',
                        background: '#1d4ed8', color: '#ffffff', cursor: 'pointer', fontSize: 13
                      }}
                    >
                      {t('popup.ok')}
                    </button>
                  </div>
                </div>
              </Popup>
            )}
          </React.Fragment>
        )
      })}
      {/* Phase 5 photo-marker popup. Mounted when ANY photo marker is active
          (an EXIF capture dot OR a no-GPS photo placed from the tray) and the
          parent provides photo storage + handlers. Gated on photoId — NOT
          capturedAt — so no-GPS placements (which never carry capturedAt) still
          get the Track/TP/Skip/Reject + label UI. The retained photoId clause
          keeps KML/click-placed markers (no photoId) popup-free. */}
      {(() => {
        if (!activePhotoMarkerId) return null
        if (!props.photoStorage || !props.photoDir) return null
        if (!props.onPhotoIncludeTrack || !props.onPhotoIncludeTurning || !props.onPhotoSkip || !props.onPhotoReject) return null
        const marker = props.markers?.find(m => m.id === activePhotoMarkerId)
        if (!marker || !marker.photoId) return null
        const popupId = activePhotoMarkerId
        // When the active marker is fanned, shift the popup by the same pixel
        // offset so its tail points at the fanned dot the user clicked rather
        // than the (now-empty) true GPS point under the cluster. `resolveFanOffset`
        // returns [0,0] (never undefined) when un-fanned — the <Popup> wrapper has
        // the same falsy-offset-ignored bug as <Marker> (see markerOffset.ts).
        const fanOffset = resolveFanOffset(photoFan.offsets.get(popupId))
        return (
          <Popup
            longitude={marker.lng}
            latitude={marker.lat}
            anchor="top"
            offset={fanOffset}
            closeButton
            closeOnMove={false}
            // Default Mapbox Popup auto-closes on any map click, which
            // races setActivePhotoMarkerId when the user clicks a
            // different marker — net state ends up null and the popup
            // appears stuck. closeOnClick=false lets the React state be
            // the single source of truth for popup visibility.
            closeOnClick={false}
            onClose={() => setActivePhotoMarkerId(null)}
            maxWidth="240px"
          >
            <PhotoMarkerPopup
              photoId={marker.photoId}
              filename={marker.displayName ?? marker.name}
              originalFilename={marker.displayName ? marker.name : undefined}
              timestamp={marker.capturedAt?.timestamp}
              flag={marker.flag}
              storage={props.photoStorage}
              photosDir={props.photoDir}
              label={marker.label}
              availableLabels={props.availableLabels}
              usedLabels={props.usedLabels}
              onLabelChange={(L) => props.onMarkerLabelChange?.(popupId, L)}
              onLabelClear={() => props.onMarkerLabelClear?.(popupId)}
              onIncludeTrack={() => {
                props.onPhotoIncludeTrack?.(popupId)
                // Keep the popup open after picking — user often wants
                // to assign a label right after. Was: closed.
              }}
              onIncludeTurning={() => {
                props.onPhotoIncludeTurning?.(popupId)
              }}
              onSkip={() => {
                props.onPhotoSkip?.(popupId)
                setActivePhotoMarkerId(null)
              }}
              onReject={() => {
                props.onPhotoReject?.(popupId)
                setActivePhotoMarkerId(null)
              }}
              onPreview={props.onPhotoPreview ? () => props.onPhotoPreview?.(marker.photoId!) : undefined}
            />
          </Popup>
        )
      })()}
      {/* Phase 14 — provisional no-GPS placement: a draggable pin at the map
          center whose popup commits the photo to a chosen category. The photo
          stays in "Bez GPS" until a category button is pressed; closing the
          popup cancels. Distinct dashed ring marks it as not-yet-placed. */}
      {(() => {
        const prov = props.provisionalPlacement
        if (!prov) return null
        if (!props.photoStorage || !props.photoDir) return null
        const provPos = liveDragPos('provisional-placement', prov.lng, prov.lat)
        return (
          <React.Fragment key="provisional-placement">
            <Marker
              longitude={provPos.lng}
              latitude={provPos.lat}
            >
              <MarkerDragHandle
                controller={dragController}
                id="provisional-placement"
                lng={prov.lng}
                lat={prov.lat}
                onCommit={(lng, lat) => props.onProvisionalDrag?.(lng, lat)}
              >
                <div style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: 'rgba(25,118,210,0.25)',
                  border: '2px dashed #1976d2',
                  boxShadow: '0 0 0 3px rgba(255,255,255,0.9)',
                  cursor: 'grab',
                }} />
              </MarkerDragHandle>
            </Marker>
            <Popup
              longitude={provPos.lng}
              latitude={provPos.lat}
              anchor="top"
              closeButton
              closeOnMove={false}
              closeOnClick={false}
              onClose={() => props.onProvisionalCancel?.()}
              maxWidth="240px"
            >
              <PhotoMarkerPopup
                photoId={prov.photoId}
                filename={prov.filename}
                storage={props.photoStorage}
                photosDir={props.photoDir}
                onIncludeTrack={() => props.onProvisionalCommit?.('pick-track')}
                onIncludeTurning={() => props.onProvisionalCommit?.('pick-turning')}
                onSkip={() => props.onProvisionalCommit?.(null)}
                onReject={() => props.onProvisionalCommit?.('reject')}
              />
            </Popup>
          </React.Fragment>
        )
      })()}
      <PhotoMapAirspace
        map={isMapLoaded ? mapRef.current?.getMap() as unknown as React.ComponentProps<typeof PhotoMapAirspace>['map'] ?? null : null}
        // The course is the lowest of what is drawn here, so the areas lie under all of it.
        beforeId={geojsonOverlays?.some(({ id }) => id === 'uploaded-geojson') ? 'uploaded-geojson-line' : undefined}
        onReload={props.onReload} board={noticeBoard}
      />
      {/* Reset-to-north compass — appears only when the map is rotated. The
          needle rotates by -bearing so "N" keeps pointing at true north as the
          map turns; clicking eases the bearing back to 0 (so does the N key). */}
      {isRotated && (
        <button
          type="button"
          onClick={resetNorth}
          aria-label={t('photo.map.resetNorth')}
          title={t('photo.map.resetNorthTooltip')}
          style={{
            position: 'absolute', top: 60, left: 12, zIndex: 25, // under the airspace button
            width: 40, height: 40, borderRadius: '50%', border: 'none',
            background: 'rgba(33,33,33,0.94)', color: '#fff', cursor: 'pointer',
            boxShadow: '0 2px 10px rgba(0,0,0,0.4)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 0,
          }}
        >
          <span style={{
            display: 'inline-flex', flexDirection: 'column', alignItems: 'center',
            transform: `rotate(${-bearing}deg)`, transition: 'transform 120ms linear',
            lineHeight: 1,
          }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#ff5252' }}>N</span>
            <span style={{ fontSize: 14, marginTop: -2 }}>▲</span>
          </span>
        </button>
      )}
      {/* Floating compare bar — appears when ≥1 photo is map-selected
          (Ctrl/Cmd/Shift-click or via a cluster pill of >3). Enabled for 2–3;
          disabled with a hint when over the cap, mirroring the side panel. */}
      {props.onCompareVariants && selectedCompareMarkers.length >= 1 && (() => {
        const n = selectedCompareMarkers.length
        const tooMany = n > MAX_COMPARE_VARIANTS
        const ready = n >= 2 && !tooMany
        return (
          <div style={{
            position: 'absolute',
            bottom: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 30,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: 'rgba(33,33,33,0.94)',
            color: '#ffffff',
            padding: '8px 10px 8px 14px',
            borderRadius: 24,
            boxShadow: '0 2px 10px rgba(0,0,0,0.4)',
            fontSize: 13,
          }}>
            <span style={{ fontWeight: 600 }}>
              {t('photo.list.compareSelected', { count: n })}
            </span>
            {tooMany && (
              <span style={{ color: '#ffcc80', fontSize: 12 }}>
                {t('photo.list.compareLimitTip', { max: MAX_COMPARE_VARIANTS })}
              </span>
            )}
            <button
              type="button"
              disabled={!ready}
              onClick={() => {
                if (!ready) return
                props.onCompareVariants?.(selectedCompareMarkers)
                clearPhotoSelection()
              }}
              style={{
                height: 28,
                padding: '0 14px',
                borderRadius: 14,
                border: 'none',
                background: ready ? '#9c27b0' : '#616161',
                color: '#ffffff',
                fontSize: 13,
                fontWeight: 700,
                cursor: ready ? 'pointer' : 'not-allowed',
              }}
            >⇄ {t('photo.map.compareAction')}</button>
            <button
              type="button"
              onClick={clearPhotoSelection}
              aria-label={t('photo.list.clearSelection')}
              title={t('photo.list.clearSelection')}
              style={{
                height: 28,
                width: 28,
                borderRadius: '50%',
                border: 'none',
                background: 'transparent',
                color: '#ffffff',
                fontSize: 16,
                cursor: 'pointer',
              }}
            >✕</button>
          </div>
        )
      })()}
    </MapGL>
    {props.mapStyleId && <MapCredits mapStyleId={props.mapStyleId} />}
    {/* At the top: the photos without GPS and the compare bar are at the bottom. */}
    <MapNotices
      place="top" board={noticeBoard}
      notices={baseMapNotices(baseMap, { replaced: t('photo.map.replaced'), blank: t('photo.map.blank'), retry: t('photo.map.retry'), retrying: t('photo.map.retrying') })}
    />
    </>
  )
}))
