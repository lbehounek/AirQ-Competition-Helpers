import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import type { GeoJSON } from 'geojson'
import type { MapRef, MapMouseEvent } from 'react-map-gl/mapbox'
import { Box, Button, IconButton, Paper } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import AddLocationAltIcon from '@mui/icons-material/AddLocationAlt'
import OpenWithIcon from '@mui/icons-material/OpenWith'
import RemoveIcon from '@mui/icons-material/Remove'
import ZoomOutMapIcon from '@mui/icons-material/ZoomOutMap'
import { movePoint, OSM_CREDIT, pointNames, type Airspace, type CourseDrawing, type LegOption, type LngLat } from '@airq/shared-route-network'
import { MapCredits } from '../components/MapCredits'
import type { Notice } from '../components/notices'
import { getMapboxAccessToken, getStyleForId, LABEL_OPTIONS, type MapStyleId } from '../config/mapProviders'
import { useBaseMapWatch } from '../hooks/useMapStyle'
import { creditHtml } from '../map/creditHtml'
import { applyMapKeyAction, interpretMapKey, shouldIgnoreMapKey } from '../map/keyboardNav'
import { MarkerDragHandle } from '../map/MarkerDragHandle'
import { useEdgePanDrag } from '../map/useEdgePanDrag'
import { gl, Layer, MapGL, Marker, Source } from '../mapEngine'
import { AirspaceLayers } from './airspace/AirspaceLayers'
import { boundsOf, legFeatures, linesOf, offerFeatures, photoFeatures, type PlacedPhoto } from './courseFeatures'
import { baseMapNotices } from './baseMapNotices'
import { MapNotices } from './MapNotice'
import { MAP_ROOM, SMALL_MAP, SMALL_MAP_PX, TINY_MAP } from './layout'
import { useTexts } from './texts'

/** Only devices without a precise pointer: a finger hides what it touches. */
export const TOUCH = '@media (pointer: coarse)'
/** The whole of Czechia, for a competition without anything on the map yet. */
const START = { longitude: 15.4, latitude: 49.85, zoom: 6.6 }
const OSM_LINK = creditHtml(OSM_CREDIT)
/** Room for the tools above and below what is brought into view. It has to leave some of a map 180 px high. */
const PADDING = { top: 58, bottom: 66, left: 40, right: 40 }
/** A click this near to a leg means the leg, in pixels. */
const NEAR_PX = 7
/** On a small map the credits fold into their button after this time; until then they are read. */
const CREDITS_MS = 6000
/** Under this id the drag controller knows the plus on the selected leg. No point has it. */
const INSERTING = 'insert'
const LINE_LAYOUT = { 'line-join': 'round', 'line-cap': 'round' } as const

/** What the screen can ask of the map. */
export interface CourseMapHandle {
  /** The place under the crosshair. */
  centre: () => LngLat | null
  /** Bring places into view, if any of them is out of it. */
  show: (places: readonly LngLat[]) => void
}

interface Props {
  ref: Ref<CourseMapHandle>
  drawing: CourseDrawing
  /** Number of the selected leg, -1 for none. */
  selectedLeg: number
  selectedPoint: string | null
  /** The ways offered for the selected leg. */
  offered: readonly LegOption[]
  /** Where a new point would go into the selected leg. */
  insertAt: LngLat | null
  airspace: readonly Airspace[]
  photos: readonly PlacedPhoto[]
  /** Another course to be drawn over, in grey. */
  behind?: GeoJSON | null
  mapStyleId: MapStyleId
  /** A click adds a point. */
  adding: boolean
  /** Show the crosshair, because something is about to happen at the centre. */
  aiming: boolean
  onAiming: (aiming: boolean) => void
  /** A click on the map away from the course. */
  onPlace: (at: LngLat) => void
  onAddAtCentre: () => void
  onPickLeg: (leg: number, at: LngLat) => void
  onPickPoint: (id: string) => void
  onMove: (id: string, at: LngLat) => void
  onInsert: (at: LngLat) => void
  /** Notices that belong over the map. */
  notices: readonly Notice[]
  /** Tools of the map in its corner, such as the choice of the base map. */
  tools?: ReactNode
}

