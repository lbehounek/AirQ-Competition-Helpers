import { useEffect, useState } from 'react'
import { isInside, type Airspace } from '@airq/shared-route-network'

/** What is needed of the map; both libraries have it. */
export interface MouseMap {
  getContainer: () => HTMLElement
  unproject: (at: [number, number]) => { lng: number; lat: number }
}

const NONE: readonly Airspace[] = []

/**
 * The areas the mouse is over, none for a finger, which does not hover. Read once a frame at
 * most; the same list as long as they are the same areas, so that a moving mouse alone
 * draws nothing again.
 */
export function useAreasUnderMouse(map: MouseMap, areas: readonly Airspace[]): readonly Airspace[] {
  const [pointed, setPointed] = useState(NONE)
  useEffect(() => {
    const box = map.getContainer()
    let last: PointerEvent | null = null, frame = 0
    const read = () => {
      frame = 0
      const { left, top } = box.getBoundingClientRect()
      const place = last && map.unproject([last.clientX - left, last.clientY - top])
      const now = place ? areas.filter(({ ring }) => isInside([place.lng, place.lat], ring)) : NONE
      setPointed((before) => (before.length === now.length && now.every((area, i) => area === before[i]) ? before : now))
    }
    const onMove = (event: PointerEvent) => {
      // Over a button of the map or a point of the course the mouse means that.
      last = event.pointerType === 'mouse' && event.target instanceof Element && event.target.closest('canvas') ? event : null
      frame ||= requestAnimationFrame(read)
    }
    const onLeave = () => { last = null; frame ||= requestAnimationFrame(read) }
    box.addEventListener('pointermove', onMove)
    box.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      box.removeEventListener('pointermove', onMove)
      box.removeEventListener('pointerleave', onLeave)
    }
  }, [map, areas])
  // Those switched off meanwhile are not drawn any more, wherever the mouse is.
  return pointed
}
