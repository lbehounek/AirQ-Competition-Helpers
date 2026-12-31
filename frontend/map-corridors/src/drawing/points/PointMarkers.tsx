import { useCallback, useEffect, useState } from 'react'
import type { MapRef } from 'react-map-gl/mapbox'
import { Box } from '@mui/material'
import OpenWithIcon from '@mui/icons-material/OpenWith'
import { pointNames, type CourseDrawing, type LngLat } from '@airq/shared-route-network'
import { MarkerDragHandle } from '../../map/MarkerDragHandle'
import type { useEdgePanDrag } from '../../map/useEdgePanDrag'
import { Marker } from '../../mapEngine'
import { FINGER_PX, OVER_MAP, TOUCH } from '../layout'
import { useTexts } from '../texts'
import { LABEL_FONT, labelSize } from './labelSize'
import { DOT_R, offsetOf, placeLabels, type Box as Room, type Side } from './placeLabels'

type DrawnMap = ReturnType<MapRef['getMap']>

/** From the point to the middle of its handle for a finger: no farther than a thumb covers. */
const HANDLE_PX = 62
/** A name keeps this far from the edge of the map. */
const EDGE_PX = 4

interface Props {
  map: DrawnMap
  /** The course as it is shown, with the point that is being dragged. */
  drawing: CourseDrawing
  selected: string | null
  /** Other places on the map that a name must not cover, such as the plus on a leg. */
  avoid: readonly LngLat[]
  controller: ReturnType<typeof useEdgePanDrag>['controller']
  onPick: (id: string) => void
  onMove: (id: string, at: LngLat) => void
}

/** The handle goes to the side of the point where the map has more room. */
const handleSide = (map: DrawnMap, at: LngLat) => (map.project([at[0], at[1]]).x > map.getContainer().clientWidth / 2 ? -1 : 1)

const isTouch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

/** Where the names go now. The points that matter most choose first: the selected one, SP and FP. */
function placesNow(map: DrawnMap, { points }: CourseDrawing, names: readonly string[], selected: string | null, avoid: readonly LngLat[]): Map<string, Side | null> {
  const box = map.getContainer(), { clientWidth, clientHeight } = box, at = points.map(({ at: [lng, lat] }) => map.project([lng, lat]))
  const rank = (i: number) => (points[i].id === selected ? 0 : i === 0 || i === points.length - 1 ? 1 : 2)
  const order = points.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || a - b)
  const around = (x: number, y: number, half: number): Room => ({ left: x - half, top: y - half, right: x + half, bottom: y + half })
  const { left, top } = box.getBoundingClientRect(), region = box.closest('[role="region"]')
  const taken = [...region?.querySelectorAll(`[${OVER_MAP}]`) ?? []].map((tool) => tool.getBoundingClientRect()).filter(({ width }) => width > 0)
    .map((tool): Room => ({ left: tool.left - left, top: tool.top - top, right: tool.right - left, bottom: tool.bottom - top }))
  for (const place of avoid) {
    const { x, y } = map.project([place[0], place[1]])
    taken.push(around(x, y, 15))
  }
  const held = points.findIndex(({ id }) => id === selected)
  if (held >= 0 && isTouch()) taken.push(around(at[held].x + handleSide(map, points[held].at) * HANDLE_PX, at[held].y, FINGER_PX / 2))
  return placeLabels(
    order.map((i) => ({ id: points[i].id, x: at[i].x, y: at[i].y, ...labelSize(names[i]), towards: [at[i - 1], at[i + 1]].filter(Boolean) })),
    taken, clientWidth ? { left: EDGE_PX, top: EDGE_PX, right: clientWidth - EDGE_PX, bottom: clientHeight - EDGE_PX } : null,
  )
}

/** The same places as before are the same object, so that a moving map draws the points again only when a name has to move. */
const keepSame = (before: ReadonlyMap<string, Side | null>, now: ReadonlyMap<string, Side | null>) =>
  (before.size === now.size && [...now].every(([id, side]) => before.get(id) === side) ? before : now)

