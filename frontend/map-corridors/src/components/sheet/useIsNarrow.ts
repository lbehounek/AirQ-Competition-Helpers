import { useEffect, useState, type RefObject } from 'react'
import { NARROW_PX } from '../layout'

/** Whether the drawing has the width of a phone held upright, the same as `NARROW` in the styles. */
export function useIsNarrow(room: RefObject<HTMLElement | null>): boolean {
  const [isNarrow, setNarrow] = useState(false)
  useEffect(() => {
    if (!room.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([{ contentRect }]) => setNarrow(contentRect.width > 0 && contentRect.width <= NARROW_PX))
    observer.observe(room.current)
    return () => observer.disconnect()
  }, [room])
  return isNarrow
}
