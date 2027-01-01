import { useCallback, useEffect, useRef, useState } from 'react'
import { GOING_MS } from './useGoingAway'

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
  /** Ends the wait for the page to go. */
  const limit = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Once the map is gone, there is nobody to say anything to.
  useEffect(() => () => clearTimeout(limit.current), [])

  /**
   * Resolves only when the page stays, always with false: something could not be stored, or the
   * page is still here `GOING_MS` after it was to go. The user can stop the loading in the
   * browser, which nothing tells the page, and the wait must not stay on screen for ever then
   * (2026-12-31). The caller says so. Never rejects. Pressed again during the wait it gives the
   * same answer.
   */
  const saveAndReload = useCallback((): Promise<boolean> => {
    running.current ??= (async () => {
      setReloading(true)
      const isSaved = await save().catch((error: unknown) => {
        console.error('[reload] saving failed:', error)
        return false
      })
      if (isSaved) {
        window.location.reload()
        // While the page goes away, the message about it stays.
        await new Promise((resolve) => { limit.current = setTimeout(resolve, GOING_MS) })
        // The loading may only be slow. Without this it would take the page away later, in the
        // middle of work the user has been told he can go on with.
        window.stop()
      }
      running.current = null
      setReloading(false)
      return false
    })()
    return running.current
  }, [save])

  return { isReloading, saveAndReload }
}
