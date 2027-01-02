import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import type { GeoJSON } from 'geojson'
import type { DisciplineConfig } from '@airq/shared-route-core'
import type { MapRef, MapMouseEvent } from 'react-map-gl/mapbox'
import { Box, Button, IconButton, Paper } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import AddLocationAltIcon from '@mui/icons-material/AddLocationAlt'
import FlightTakeoffIcon from '@mui/icons-material/FlightTakeoff'
import RemoveIcon from '@mui/icons-material/Remove'
import ZoomOutMapIcon from '@mui/icons-material/ZoomOutMap'
import { unitsOf } from '@airq/shared-discipline'
import { movePoint, OSM_CREDIT, pointNames, type Airfield, type Airspace, type CourseDrawing, type LngLat, type ReadCourseData } from '@airq/shared-route-network'
import { MapCredits } from '../components/MapCredits'
import type { Notice } from '../components/notices'
import { useCompetitionKind } from '../contexts/competitionKind'
import { getMapboxAccessToken, getStyleForId, LABEL_OPTIONS, type MapStyleId } from '../config/mapProviders'
import { useBaseMapWatch } from '../hooks/useMapStyle'
import { creditHtml } from '../map/creditHtml'
import { foldCredits } from '../map/foldCredits'
import { markCredits } from '../map/mapRoom'
import { fillRoom } from '../map/fillRoom'
import { applyMapKeyAction, interpretMapKey, shouldIgnoreMapKey } from '../map/keyboardNav'
import { OVER_MAP } from '../map/points/overMap'
import { PointMarkers } from '../map/points/PointMarkers'
import { useEdgePanDrag } from '../map/useEdgePanDrag'
import { gl, Layer, MapGL, Marker, Source } from '../mapEngine'
import { AirspaceCard } from './airspace/AirspaceCard'
import { AirspaceLayers } from './airspace/AirspaceLayers'
import { CorridorLayers, LOWEST_CORRIDOR_LAYER } from './corridors/CorridorLayers'
import { boundsOf, legFeatures, lineFeatures, linesOf, offerFeatures, photoFeatures, type OfferedLine, type PlacedPhoto } from './courseFeatures'
import { baseMapNotices } from './baseMapNotices'
import { InsertPlus } from './InsertPlus'
import { ABOVE_CREDITS_PX, FINGER_PX, fitPadding, MAP_ROOM, SMALL_MAP, TINY_MAP, TOUCH } from './layout'
import { legUnder } from './legUnder'
import { MapNotices } from './MapNotice'
import { MouseHints } from './MouseHints'
import type { PointMove } from './ontoLine'
import { airfieldLabel } from './places/airfieldLabel'
import { AirfieldSearch } from './places/AirfieldSearch'
import { keepView, lastView } from './places/lastView'
import { TargetMark } from './TargetMark'
import { useTexts } from './texts'
import { ComparedLine, ComparedPoints, type Compared } from './variants/ComparedCourse'

const OSM_LINK = creditHtml(OSM_CREDIT)
const LINE_LAYOUT = { 'line-join': 'round', 'line-cap': 'round' } as const

/** What the screen can ask of the map. */
export interface CourseMapHandle {
  /** The place under the crosshair. */
  centre: () => LngLat | null
  /** Move the map to a place that is not in view, as near or far as it is. */
  keep: (place: LngLat) => void
  /** Bring places into view, if any of them is out of it; with `always` fit the view to them whatever it shows. */
  show: (places: readonly LngLat[], how?: { always?: boolean; duration?: number }) => void
  /** Take the size of the place on the page at once, without waiting for the library to notice. */
  fillRoom: () => void
}

