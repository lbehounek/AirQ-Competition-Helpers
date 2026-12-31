import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { retrySearches, type CourseDrawing, type ReadCourseData } from '@airq/shared-route-network'
import { createDrawingStore } from './drawingStore'
import { createLegWorker } from './legWorker'
import { searcherFor } from './remoteSearcher'

/**
 * The drawing being edited, with its history and the worker that looks for the ways. A
 * draft whose searches were cut short or had no data is searched again when it opens.
 *
 * `onDraft` gets every new drawing, also one a search has just finished; never the one that
 * was opened, so that looking at a course stores nothing.
 */
export function useDrawing(initial: CourseDrawing, read: ReadCourseData, onDraft: (drawing: CourseDrawing) => unknown) {
  const [{ store, worker }] = useState(() => {
    const made = createDrawingStore(retrySearches(initial))
    return { store: made, worker: createLegWorker(made, searcherFor(read)) }
  })
  const history = useSyncExternalStore(store.subscribe, store.get)
  useSyncExternalStore(worker.subscribe, worker.revision)

  useEffect(() => {
    worker.start()
    // A network that came back is the best moment to try again.
    const onOnline = () => { if (worker.failure()) worker.retry() }
    window.addEventListener('online', onOnline)
    return () => { worker.stop(); window.removeEventListener('online', onOnline) }
  }, [worker])

  const { present } = history
  const stored = useRef(present)
  const save = useRef(onDraft)
  useEffect(() => { save.current = onDraft })
  useEffect(() => {
    if (stored.current === present) return
    stored.current = present
    // Whoever stores it says what went wrong; here it only must not end as an unhandled rejection.
    void (async () => save.current(present))().catch((error: unknown) => console.error('[drawing] the draft was not saved:', error))
  }, [present])

  return { store, worker, drawing: present, canUndo: history.past.length > 0, canRedo: history.future.length > 0 }
}
