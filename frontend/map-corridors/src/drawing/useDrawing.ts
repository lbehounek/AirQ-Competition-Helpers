import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { retrySearches, type CourseDrawing, type ReadCourseData } from '@airq/shared-route-network'
import { createDrawingStore, type DrawingStore } from './drawingStore'
import { createLegWorker } from './legWorker'
import { searcherFor } from './remoteSearcher'

/**
 * The drawing being edited, with its history and the worker that looks for the ways. A
 * draft whose searches were cut short or had no data is searched again when it opens.
 *
 * `history` is the one kept by the page, which already holds `initial` with the steps made
 * before the drawing was closed (routeImport/drawingHistory.ts). Without it a new one begins.
 *
 * `onDraft` gets every new drawing, also one a search has just finished; never the one that
 * was opened, so that looking at a course stores nothing.
 */
export function useDrawing(initial: CourseDrawing, read: ReadCourseData, onDraft: (drawing: CourseDrawing) => unknown, history?: DrawingStore) {
  const [{ store, worker }] = useState(() => {
    const made = history ?? createDrawingStore(retrySearches(initial))
    return { store: made, worker: createLegWorker(made, searcherFor(read)) }
  })
  const { past, present, future } = useSyncExternalStore(store.subscribe, store.get)
  useSyncExternalStore(worker.subscribe, worker.revision)

  useEffect(() => {
    worker.start()
    // A network that came back is the best moment to try again.
    const onOnline = () => { if (worker.failure()) worker.retry() }
    window.addEventListener('online', onOnline)
    return () => { worker.stop(); window.removeEventListener('online', onOnline) }
  }, [worker])

  const stored = useRef(present)
  const save = useRef(onDraft)
  useEffect(() => { save.current = onDraft })
  useEffect(() => {
    if (stored.current === present) return
    stored.current = present
    // Whoever stores it says what went wrong; here it only must not end as an unhandled rejection.
    void (async () => save.current(present))().catch((error: unknown) => console.error('[drawing] the draft was not saved:', error))
  }, [present])

  /** `undo` and `redo` are the steps those would be about, null without one. */
  return { store, worker, drawing: present, undo: past.at(-1) ?? null, redo: future[0] ?? null }
}