interface Props {
  ref: Ref<CourseMapHandle>
  drawing: CourseDrawing
  /** Number of the selected leg, -1 for none. */
  selectedLeg: number
  selectedPoint: string | null
  /** The ways offered for the selected leg. */
  offered: readonly OfferedLine[]
  /** The one of them whose button is pointed at; it stands out and the others step back. */
  hinted: OfferedLine | null
  /** Where points would go by the button that is pointed at. */
  moves: readonly PointMove[]
  /** The ways of the whole course that were suggested and wait for a yes. */
  suggested: readonly OfferedLine[]
  /** Where a new point would go into the selected leg. */
  insertAt: LngLat | null
  airspace: readonly Airspace[]
  /** Those of them the course goes through; they are filled, the others are only outlined. */
  crossed: readonly Airspace[]
  /** Show the corridors the course will have, computed with these numbers; null for none. */
  corridors: DisciplineConfig | null
  /** The place somebody asks about and all the areas there; null for none. */
  asked: { at: LngLat; areas: readonly Airspace[] } | null
  onCloseAsked: () => void
  photos: readonly PlacedPhoto[]
  /** Where the list of airfields comes from. */
  readData: ReadCourseData
  /** Another course to be drawn over, in grey. */
  behind?: GeoJSON | null
  /** A variant the course is compared with; null for none. */
  compared: Compared | null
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
  onInsert: (leg: number, at: LngLat) => void
  /** Notices that belong over the map. */
  notices: readonly Notice[]
  /** What has just happened, under the notices. */
  toast: ReactNode
  /** Tools of the map in its corner, such as the choice of the base map. */
  tools?: ReactNode
  /** What else is drawn in the map, under the course, and can be dragged like its points; the map sheet. */
  inMap?: (tools: ReturnType<typeof useEdgePanDrag> & { map: ReturnType<MapRef['getMap']> }) => ReactNode
  /** What else lies over the map and places itself there. */
  onMap?: ReactNode
}

/**
 * The map of the drawing: a click adds a point or selects a leg, points are dragged, and the
 * keyboard moves the map under a crosshair. It keeps nothing about the course; every change
 * goes out through the callbacks. For screen readers the panel is the way to the course, so
 * the points on the map are hidden from them.
 */
