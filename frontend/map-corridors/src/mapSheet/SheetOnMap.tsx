import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Box } from '@mui/material'
import DragIndicatorIcon from '@mui/icons-material/DragIndicator'
import type { LngLat } from '@airq/shared-route-network'
import { FINGER_PX, TOUCH } from '../drawing/layout'
import { MarkerDragHandle } from '../map/MarkerDragHandle'
import type { useEdgePanDrag } from '../map/useEdgePanDrag'
import { Layer, Marker, Source } from '../mapEngine'
import { sheetFeatures } from './features'
import { cornerOf, heldAt, isHandleBelow, movedBy, outline, isHandleWordless } from './geometry'
import { useSheetTexts } from './texts'
import type { MapSheet } from './types'
import { SHEET_DRAG, useEdgeGrab, type GrabMap } from './useEdgeGrab'

/** The colour of the frame: the ink of the app, which stands out on every base map together with its white casing. */
const INK = '#1A202C'
const LINE = { 'line-join': 'round', 'line-cap': 'round' } as const
const only = (kind: string) => ['==', ['get', 'kind'], kind]

interface Props extends ReturnType<typeof useEdgePanDrag> {
  map: GrabMap
  sheet: MapSheet
  /** The sheet is being worked with: it can be dragged, and the rest of the map steps back more. */
  isHeld: boolean
  /** The layer of the map everything here goes under, so that the course stays on top. */
  beforeId: string
  onMove: (sheet: MapSheet) => void
}

/**
 * The sheet on the map of the drawing: what is off it is dimmed a little, its edge is a thin
 * dark line and the band for the points a dashed one. It lies in the map, not over it, so it
 * moves and zooms with the map and never takes a click. Only its label can be held, and only
 * while the sheet is being worked with; then the edge can be dragged, too (useEdgeGrab.ts).
 */