/**
 * The points of the course: a dot exactly at the place, which a pilot has to find on the
 * map, and the name beside it. Both can be dragged and clicked, and around the dot there is
 * always as much room as a finger needs. A component of its own, because the names move
 * with the map and only they have to be drawn again then.
 */
export function PointMarkers({ map, drawing, selected, avoid, controller, onPick, onMove }: Props) {
  const { t } = useTexts()
  const names = pointNames(drawing)
  const [sides, setSides] = useState<ReadonlyMap<string, Side | null>>(new Map())
  const namesKey = names.join('\n'), avoidKey = JSON.stringify(avoid)
  const place = useCallback(
    () => setSides((before) => keepSame(before, placesNow(map, drawing, namesKey.split('\n'), selected, JSON.parse(avoidKey) as LngLat[]))),
    [map, drawing, namesKey, selected, avoidKey],
  )
  useEffect(() => {
    let frame = requestAnimationFrame(place)
    const placeSoon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place) }
    map.on('move', placeSoon)
    map.on('resize', placeSoon)
    return () => { cancelAnimationFrame(frame); map.off('move', placeSoon); map.off('resize', placeSoon) }
  }, [map, place])

  return drawing.points.map(({ id, at: [lng, lat] }, i) => {
    const isSelected = id === selected, held = { controller, id, lng, lat, onCommit: (x: number, y: number) => onMove(id, [x, y]) }
    // Until it has been worked out, on the right; a name that has no room is not drawn at all.
    const side = sides.has(id) ? sides.get(id)! : 'right'
    return [
      <Marker key={id} longitude={lng} latitude={lat} style={{ zIndex: isSelected ? 3 : 2 }}>
        <MarkerDragHandle {...held} onClick={() => onPick(id)}>
          <Box aria-hidden data-point={id} title={side ? undefined : names[i]} sx={{
            position: 'relative', display: 'grid', placeItems: 'center', width: 26, height: 26, borderRadius: '50%', cursor: 'grab', touchAction: 'none',
            [TOUCH]: { width: FINGER_PX, height: FINGER_PX },
          }}>
            <Box data-dot sx={{ width: 2 * DOT_R, height: 2 * DOT_R, boxSizing: 'border-box', borderRadius: '50%', bgcolor: isSelected ? '#ffd54f' : '#fff', border: '4px solid #1565c0', boxShadow: '0 0 0 1.5px #fff, 0 1px 4px #0009' }} />
            {side && (
              <Box data-name sx={{
                position: 'absolute', boxSizing: 'border-box', ...labelSize(names[i]), left: '50%', top: '50%', m: `${offsetOf(side, labelSize(names[i])).top}px 0 0 ${offsetOf(side, labelSize(names[i])).left}px`,
                display: 'grid', placeItems: 'center', borderRadius: '11px', border: '2px solid #1565c0', bgcolor: isSelected ? '#1565c0' : '#fff', color: isSelected ? '#fff' : '#0d47a1',
                font: LABEL_FONT, whiteSpace: 'nowrap', boxShadow: '0 1px 4px #0006',
              }}>
                {names[i]}
              </Box>
            )}
          </Box>
        </MarkerDragHandle>
      </Marker>,
      isSelected && (
        // Beside the point, so that a finger does not hide where the point is going.
        <Marker key={`${id} handle`} longitude={lng} latitude={lat} offset={[handleSide(map, [lng, lat]) * HANDLE_PX, 0]} style={{ zIndex: 4 }}>
          <MarkerDragHandle {...held}>
            <Box aria-hidden title={t('map.dragHandle', { name: names[i] })} sx={{ display: 'none', [TOUCH]: { display: 'grid' }, placeItems: 'center', width: FINGER_PX, height: FINGER_PX, borderRadius: '50%', bgcolor: '#1565c0', color: '#fff', border: '2px solid #fff', boxShadow: 3, touchAction: 'none' }}>
              <OpenWithIcon />
            </Box>
          </MarkerDragHandle>
        </Marker>
      ),
    ]
  })
}
