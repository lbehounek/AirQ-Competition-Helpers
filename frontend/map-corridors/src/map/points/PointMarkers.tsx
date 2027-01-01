import { useCallback, useEffect, useState } from 'react'
import type { MapRef } from 'react-map-gl/mapbox'
import { Box } from '@mui/material'
import OpenWithIcon from '@mui/icons-material/OpenWith'
import { TOUCH, TOUCH_PX } from '../../components/deviceShape'
import { Marker } from '../../mapEngine'
import { MarkerDragHandle } from '../MarkerDragHandle'
import type { useEdgePanDrag } from '../useEdgePanDrag'
import { LABEL_FONT, labelSize } from './labelSize'
import { boxesOverMap } from './overMap'
import { DOT_R, offsetOf, placeLabels, type Box as Room, type Side } from './placeLabels'

type DrawnMap = ReturnType<MapRef['getMap']>

/** From the point to the middle of its handle for a finger: no farther than a thumb covers. */
const HANDLE_PX = 62
/** A name keeps this far from the edge of the map. */
const EDGE_PX = 4

type LngLat = readonly [number, number]

/** A point of a course. Its neighbours in the list are taken as joined with it by a line, which its name keeps away from. */
export interface NamedPoint { readonly id: string; readonly name: string; readonly at: LngLat }

/** How the points can be worked with. Without it they are only shown, and clicks go through them to the map. */
export interface PointHandling {
  controller: ReturnType<typeof useEdgePanDrag>['controller']
  onPick: (id: string) => void
  onMove: (id: string, at: [number, number]) => void
  /** The tooltip of the round handle beside the selected point, for a finger. */
  handleTitle: (name: string) => string
}

interface Props {
  map: DrawnMap
  /** Keep the same array while nothing changes, or the places of the names are computed with every render. */
  points: readonly NamedPoint[]
  selected?: string | null
  /** Other places on the map that a name must not cover, such as the plus on a leg. */
  avoid?: readonly LngLat[]
  /** Places which a name covers only when it would have no place at all, such as the pins of photos. */
  avoidIfPossible?: readonly LngLat[]
  /** Any text that is different when something marked with `OVER_MAP` appears or goes away; the names then look for room again. */
  overMapKey?: string
  handling?: PointHandling
}

/** Half the width of what stands at a place to be left free if possible: photos over each other have a pill 44 px wide. */
const PILL_HALF = 22
const NOWHERE: readonly LngLat[] = []

/** The handle goes to the side of the point where the map has more room. */
const handleSide = (map: DrawnMap, at: LngLat) => (map.project([at[0], at[1]]).x > map.getContainer().clientWidth / 2 ? -1 : 1)

const isTouch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

/** Where the names go now. The points that matter most choose first: the selected one, SP and FP. */
function placesNow(map: DrawnMap, points: readonly NamedPoint[], selected: string | null, avoid: readonly LngLat[], better: readonly LngLat[], hasHandle: boolean): Map<string, Side | null> {
  const box = map.getContainer(), { clientWidth, clientHeight } = box, at = points.map(({ at: [lng, lat] }) => map.project([lng, lat]))
  const rank = (i: number) => (points[i].id === selected ? 0 : i === 0 || i === points.length - 1 ? 1 : 2)
  const order = points.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || a - b)
  const around = (x: number, y: number, half: number): Room => ({ left: x - half, top: y - half, right: x + half, bottom: y + half })
  const placesOf = (places: readonly LngLat[], half = 15) => places.map(([lng, lat]) => map.project([lng, lat])).map(({ x, y }) => around(x, y, half))
  const taken: Room[] = [...boxesOverMap(box), ...placesOf(avoid)]
  const held = points.findIndex(({ id }) => id === selected)
  if (hasHandle && held >= 0 && isTouch()) taken.push(around(at[held].x + handleSide(map, points[held].at) * HANDLE_PX, at[held].y, TOUCH_PX / 2))
  return placeLabels(
    order.map((i) => ({ id: points[i].id, x: at[i].x, y: at[i].y, ...labelSize(points[i].name), towards: [at[i - 1], at[i + 1]].filter(Boolean) })),
    taken, clientWidth ? { left: EDGE_PX, top: EDGE_PX, right: clientWidth - EDGE_PX, bottom: clientHeight - EDGE_PX } : null,
    placesOf(better, PILL_HALF),
  )
}