/**
 * The map of the drawing: a click adds a point or selects a leg, points are dragged, and the
 * keyboard moves the map under a crosshair. It keeps nothing about the course; every change
 * goes out through the callbacks. For screen readers the panel is the way to the course, so
 * the points on the map are hidden from them.
 */
export function CourseMap({
  ref, drawing, selectedLeg, selectedPoint, offered, insertAt, airspace, photos, behind, mapStyleId, adding, aiming, onAiming,
  onPlace, onAddAtCentre, onPickLeg, onPickPoint, onMove, onInsert, notices, tools,
}: Props) {
  const { t } = useTexts()
  const mapRef = useRef<MapRef | null>(null)
  const [map, setMap] = useState<MapRef | null>(null)
  const takeMap = useCallback((made: MapRef | null) => { mapRef.current = made; setMap(made) }, [])
  const { activeDrag, controller } = useEdgePanDrag(mapRef)
  const style = getStyleForId(mapStyleId)
  const baseMap = useBaseMapWatch(mapRef, style), { events } = baseMap
  // What the library says to screen readers; each of the two knows some of the names only.
  const words: Record<string, string> = { 'Map.Title': t('map.label'), 'Marker.Title': t('map.marker'), 'AttributionControl.ToggleAttribution': t('map.credits') }

  // While a point is held, its legs follow it as straight lines; nothing is stored or searched yet.
  const shown = useMemo(
    () => (activeDrag ? movePoint(drawing, activeDrag.id, [activeDrag.lng, activeDrag.lat]) : drawing),
    [drawing, activeDrag],
  )
  const names = pointNames(shown)
  const lines = useMemo(() => legFeatures(shown, selectedLeg), [shown, selectedLeg])
  const offers = useMemo(() => offerFeatures(activeDrag ? [] : offered), [activeDrag, offered])
  const dots = useMemo(() => photoFeatures(photos), [photos])
  const oldLines = useMemo(() => linesOf(behind), [behind])

  const show = useCallback((places: readonly LngLat[], always = false) => {
    const bounds = boundsOf(places), view = mapRef.current?.getBounds()
    if (!bounds || !view || (!always && places.every(([lng, lat]) => view.contains([lng, lat])))) return
    mapRef.current!.fitBounds(bounds as [[number, number], [number, number]], { padding: PADDING, maxZoom: 13, duration: 400 })
  }, [])
  useImperativeHandle(ref, () => ({
    centre: () => {
      const centre = mapRef.current?.getCenter()
      return centre ? [centre.lng, centre.lat] : null
    },
    show,
  }), [show])

  // The keys of the map work wherever the focus is, as in photo placement. The panel can
  // so move the map under the crosshair without leaving the button that uses it.
  useEffect(() => {
    if (!map) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (shouldIgnoreMapKey(event)) return
      const action = interpretMapKey(event)
      // A course is drawn with the north up; the map does not turn here.
      if (action?.type !== 'pan' && action?.type !== 'zoom') return
      event.preventDefault()
      applyMapKeyAction(map.getMap(), action)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [map])

  useEffect(() => {
    if (!map) return
    const scale = new gl.ScaleControl({ unit: 'nautical' }), made = map.getMap()
    made.addControl(scale, 'bottom-left')
    made.touchZoomRotate.disableRotation()
    // Both libraries fold the credits only when the map is dragged, and a course is drawn by taps.
    const fold = () => {
      const box = made.getContainer()
      if (box.clientWidth > SMALL_MAP_PX) return
      for (const library of ['maplibregl', 'mapboxgl']) box.querySelector(`.${library}-compact-show`)?.classList.remove(`${library}-compact-show`)
    }
    const folding = setTimeout(fold, CREDITS_MS)
    made.on('click', fold)
    return () => { clearTimeout(folding); made.off('click', fold); made.removeControl(scale) }
  }, [map])

  const onClick = (event: MapMouseEvent) => {
    const { x, y } = event.point, at: LngLat = [event.lngLat.lng, event.lngLat.lat]
    const made = event.target
    const [hit] = made.getLayer('course-casing')
      ? made.queryRenderedFeatures([[x - NEAR_PX, y - NEAR_PX], [x + NEAR_PX, y + NEAR_PX]], { layers: ['course-casing'] }) : []
    if (hit) onPickLeg(Number(hit.properties?.index), at)
    else onPlace(at)
  }

  const zoom = (delta: number) => { if (map) applyMapKeyAction(map.getMap(), { type: 'zoom', delta }) }
  /** With the lines, because a way often goes around farther than its points. */
  const everything = (): LngLat[] => [...drawing.points.map(({ at }) => at), ...drawing.legs.flatMap(({ line }) => line), ...photos.map(({ lng, lat }): LngLat => [lng, lat]), ...oldLines.features.flatMap(({ geometry }) => geometry.coordinates.map(([lng, lat]): LngLat => [lng, lat]))]
  const [startBounds] = useState(() => boundsOf(everything()))
  const isMapy = mapStyleId === 'mapy-basic' || mapStyleId === 'mapy-aerial'
  /** The handle goes to the side of the point where the map has more room. */
  const handleSide = (at: LngLat) => (map && map.project([at[0], at[1]]).x > map.getContainer().clientWidth / 2 ? -1 : 1)
  const heldOr = (id: string, at: LngLat): LngLat => (activeDrag?.id === id ? [activeDrag.lng, activeDrag.lat] : at)

  return (
    <Box
      role="region" aria-label={t('map.label')}
      sx={{
        ...MAP_ROOM, position: 'absolute', inset: 0,
        '& canvas': { cursor: adding ? 'crosshair' : undefined },
        // The logo of the map lies in the same corner as the scale.
        '& .maplibregl-ctrl-bottom-left, & .mapboxgl-ctrl-bottom-left': { bottom: isMapy ? 36 : 0 },
        '& .maplibregl-ctrl-attrib, & .mapboxgl-ctrl-attrib': { fontSize: 11 },
        // No room for it beside the logo and the button; the lengths of the legs are in the list.
        [SMALL_MAP]: {
          '& .maplibregl-ctrl-scale, & .mapboxgl-ctrl-scale': { display: 'none' },
          // While the credits are open they must be readable, so they go over the button.
          '& .maplibregl-ctrl-bottom-right, & .mapboxgl-ctrl-bottom-right': { zIndex: 3 },
        },
      }}
    >
      <MapGL
        ref={takeMap} mapStyle={style} mapboxAccessToken={getMapboxAccessToken() || undefined}
        // Mapbox GL reads this one, and its type is the only thing about it both wrappers do not share.
        {...LABEL_OPTIONS as object}
        initialViewState={startBounds
          ? { bounds: startBounds as [[number, number], [number, number]], fitBoundsOptions: { padding: PADDING, maxZoom: 12 } } : START}
        style={{ width: '100%', height: '100%' }}
        keyboard={false} dragRotate={false} pitchWithRotate={false} touchPitch={false}
        locale={words}
        onClick={onClick} onError={events.onError} onSourceData={events.onSourceData}
      >
        {/* A thin veil over the base map, so that the course stands out of it. */}
        <Layer id="course-veil" type="background" paint={{ 'background-color': '#fff', 'background-opacity': 0.14 }} />
        {behind && (
          <Source id="course-behind" type="geojson" data={oldLines}>
            <Layer id="course-behind-line" type="line" layout={LINE_LAYOUT} paint={{ 'line-color': '#757575', 'line-width': 5, 'line-opacity': 0.55 }} />
          </Source>
        )}
        <Source id="course-offers" type="geojson" data={offers}>
          <Layer id="course-offers-line" type="line" layout={LINE_LAYOUT} paint={{ 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.5, 'line-dasharray': [1, 1.6] }} />
        </Source>
        <Source id="course" type="geojson" data={lines} attribution={OSM_LINK}>
          <Layer id="course-casing" type="line" layout={LINE_LAYOUT} paint={{ 'line-color': ['case', ['get', 'selected'], '#ffd54f', '#fff'], 'line-width': ['case', ['get', 'selected'], 12, 8] }} />
          <Layer id="course-line" type="line" filter={['==', ['get', 'look'], 'corridor']} layout={LINE_LAYOUT} paint={{ 'line-color': ['get', 'color'], 'line-width': 4.5 }} />
          {/* Dashed as in the files of the organisers: a leg without a corridor. */}
          <Layer id="course-line-scenic" type="line" filter={['==', ['get', 'look'], 'scenic']} paint={{ 'line-color': ['get', 'color'], 'line-width': 4.5, 'line-dasharray': [2.4, 1] }} />
          <Layer id="course-line-open" type="line" filter={['==', ['get', 'look'], 'open']} layout={LINE_LAYOUT} paint={{ 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [0.2, 2] }} />
        </Source>
        {/* Over the course: most photos lie so close to it that the line would hide them. */}
        <Source id="course-photos" type="geojson" data={dots}>
          <Layer id="course-photos-dot" type="circle" paint={{ 'circle-radius': 5, 'circle-color': '#757575', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 }} />
          <Layer
            id="course-photos-label" type="symbol"
            layout={{ 'text-field': ['get', 'label'], 'text-font': ['Open Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-optional': true }}
            paint={{ 'text-color': '#424242', 'text-halo-color': '#fff', 'text-halo-width': 1.4 }}
          />
        </Source>
        {map && <AirspaceLayers areas={airspace} map={map.getMap() as unknown as Parameters<typeof AirspaceLayers>[0]['map']} beforeId="course-offers-line" />}

        {insertAt && (!activeDrag || activeDrag.id === INSERTING) && (
          <Marker longitude={heldOr(INSERTING, insertAt)[0]} latitude={heldOr(INSERTING, insertAt)[1]}>
            <MarkerDragHandle controller={controller} id={INSERTING} lng={insertAt[0]} lat={insertAt[1]} onClick={() => onInsert(insertAt)} onCommit={(lng, lat) => onInsert([lng, lat])}>
              <Box aria-hidden title={t('map.insertHere')} sx={{ display: 'grid', placeItems: 'center', width: 26, height: 26, borderRadius: '50%', bgcolor: '#ffd54f', color: '#1A202C', border: '2px solid #fff', boxShadow: 2, cursor: 'copy', [TOUCH]: { width: 40, height: 40 } }}>
                <AddIcon fontSize="small" />
              </Box>
            </MarkerDragHandle>
          </Marker>
        )}
        {shown.points.map(({ id, at: [lng, lat] }, i) => {
          const isSelected = id === selectedPoint, drag = { controller, id, lng, lat, onCommit: (x: number, y: number) => onMove(id, [x, y]) }
          return [
            <Marker key={id} longitude={lng} latitude={lat} style={{ zIndex: isSelected ? 3 : 2 }}>
              <MarkerDragHandle {...drag} onClick={() => onPickPoint(id)}>
                <Box aria-hidden sx={{
                  bgcolor: isSelected ? '#1565c0' : '#fff', color: isSelected ? '#fff' : '#0d47a1', border: '3px solid #1565c0', borderRadius: '16px', px: 1, py: '2px',
                  font: '700 13px Inter, Roboto, Arial, sans-serif', whiteSpace: 'nowrap', cursor: 'grab', boxShadow: '0 1px 4px #0006', touchAction: 'none',
                }}>
                  {names[i]}
                </Box>
              </MarkerDragHandle>
            </Marker>,
            isSelected && (
              // Beside the point, so that a finger does not hide where the point is going.
              <Marker key={`${id} handle`} longitude={lng} latitude={lat} offset={[handleSide([lng, lat]) * 62, 0]} style={{ zIndex: 4 }}>
                <MarkerDragHandle {...drag}>
                  <Box aria-hidden title={t('map.dragHandle', { name: names[i] })} sx={{ display: 'none', [TOUCH]: { display: 'grid' }, placeItems: 'center', width: 44, height: 44, borderRadius: '50%', bgcolor: '#1565c0', color: '#fff', border: '2px solid #fff', boxShadow: 3, touchAction: 'none' }}>
                    <OpenWithIcon />
                  </Box>
                </MarkerDragHandle>
              </Marker>
            ),
          ]
        })}
      </MapGL>

      <MapCredits mapStyleId={mapStyleId} />
      <Paper elevation={2} sx={{ position: 'absolute', top: 8, left: 8, zIndex: 1, display: 'flex', flexDirection: 'column', '& .MuiIconButton-root': { width: 34, height: 34, borderRadius: 1, [TOUCH]: { width: 40, height: 40 } }, [SMALL_MAP]: { flexDirection: 'row', '& .MuiIconButton-root': { width: 36, height: 36 } }, [TINY_MAP]: { left: 4, '& .MuiIconButton-root': { width: 28, height: 36 } } }}>
        <IconButton aria-label={t('map.zoomIn')} title={t('map.zoomIn')} onClick={() => zoom(1)}><AddIcon fontSize="small" /></IconButton>
        <IconButton aria-label={t('map.zoomOut')} title={t('map.zoomOut')} onClick={() => zoom(-1)}><RemoveIcon fontSize="small" /></IconButton>
        {drawing.points.length + photos.length + oldLines.features.length > 1 && (
          <IconButton aria-label={t('map.fit')} title={t('map.fit')} onClick={() => show(everything(), true)}><ZoomOutMapIcon fontSize="small" /></IconButton>
        )}
      </Paper>
      {tools && <Box sx={{
        position: 'absolute', top: 8, right: 8, zIndex: 1, '& .MuiButtonGroup-root': { bgcolor: '#fff', boxShadow: 2 },
        [SMALL_MAP]: { '& .map-provider': { display: 'none' } },
        // Beside three buttons of the zoom, with two maps to choose from in each group.
        [TINY_MAP]: { right: 4, '& .MuiButton-root': { px: '3px', minWidth: 20, fontSize: 11.5 }, '& .MuiButton-startIcon': { ml: 0, mr: '3px', '& > svg': { fontSize: 16 } } },
      }}>{tools}</Box>}

      <Crosshair isVisible={aiming} onTouch={adding || selectedPoint !== null} />
      {adding && (
        <Button
          variant="contained" size="small" startIcon={<AddLocationAltIcon />} onClick={onAddAtCentre}
          onFocus={() => onAiming(true)} onBlur={() => onAiming(false)} onMouseEnter={() => onAiming(true)} onMouseLeave={() => onAiming(false)}
          sx={{
            position: 'absolute', left: '50%', bottom: 8, transform: 'translateX(-50%)', zIndex: 2, whiteSpace: 'nowrap', boxShadow: 3,
            // Beside the logo of the map, which must not be covered, and the button of the credits.
            [SMALL_MAP]: { left: 'auto', right: 40, transform: 'none', width: 'min(196px, calc(100% - 156px))', whiteSpace: 'normal', lineHeight: 1.15, fontSize: 12.5, px: 1, py: 0.5, minHeight: 40 },
            // With a mouse a click on the map does the same, so there it appears to the keyboard only.
            '@media (pointer: fine)': { '&:not(:focus-visible)': { opacity: 0, pointerEvents: 'none' } },
          }}
        >
          {t('map.addHere')}
        </Button>
      )}
      <MapNotices notices={[...notices, ...baseMapNotices(baseMap, { replaced: t('map.replaced'), blank: t('map.blank'), retry: t('data.retry'), retrying: t('map.retrying') })]} />
    </Box>
  )
}

/** Marks the centre of the map. With a finger it is there whenever something can be put to the centre. */
function Crosshair({ isVisible, onTouch }: { isVisible: boolean; onTouch: boolean }) {
  return (
    <Box aria-hidden data-testid="crosshair" sx={{
      display: isVisible ? 'block' : 'none', ...(onTouch && { [TOUCH]: { display: 'block' } }),
      position: 'absolute', left: '50%', top: '50%', width: 44, height: 44, ml: '-22px', mt: '-22px', zIndex: 1, pointerEvents: 'none',
      // Two strokes with a hole in the middle, so that the very place stays visible.
      '&::before, &::after': { content: '""', position: 'absolute', filter: 'drop-shadow(0 0 1px #fff) drop-shadow(0 0 1px #fff)' },
      '&::before': { left: '50%', top: 0, bottom: 0, ml: '-1px', width: 2, background: 'linear-gradient(#b71c1c 0 40%, transparent 40% 60%, #b71c1c 60%)' },
      '&::after': { top: '50%', left: 0, right: 0, mt: '-1px', height: 2, background: 'linear-gradient(90deg, #b71c1c 0 40%, transparent 40% 60%, #b71c1c 60%)' },
    }} />
  )
}
