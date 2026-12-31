import { useEffect, useState, type RefObject } from 'react'

/** Whether an element is at most `maxPx` wide. For what a style alone cannot do; use the width of the matching container query. */
export function useIsNarrow(room: RefObject<HTMLElement | null>, maxPx: number): boolean {
  const [isNarrow, setNarrow] = useState(false)
  useEffect(() => {
    if (!room.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([{ contentRect }]) => setNarrow(contentRect.width > 0 && contentRect.width <= maxPx))
    observer.observe(room.current)
    return () => observer.disconnect()
  }, [room, maxPx])
  return isNarrow
}
