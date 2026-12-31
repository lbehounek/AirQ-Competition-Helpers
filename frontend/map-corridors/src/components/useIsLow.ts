import { useEffect, useRef, useState, type RefObject } from 'react'

/** Watch whether the parent of an element is lower than `limitPx`. Not known (an old browser, tests) means no. */
export function useIsLow(limitPx: number): [RefObject<HTMLDivElement | null>, boolean] {
  const element = useRef<HTMLDivElement>(null)
  const [isLow, setLow] = useState(false)
  useEffect(() => {
    const parent = element.current?.parentElement
    if (!parent || typeof ResizeObserver === 'undefined') return
    // A hidden parent has no height, and says nothing about the room there will be.
    const observer = new ResizeObserver(() => { if (parent.clientHeight) setLow(parent.clientHeight < limitPx) })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [limitPx])
  return [element, isLow]
}