export function SheetOnMap({ map, sheet, isHeld, beforeId, activeDrag, controller, onMove }: Props) {
  const texts = useSheetTexts(), { t } = texts
  // While it is dragged it follows the pointer; nothing is stored until it is let go.
  const isDragged = activeDrag?.id === SHEET_DRAG
  // The label stands above the frame, or below it when the upper edge is at the top of the map or beyond: never inside, on the map the user is looking at.
  const [isBelow, setBelow] = useState(false)
  // On a frame narrower than the handle's words the handle is the grip alone; its name stays for a screen reader and as a hint.
  const [isNarrow, setNarrow] = useState(false)
  const dragged = useRef(isDragged)
  useEffect(() => { dragged.current = isDragged })
  useEffect(() => {
    const place = () => {
      // Not in the middle of a drag: the sheet is held by the corner the label stands at.
      if (dragged.current) return
      const y = (isLower: boolean) => { const [lng, lat] = cornerOf(sheet, isLower); return map.project([lng, lat]).y }
      setBelow(isHandleBelow(y(false), y(true), map.getContainer().clientHeight))
      const [nw, ne] = outline(sheet, 0, 1)
      setNarrow(isHandleWordless(Math.abs(map.project([ne[0], ne[1]]).x - map.project([nw[0], nw[1]]).x), map.getContainer().clientWidth))
    }
    place()
    map.on('move', place)
    return () => { map.off('move', place) }
  }, [map, sheet])
  const shown = useMemo(() => (activeDrag?.id === SHEET_DRAG ? heldAt(sheet, [activeDrag.lng, activeDrag.lat], isBelow) : sheet), [sheet, activeDrag, isBelow])
  const data = useMemo(() => sheetFeatures(shown), [shown])
  const moveTo = (corner: LngLat) => onMove(heldAt(sheet, corner, isBelow))
  useEdgeGrab(map, sheet, isHeld, controller, moveTo, isBelow)

  const label = texts.labelOf(shown), [lng, lat] = cornerOf(shown, isBelow), [fromLng, fromLat] = cornerOf(sheet, isBelow)
  /** The arrows move the sheet, not the map under it. */
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 5000 : 1000
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key]
    if (!by || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    onMove(movedBy(sheet, by[0], by[1]))
  }
  return (
    <>
      <Source id="map-sheet" type="geojson" data={data}>
        <Layer id="map-sheet-outside" type="fill" beforeId={beforeId} filter={only('outside')} paint={{ 'fill-color': '#0F172A', 'fill-opacity': isHeld ? 0.2 : 0.1 }} />
        <Layer id="map-sheet-casing" type="line" beforeId={beforeId} filter={only('edge')} layout={LINE} paint={{ 'line-color': '#fff', 'line-width': 4.5, 'line-opacity': 0.9 }} />
        <Layer id="map-sheet-band" type="line" beforeId={beforeId} filter={only('band')} paint={{ 'line-color': INK, 'line-width': 1.25, 'line-opacity': 0.7, 'line-dasharray': [5, 4] }} />
        <Layer id="map-sheet-edge" type="line" beforeId={beforeId} filter={only('edge')} layout={LINE} paint={{ 'line-color': INK, 'line-width': 1.75 }} />
      </Source>
      {/* The map library reads the anchor of a marker once, when it is made: a label that changes sides is a new marker. */}
      {/* A corner of the label is a corner of the sheet: it stands on the upper edge or hangs from the lower one, outside, and covers nothing of the map in the frame. */}
      <Marker key={isBelow ? 'below' : 'above'} longitude={lng} latitude={lat} anchor={isBelow ? 'top-left' : 'bottom-left'} style={{ zIndex: isHeld ? 2 : 0, pointerEvents: isHeld ? 'auto' : 'none' }}>
        <MarkerDragHandle controller={controller} id={SHEET_DRAG} lng={fromLng} lat={fromLat} onCommit={(toLng, toLat) => moveTo([toLng, toLat])}>
          <Box
            component={isHeld ? 'button' : 'div'} type={isHeld ? 'button' : undefined} data-testid="map-sheet-label" data-side={isBelow ? 'below' : 'above'} data-wordless={isNarrow || undefined}
            aria-label={isHeld ? t('handle', { label }) : undefined} aria-hidden={!isHeld} title={isHeld ? t('handle', { label }) : undefined}
            onKeyDown={isHeld ? onKeyDown : undefined}
            sx={{
              display: 'flex', alignItems: 'center', gap: 0.25, m: 0, border: 0, ...(isBelow ? { mt: '2px', borderRadius: '0 6px 6px 6px' } : { mb: '2px', borderRadius: '6px 6px 6px 0' }), whiteSpace: 'nowrap',
              font: '600 12px Inter, Roboto, Arial, sans-serif', letterSpacing: 0.1, boxShadow: 2,
              // Not held it only names the frame, as small and calm as a label of the map.
              ...(isHeld
                ? { pl: 0.25, pr: isNarrow ? 0.25 : 1, py: '5px', bgcolor: INK, color: '#fff', cursor: isDragged ? 'grabbing' : 'grab', touchAction: 'none', [TOUCH]: { minHeight: FINGER_PX, fontSize: 13, ...(isNarrow && { minWidth: FINGER_PX, justifyContent: 'center' }) } }
                : { px: 0.75, py: '2px', bgcolor: 'rgba(255,255,255,0.92)', color: INK, fontSize: 11, boxShadow: 'none', border: `1px solid ${INK}` }),
              // Closed, a frame too narrow for its name has none: an empty tag would only hide the map.
              ...(!isHeld && isNarrow && { display: 'none' }),
              '&:focus-visible': { outline: '3px solid #ffd54f', outlineOffset: 1 },
              '& svg': { fontSize: 18, opacity: 0.75 },
            }}
          >
            {/* Held, it is a handle and says what it does: the panel beside it has the name of the sheet. */}
            {isHeld ? <><DragIndicatorIcon />{!isNarrow && t('handle.short')}</> : !isNarrow && label}
          </Box>
        </MarkerDragHandle>
      </Marker>
    </>
  )
}
