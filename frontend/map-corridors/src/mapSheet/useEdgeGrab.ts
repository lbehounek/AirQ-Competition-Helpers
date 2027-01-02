import { useEffect, useRef } from 'react'
import type { LngLat } from '@airq/shared-route-network'
import type { EdgePanDragController } from '../map/useEdgePanDrag'
import { cornerOf, outline } from './geometry'
import type { MapSheet } from './types'

/** What is needed of the map; both map libraries have it. */
export interface GrabMap {
  project: (at: [number, number]) => { x: number; y: number }
  getContainer: () => HTMLElement
  on: (type: 'move', listener: () => void) => unknown
  off: (type: 'move', listener: () => void) => unknown
  getCanvas: () => HTMLCanvasElement
  getCanvasContainer: () => HTMLElement
  dragPan: { enable: () => void; disable: () => void }
}

/** The name the drag of the sheet has for the drag controller; no point of a course has it. */
export const SHEET_DRAG = 'map-sheet'

/** How near the edge the pointer has to be, in pixels: a mouse is exact, a finger is not. */
const reachOf = (pointerType: string) => (pointerType === 'mouse' ? 7 : 18)

/** How far `(x, y)` is from the nearest side of the ring, in pixels. */
export function distanceToRing(ring: readonly { x: number; y: number }[], x: number, y: number): number {
  return Math.min(...ring.slice(1).map((to, i) => {
    const from = ring[i], dx = to.x - from.x, dy = to.y - from.y, length = dx * dx + dy * dy
    const along = length ? Math.min(1, Math.max(0, ((x - from.x) * dx + (y - from.y) * dy) / length)) : 0
    return Math.hypot(x - from.x - along * dx, y - from.y - along * dy)
  }))
}

/**
 * Lets the sheet be dragged by its edge while `isOn`. A press near the edge holds the map
 * still and hands the gesture to the drag controller the points use, so the sheet pans the
 * map at its border and gives up on Escape exactly as they do.
 *
 * The map still gets the press itself: without a move it remains a click, and a click on the
 * edge adds a point like a click anywhere else. Only panning is off for that one gesture.
 */
export function useEdgeGrab(map: GrabMap | null, sheet: MapSheet | null, isOn: boolean, controller: EdgePanDragController, onMove: (corner: LngLat) => void, isLower = false): void {
  const latest = useRef({ sheet, controller, onMove, isLower })
  useEffect(() => { latest.current = { sheet, controller, onMove, isLower } })
  useEffect(() => {
    if (!map || !isOn) return
    const place = map.getCanvasContainer(), canvas = map.getCanvas()
    const isNear = (event: PointerEvent): boolean => {
      const { sheet: now } = latest.current
      if (!now) return false
      const box = canvas.getBoundingClientRect(), ring = outline(now).map(([lng, lat]) => map.project([lng, lat]))
      return distanceToRing(ring, event.clientX - box.left, event.clientY - box.top) <= reachOf(event.pointerType)
    }
    const onDown = (event: PointerEvent) => {
      const { sheet: now, controller: drag, onMove: move, isLower: lower } = latest.current
      if (!now || !event.isPrimary || event.button !== 0 || event.target !== canvas || !isNear(event)) return
      // The same corner the handle holds, so that one drag is drawn one way whichever began it.
      const [lng, lat] = cornerOf(now, lower)
      map.dragPan.disable()
      // Also after Escape or a call that takes the finger away: the map must pan again.
      const free = () => { map.dragPan.enable(); window.removeEventListener('pointerup', free); window.removeEventListener('pointercancel', free) }
      window.addEventListener('pointerup', free)
      window.addEventListener('pointercancel', free)
      drag.startDrag(event, { id: SHEET_DRAG, lng, lat, onCommit: (toLng, toLat) => move([toLng, toLat]) })
    }
    // The cursor says that the edge can be taken, before anybody tries.
    const onHover = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.buttons) return
      canvas.style.cursor = event.target === canvas && isNear(event) ? 'move' : ''
    }
    // Before the map's own listeners, which are on the same element.
    place.addEventListener('pointerdown', onDown, true)
    place.addEventListener('pointermove', onHover)
    return () => {
      place.removeEventListener('pointerdown', onDown, true)
      place.removeEventListener('pointermove', onHover)
      canvas.style.cursor = ''
      map.dragPan.enable()
    }
  }, [map, isOn])
}
