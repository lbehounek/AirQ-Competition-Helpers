import { useCallback, useRef, useState } from 'react'

/**
 * Loading the page anew after everything is stored: for the parts of the app and the map data
 * that an update has replaced meanwhile. The same for the photo map and for the drawing, so
 * that neither can forget the photos and the route still being imported (review, 2026-12-31).
 * `save` has to wait for running imports, like the one for leaving.
 */
export function useReload({ save }: { save: () => Promise<boolean> }) {
  /** From the click until the page is gone, or until it is known that it stays. */
  const [isReloading, setReloading] = useState(false)
  const running = useRef<Promise<boolean> | null>(null)

  /**
   * Resolves false when something could not be stored. The page then stays, and the caller says
   * so. Never rejects. Pressed again during the wait it gives the same answer.
   */
  const saveAndReload = useCallback((): Promise<boolean> => {
    running.current ??= (async () => {
      setReloading(true)
      const isSaved = await save().catch((error: unknown) => {
        console.error('[reload] saving failed:', error)
        return false
      })
      // While the page goes away, the message about it stays.
      if (isSaved) window.location.reload()
      else {
        running.current = null
        setReloading(false)
      }
      return isSaved
    })()
    return running.current
  }, [save])

  return { isReloading, saveAndReload }
}