/** The same places as before are the same object, so that a moving map draws the points again only when a name has to move. */
const keepSame = (before: ReadonlyMap<string, Side | null>, now: ReadonlyMap<string, Side | null>) =>
  (before.size === now.size && [...now].every(([id, side]) => before.get(id) === side) ? before : now)

/**
 * The points of the course: a dot exactly at the place, which a pilot has to find on the
 * map, and the name beside it. With `handling` both can be dragged and clicked, and around the
 * dot there is always as much room as a finger needs. A component of its own, because the names move
 * with the map and only they have to be drawn again then.
 */
export function PointMarkers({ map, points, selected = null, avoid = NOWHERE, avoidIfPossible = NOWHERE, overMapKey = '', handling }: Props) {
  const [sides, setSides] = useState<ReadonlyMap<string, Side | null>>(new Map())
  const hasHandle = handling !== undefined
  const place = useCallback(() => setSides((before) => keepSame(before, placesNow(map, points, selected, avoid, avoidIfPossible, hasHandle))), [map, points, selected, avoid, avoidIfPossible, hasHandle])
  useEffect(() => {
    let frame = requestAnimationFrame(place)
    const placeSoon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place) }
    map.on('move', placeSoon)
    map.on('resize', placeSoon)
    return () => { cancelAnimationFrame(frame); map.off('move', placeSoon); map.off('resize', placeSoon) }
  }, [map, place, overMapKey])

  return points.map(({ id, name, at: [lng, lat] }) => {
    const isSelected = id === selected, size = labelSize(name)
    // Until it has been worked out, on the right; a name that has no room is not drawn at all.
    const side = sides.has(id) ? sides.get(id)! : 'right'
    const drawn = (
      <Box aria-hidden data-point={id} title={side ? undefined : name} sx={{
        position: 'relative', display: 'grid', placeItems: 'center', width: 26, height: 26, borderRadius: '50%',
        ...(handling && { cursor: 'grab', touchAction: 'none', [TOUCH]: { width: TOUCH_PX, height: TOUCH_PX } }),
      }}>
        <Box data-dot sx={{ width: 2 * DOT_R, height: 2 * DOT_R, boxSizing: 'border-box', borderRadius: '50%', bgcolor: isSelected ? '#ffd54f' : '#fff', border: '4px solid #1565c0', boxShadow: '0 0 0 1.5px #fff, 0 1px 4px #0009' }} />
        {side && (
          <Box data-name={id} sx={{
            position: 'absolute', boxSizing: 'border-box', ...size, left: '50%', top: '50%', m: `${offsetOf(side, size).top}px 0 0 ${offsetOf(side, size).left}px`,
            display: 'grid', placeItems: 'center', borderRadius: '11px', border: '2px solid #1565c0', bgcolor: isSelected ? '#1565c0' : '#fff', color: isSelected ? '#fff' : '#0d47a1',
            font: LABEL_FONT, whiteSpace: 'nowrap', boxShadow: '0 1px 4px #0006',
          }}>
            {name}
          </Box>
        )}
      </Box>
    )
    // Under everything that can be caught.
    if (!handling) return <Marker key={id} longitude={lng} latitude={lat} style={{ zIndex: 0, pointerEvents: 'none' }}>{drawn}</Marker>
    const held = { controller: handling.controller, id, lng, lat, onCommit: (x: number, y: number) => handling.onMove(id, [x, y]) }
    return [
      <Marker key={id} longitude={lng} latitude={lat} style={{ zIndex: isSelected ? 3 : 2 }}>
        <MarkerDragHandle {...held} onClick={() => handling.onPick(id)}>{drawn}</MarkerDragHandle>
      </Marker>,
      isSelected && (
        // Beside the point, so that a finger does not hide where the point is going.
        <Marker key={`${id} handle`} longitude={lng} latitude={lat} offset={[handleSide(map, [lng, lat]) * HANDLE_PX, 0]} style={{ zIndex: 4 }}>
          <MarkerDragHandle {...held}>
            <Box aria-hidden title={handling.handleTitle(name)} sx={{ display: 'none', [TOUCH]: { display: 'grid' }, placeItems: 'center', width: TOUCH_PX, height: TOUCH_PX, borderRadius: '50%', bgcolor: '#1565c0', color: '#fff', border: '2px solid #fff', boxShadow: 3, touchAction: 'none' }}>
              <OpenWithIcon />
            </Box>
          </MarkerDragHandle>
        </Marker>
      ),
    ]
  })
}
