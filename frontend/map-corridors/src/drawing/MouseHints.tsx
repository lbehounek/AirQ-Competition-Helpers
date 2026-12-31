import { useEffect, useMemo, useRef, useState } from 'react'
import type { MapRef } from 'react-map-gl/mapbox'
import { Box } from '@mui/material'
import { distanceM, nearestOnLine, type CourseDrawing, type LngLat } from '@airq/shared-route-network'
import type { useEdgePanDrag } from '../map/useEdgePanDrag'
import { Layer, Source } from '../mapEngine'
import { lineFeatures } from './courseFeatures'
import { InsertPlus } from './InsertPlus'
import { legUnder } from './legUnder'
import { useTexts } from './texts'

type DrawnMap = ReturnType<MapRef['getMap']>

/** Where the mouse is over the map. */
interface Over { at: LngLat; x: number; y: number; leg: number | null }

/** This near to the last point there is no leg to speak of yet, in pixels. */
const TOO_SHORT_PX = 12
/** Two pluses nearer than this would lie over each other, in pixels. */
const APART_PX = 34

/**
 * Follow the mouse over a map. Null for a finger, which does not hover, and whenever a click
 * would not go to the map itself: over a point, a button, or outside. Read once a frame at
 * most, and again when the map moves under a mouse that stands still.
 */
function useMouseOver(map: DrawnMap, isDragging: boolean): Over | null {
  const [over, setOver] = useState<Over | null>(null)
  const held = useRef(isDragging)
  useEffect(() => { held.current = isDragging })
  useEffect(() => {
    const box = map.getContainer()
    let last: { clientX: number; clientY: number } | null = null, frame = 0
    const read = () => {
      frame = 0
      if (held.current) return // the plus being dragged must stay where the drag began
      if (!last) return setOver(null)
      const { left, top } = box.getBoundingClientRect(), x = last.clientX - left, y = last.clientY - top
      const { lng, lat } = map.unproject([x, y])
      setOver({ at: [lng, lat], x, y, leg: legUnder(map, { x, y }) })
    }
    const readSoon = () => { frame ||= requestAnimationFrame(read) }
    const onMove = (event: PointerEvent) => {
      const isFree = event.pointerType === 'mouse' && event.target instanceof Element && event.target.closest('canvas, [data-plus="insert-here"]')
      last = isFree ? event : null
      readSoon()
    }
    const onLeave = () => { last = null; readSoon() }
    const onMapMove = () => { if (last) readSoon() }
    box.addEventListener('pointermove', onMove)
    box.addEventListener('pointerleave', onLeave)
    map.on('move', onMapMove)
    return () => {
      cancelAnimationFrame(frame)
      box.removeEventListener('pointermove', onMove)
      box.removeEventListener('pointerleave', onLeave)
      map.off('move', onMapMove)
    }
  }, [map])
  // After a drag the course is another one, and where the mouse was before it says nothing.
  useEffect(() => (isDragging ? () => setOver(null) : undefined), [isDragging])
  return over
}

interface Props extends ReturnType<typeof useEdgePanDrag> {
  map: DrawnMap
  drawing: CourseDrawing
  /** A click adds a point. */
  adding: boolean
  /** Where the plus of the selected leg is. */
  insertAt: LngLat | null
  onPickLeg: (leg: number, at: LngLat) => void
  onInsert: (leg: number, at: LngLat) => void
}

/**
 * What the map shows to a mouse before anything is clicked: the leg a click would add, with
 * its length, and on a leg already drawn a plus to drag a new point out of it. A component
 * of its own, so that a moving mouse draws only this again and not the whole map.
 */
export function MouseHints({ map, drawing, adding, insertAt, activeDrag, controller, onPickLeg, onInsert }: Props) {
  const { t, km, nm } = useTexts()
  const over = useMouseOver(map, activeDrag !== null)
  const from = drawing.points.at(-1)?.at, to = over?.at
  const start = from && map.project([from[0], from[1]])
  const isNext = adding && !activeDrag && over !== null && over.leg === null && start !== undefined && Math.hypot(start.x - over.x, start.y - over.y) > TOO_SHORT_PX
  // The source stays with nothing in it: adding and removing layers makes the map blink.
  const next = useMemo(() => lineFeatures(isNext && from && to ? [[from, to]] : []), [isNext, from, to])

  const hovered = over?.leg != null ? drawing.legs[over.leg] : undefined
  const plus = hovered && over ? nearestOnLine(hovered.line, over.at).at : null
  const isBesideOther = plus !== null && insertAt !== null && !activeDrag && isNear(map, plus, insertAt)
  const { clientWidth, clientHeight } = map.getContainer()
  return (
    <>
      <Source id="course-next" type="geojson" data={next}>
        <Layer id="course-next-line" type="line" paint={{ 'line-color': '#1565c0', 'line-width': 2, 'line-opacity': 0.85, 'line-dasharray': [3, 2.5] }} />
      </Source>
      {isNext && from && to && (
        <Box
          aria-hidden data-testid="next-leg"
          sx={{
            position: 'absolute', zIndex: 4, pointerEvents: 'none', px: 0.75, py: '1px', borderRadius: 1, bgcolor: '#1565c0', color: '#fff', boxShadow: 2, whiteSpace: 'nowrap',
            font: '600 12px Inter, Roboto, Arial, sans-serif', lineHeight: '18px',
            // Under the cursor on its right; at the right and the bottom edge on the other side.
            ...(over.x > clientWidth - 170 ? { right: clientWidth - over.x + 14 } : { left: over.x + 14 }),
            ...(over.y > clientHeight - 50 ? { bottom: clientHeight - over.y + 12 } : { top: over.y + 14 }),
          }}
        >
          {km(distanceM([from, to]))} · {nm(distanceM([from, to]))}
        </Box>
      )}
      {over?.leg != null && plus && !isBesideOther && (
        // A click on it still means the leg, as it does beside it; only a drag inserts.
        <InsertPlus
          id="insert-here" at={plus} title={t('map.insertDrag')} activeDrag={activeDrag} controller={controller}
          onClick={() => onPickLeg(over.leg!, plus)} onInsert={(at) => onInsert(over.leg!, at)}
        />
      )}
    </>
  )
}

/** Whether two places are so near on the screen that their pluses would overlap. */
function isNear(map: DrawnMap, a: LngLat, b: LngLat): boolean {
  const [one, other] = [map.project([a[0], a[1]]), map.project([b[0], b[1]])]
  return Math.hypot(one.x - other.x, one.y - other.y) < APART_PX
}
