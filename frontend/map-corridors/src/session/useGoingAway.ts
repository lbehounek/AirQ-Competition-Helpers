import { useCallback, useEffect, useRef } from 'react'

/**
 * For so long at most is the page taken for one that is going away. The user can stop the
 * loading of the next page, which nothing tells this one, and it has to work again then.
 */
export const GOING_MS = 15_000

/**
 * Whether the page is just being replaced by another one. On a slow network it stays on screen
 * and usable for seconds after everything was stored, and work begun then would be cut off.
 * It cannot be waited for any more, so it has to be refused with a message.
 */
export function useGoingAway() {
  const since = useRef<number | null>(null)
  /** Call it right before the next page is asked for. */
  const markGoingAway = useCallback(() => { since.current = Date.now() }, [])
  /** The next page was refused, so this one stays. */
  const markStaying = useCallback(() => { since.current = null }, [])
  const isGoingAway = useCallback(() => since.current !== null && Date.now() - since.current < GOING_MS, [])

  // The Back button may show this very page again, just as it was left.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) markStaying() }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [markStaying])

  return { markGoingAway, markStaying, isGoingAway }
}