export function CourseMap({
  ref, drawing, selectedLeg, selectedPoint, offered, hinted, moves, suggested, insertAt, airspace, crossed, corridors, asked, onCloseAsked, photos, readData, behind, compared, mapStyleId, adding, aiming, onAiming,
  onPlace, onAddAtCentre, onPickLeg, onPickPoint, onMove, onInsert, notices, toast, tools, inMap, onMap,
}: Props) {
  const { t, pointName } = useTexts(), { discipline } = useCompetitionKind()
  const mapRef = useRef<MapRef | null>(null)
  const [map, setMap] = useState<MapRef | null>(null)
  const takeMap = useCallback((made: MapRef | null) => { mapRef.current = made; setMap(made) }, [])
  const drag = useEdgePanDrag(mapRef), { activeDrag, controller } = drag
  const style = getStyleForId(mapStyleId)
  const baseMap = useBaseMapWatch(mapRef, style), { events } = baseMap
  // What the library says to screen readers; each of the two knows some of the names only.
  const words: Record<string, string> = {
    'Map.Title': t('map.label'), 'Marker.Title': t('map.marker'), 'AttributionControl.ToggleAttribution': t('map.credits'),
    // As everywhere else in the app; MapLibre itself writes "nm".
    'ScaleControl.NauticalMiles': 'NM',
  }

  // While a point is held, its legs follow it as straight lines; nothing is stored or searched yet.
  const shown = useMemo(
    () => (activeDrag ? movePoint(drawing, activeDrag.id, [activeDrag.lng, activeDrag.lat]) : drawing),
    [drawing, activeDrag],
  )
  const namedPoints = useMemo(() => {
    const names = pointNames(shown)
    return shown.points.map(({ id, at }, i) => ({ id, at, name: pointName(names[i]) }))
  }, [shown, pointName])
  const lines = useMemo(() => legFeatures(shown, selectedLeg), [shown, selectedLeg])
  const offers = useMemo(() => offerFeatures(activeDrag ? [] : offered), [activeDrag, offered])
  const hint = useMemo(() => offerFeatures(hinted && !activeDrag ? [hinted] : []), [activeDrag, hinted])
  const ways = useMemo(() => offerFeatures(activeDrag ? [] : suggested), [activeDrag, suggested])
  const steps = useMemo(() => lineFeatures(moves.map(({ from, at }) => [from, at])), [moves])
  const dots = useMemo(() => photoFeatures(photos), [photos])
  const oldLines = useMemo(() => linesOf(behind), [behind])

  const show = useCallback((places: readonly LngLat[], { always = false, maxZoom = 13, duration = 400 } = {}) => {
    const made = mapRef.current, bounds = boundsOf(places), view = made?.getBounds()
    if (!made || !bounds || !view || (!always && places.every(([lng, lat]) => view.contains([lng, lat])))) return
    const { clientWidth, clientHeight } = made.getContainer()
    made.fitBounds(bounds as [[number, number], [number, number]], { padding: fitPadding(clientWidth, clientHeight), maxZoom, duration })
  }, [])
  useImperativeHandle(ref, () => ({
    centre: () => {
      const centre = mapRef.current?.getCenter()
      return centre ? [centre.lng, centre.lat] : null
    },
    keep: (place) => {
      const made = mapRef.current
      if (made && !made.getBounds()?.contains([place[0], place[1]])) made.easeTo({ center: [place[0], place[1]], duration: 300 })
    },
    show,
    fillRoom: () => fillRoom(mapRef.current?.getMap()),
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
    const scale = new gl.ScaleControl({ unit: unitsOf(discipline).length === 'km' ? 'metric' : 'nautical' }), made = map.getMap()
    made.addControl(scale, 'bottom-left')
    made.touchZoomRotate.disableRotation()
    // The names of the points keep away from them as long as they are open.
    markCredits(made.getContainer())
    const stopFolding = foldCredits(made as unknown as Parameters<typeof foldCredits>[0])
    return () => { stopFolding(); made.removeControl(scale) }
  }, [map, discipline])

  const onClick = (event: MapMouseEvent) => {
    const at: LngLat = [event.lngLat.lng, event.lngLat.lat], leg = legUnder(event.target, event.point)
    if (leg !== null) onPickLeg(leg, at)
    else onPlace(at)
  }

  const zoom = (delta: number) => { if (map) applyMapKeyAction(map.getMap(), { type: 'zoom', delta }) }
  /** With the lines, because a way often goes around farther than its points. */
  const everything = (): LngLat[] => [...drawing.points.map(({ at }) => at), ...drawing.legs.flatMap(({ line }) => line), ...photos.map(({ lng, lat }): LngLat => [lng, lat]), ...oldLines.features.flatMap(({ geometry }) => geometry.coordinates.map(([lng, lat]): LngLat => [lng, lat]))]
  const [start] = useState(everything), startBounds = boundsOf(start), [startView] = useState(lastView)
  /** The airfield somebody looked for, marked until the search is closed. */
  const [airfield, setAirfield] = useState<Airfield | null>(null)
  const goTo = (found: Airfield | null) => {
    setAirfield(found)
    if (found && map) map.easeTo({ center: [found.at[0], found.at[1]], zoom: Math.max(map.getZoom(), 11), duration: 600 })
  }
  useEffect(() => {
    if (!map) return
    const keep = () => { const { lng, lat } = map.getCenter(); keepView({ longitude: lng, latitude: lat, zoom: map.getZoom() }) }
    map.on('moveend', keep)
    return () => { map.off('moveend', keep) }
  }, [map])
  // Fitted once more as soon as the size of the map is known, and with it how much room its
  // tools take: SP lay under the scale and the logo (2026-12-31). Before any tile is asked for.
  useEffect(() => { if (map) show(start, { always: true, maxZoom: 12, duration: 0 }) }, [map, show, start])
  const isMapy = mapStyleId === 'mapy-basic' || mapStyleId === 'mapy-aerial'
  const avoid = useMemo(() => (insertAt ? [insertAt] : []), [insertAt])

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
          ? { bounds: startBounds as [[number, number], [number, number]], fitBoundsOptions: { padding: 50, maxZoom: 12 } } : startView}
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
        <ComparedLine compared={compared} />
        {/* Also while a point is held: where its corridor will lie is why it is moved. */}
        <CorridorLayers drawing={corridors && shown} config={corridors} />
        <Source id="course-offers" type="geojson" data={offers}>
          <Layer id="course-offers-line" type="line" layout={LINE_LAYOUT} paint={{ 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': hinted ? 0.2 : 0.5, 'line-dasharray': [1, 1.6] }} />
        </Source>
        <Source id="course" type="geojson" data={lines} attribution={OSM_LINK}>
          <Layer id="course-casing" type="line" layout={LINE_LAYOUT} paint={{ 'line-color': ['case', ['get', 'selected'], '#ffd54f', '#fff'], 'line-width': ['case', ['get', 'selected'], 12, 8] }} />
          <Layer id="course-line" type="line" filter={['==', ['get', 'look'], 'corridor']} layout={LINE_LAYOUT} paint={{ 'line-color': ['get', 'color'], 'line-width': 4.5 }} />
          {/* Dashed as in the files of the organisers: a leg without a corridor. */}
          <Layer id="course-line-scenic" type="line" filter={['==', ['get', 'look'], 'scenic']} paint={{ 'line-color': ['get', 'color'], 'line-width': 4.5, 'line-dasharray': [2.4, 1] }} />
          <Layer id="course-line-open" type="line" filter={['==', ['get', 'look'], 'open']} layout={LINE_LAYOUT} paint={{ 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [0.2, 2] }} />
        </Source>
        {/* Wide and dashed over the course, so that both the ways that could be and those that are can be seen. */}
        <Source id="course-suggested" type="geojson" data={ways}>
          <Layer id="course-suggested-casing" type="line" layout={LINE_LAYOUT} paint={{ 'line-color': '#fff', 'line-width': 11, 'line-opacity': 0.9 }} />
          <Layer id="course-suggested-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-width': 6, 'line-dasharray': [1.6, 0.7] }} />
        </Source>
        {/* Over the course, or the way the leg has now would hide it. */}
        <Source id="course-hint" type="geojson" data={hint}>
          <Layer id="course-hint-casing" type="line" layout={LINE_LAYOUT} paint={{ 'line-color': '#fff', 'line-width': 11 }} />
          <Layer id="course-hint-line" type="line" layout={LINE_LAYOUT} paint={{ 'line-color': ['get', 'color'], 'line-width': 7 }} />
        </Source>
        {/* From a point to where the button in the list would put it. */}
        <Source id="course-move" type="geojson" data={steps}>
          <Layer id="course-move-casing" type="line" layout={LINE_LAYOUT} paint={{ 'line-color': '#fff', 'line-width': 7 }} />
          <Layer id="course-move-line" type="line" paint={{ 'line-color': '#1565c0', 'line-width': 3, 'line-dasharray': [1.5, 1] }} />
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
        {map && <AirspaceLayers areas={airspace} crossed={crossed} map={map.getMap() as unknown as Parameters<typeof AirspaceLayers>[0]['map']} beforeId={LOWEST_CORRIDOR_LAYER} />}

        {compared && <ComparedPoints compared={compared} course={shown} />}
        {map && inMap?.({ map: map.getMap(), ...drag })}
        {map && <MouseHints map={map.getMap()} drawing={drawing} adding={adding} insertAt={insertAt} {...drag} onPickLeg={onPickLeg} onInsert={onInsert} />}
        {insertAt && (
          <InsertPlus id="insert" at={insertAt} title={t('map.insertHere')} {...drag} onClick={() => onInsert(selectedLeg, insertAt)} onInsert={(at) => onInsert(selectedLeg, at)} />
        )}
        {map && (
          <PointMarkers
            map={map.getMap()} points={namedPoints} selected={selectedPoint} avoid={avoid} overMapKey={String(adding)}
            handling={{ controller, onPick: onPickPoint, onMove, handleTitle: (name) => t('map.dragHandle', { name }) }}
          />
        )}
        {moves.map(({ id, at, onto }) => <TargetMark key={id} at={at} onto={onto} />)}
        {airfield && (
          // Only a mark: a click on it still adds a point there, and that is often why it was looked for.
          <Marker longitude={airfield.at[0]} latitude={airfield.at[1]} anchor="bottom" style={{ zIndex: 1, pointerEvents: 'none' }}>
            <Box data-testid="airfield" sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 0.75, py: '2px', borderRadius: 1, bgcolor: '#1A202C', color: '#fff', font: '600 12px Inter, Roboto, Arial, sans-serif', whiteSpace: 'nowrap', boxShadow: 2, '& svg': { fontSize: 15 } }}><FlightTakeoffIcon />{airfieldLabel(airfield)}</Box>
              <Box sx={{ width: 2, height: 14, bgcolor: '#1A202C' }} />
            </Box>
          </Marker>
        )}
        {map && asked && <AirspaceCard map={map.getMap() as unknown as Parameters<typeof AirspaceCard>[0]['map']} at={asked.at} areas={asked.areas} onClose={onCloseAsked} />}
      </MapGL>

      <MapCredits mapStyleId={mapStyleId} />
      <Paper elevation={2} {...{ [OVER_MAP]: '' }} sx={{
        position: 'absolute', top: 8, left: 8, zIndex: 1, display: 'flex', flexDirection: 'column', '& .MuiIconButton-root': { width: 34, height: 34, borderRadius: 1 },
        // One under another for a finger: in a row, big enough for it, they leave no room for the choice of the map.
        [SMALL_MAP]: { flexDirection: 'row', '& .MuiIconButton-root': { width: 36, height: 36 }, [TOUCH]: { flexDirection: 'column' } },
        [TINY_MAP]: { left: 4, '& .MuiIconButton-root': { width: 28, height: 36 } },
      }}>
        <IconButton aria-label={t('map.zoomIn')} title={t('map.zoomIn')} onClick={() => zoom(1)}><AddIcon fontSize="small" /></IconButton>
        <IconButton aria-label={t('map.zoomOut')} title={t('map.zoomOut')} onClick={() => zoom(-1)}><RemoveIcon fontSize="small" /></IconButton>
        {drawing.points.length + photos.length + oldLines.features.length > 1 && (
          <IconButton aria-label={t('map.fit')} title={t('map.fit')} onClick={() => show(everything(), { always: true })}><ZoomOutMapIcon fontSize="small" /></IconButton>
        )}
      </Paper>
      <AirfieldSearch readData={readData} onFound={goTo} />
      {tools && <Box {...{ [OVER_MAP]: '' }} sx={{
        position: 'absolute', top: 8, right: 8, zIndex: 1, '& .MuiButtonGroup-root': { bgcolor: '#fff', boxShadow: 2 },
        [SMALL_MAP]: { '& .map-provider': { display: 'none' } },
        // Beside the buttons of the zoom, with two maps to choose from in each group.
        [TINY_MAP]: { right: 4, '& .MuiButton-root': { px: '3px', minWidth: 20, fontSize: 11.5, [TOUCH]: { minWidth: FINGER_PX } }, '& .MuiButton-startIcon': { ml: 0, mr: '3px', '& > svg': { fontSize: 16 } } },
      }}>{tools}</Box>}

      {onMap}
      <Crosshair isVisible={aiming} onTouch={adding || selectedPoint !== null} />
      {adding && (
        <Button
          {...{ [OVER_MAP]: '' }} variant="contained" size="small" startIcon={<AddLocationAltIcon />} onClick={onAddAtCentre}
          onFocus={() => onAiming(true)} onBlur={() => onAiming(false)} onMouseEnter={() => onAiming(true)} onMouseLeave={() => onAiming(false)}
          sx={{
            position: 'absolute', left: '50%', bottom: ABOVE_CREDITS_PX, transform: 'translateX(-50%)', zIndex: 2, whiteSpace: 'nowrap', boxShadow: 3,
            // Beside the logo of the map, which must not be covered, and the button of the credits.
            [SMALL_MAP]: { bottom: 8, left: 'auto', right: 40, transform: 'none', width: 'min(196px, calc(100% - 156px))', whiteSpace: 'normal', lineHeight: 1.15, fontSize: 12.5, px: 1, py: 0.5, minHeight: FINGER_PX },
            // With a mouse a click on the map does the same, so there it appears to the keyboard only.
            '@media (pointer: fine)': { '&:not(:focus-visible)': { opacity: 0, pointerEvents: 'none' } },
          }}
        >
          {t('map.addHere')}
        </Button>
      )}
      <MapNotices notices={[...notices, ...baseMapNotices(baseMap, { replaced: t('map.replaced'), blank: t('map.blank'), retry: t('data.retry'), retrying: t('map.retrying') })]} last={toast} />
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
