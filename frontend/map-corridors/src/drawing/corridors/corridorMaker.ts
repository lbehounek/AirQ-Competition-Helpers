import type { DisciplineConfig } from '@airq/shared-route-core'
import type { CourseDrawing } from '@airq/shared-route-network'
import { corridorPreview, type CorridorPreview } from './corridorPreview'

/** The part of a `Worker` that is used here. */
export type MakerPort = Pick<Worker, 'postMessage' | 'terminate' | 'addEventListener'>

/** What the worker is sent; it answers each with a `CorridorPreview` or null. */
export interface Wanted { readonly drawing: CourseDrawing; readonly config: DisciplineConfig }

/** The page itself waits until nothing has changed for this long, so that dragging stays smooth. */
const QUIET_MS = 150

/**
 * Computes the corridors of the newest drawing it was given. One is computed at a time, and
 * of those that came meanwhile only the last: while a point is dragged there are more of them
 * than a slow computer can do. Without a worker the page computes them.
 */
export function createCorridorMaker(startWorker: () => MakerPort, onMade: (made: CorridorPreview | null) => void) {
  let worker: MakerPort | null = null, isBroken = false
  /** What the worker computes now, and what comes after it. */
  let current: Wanted | null = null, next: Wanted | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  const makeHere = ({ drawing, config }: Wanted) => {
    clearTimeout(timer)
    timer = setTimeout(() => onMade(corridorPreview(drawing, config)), QUIET_MS)
  }

  const send = (wanted: Wanted) => {
    current = wanted
    next = null
    worker?.postMessage(wanted)
  }

  /** From now on the page does it, beginning with what the worker still owes. */
  const onBroken = (reason: unknown) => {
    if (isBroken) return
    console.error('[drawing] the worker failed, the corridors are computed on the page:', reason)
    isBroken = true
    worker?.terminate()
    worker = null
    const owed = next ?? current
    if (owed) makeHere(owed)
  }

  const start = () => {
    try {
      worker = startWorker()
      worker.addEventListener('message', (event) => {
        current = null
        onMade((event as MessageEvent<CorridorPreview | null>).data)
        if (next) send(next)
      })
      worker.addEventListener('error', (event) => onBroken((event as ErrorEvent).message))
    } catch (error) {
      onBroken(error)
    }
  }

  return {
    make: (wanted: Wanted) => {
      if (!worker && !isBroken) start()
      if (!worker) makeHere(wanted)
      else if (current) next = wanted
      else send(wanted)
    },
    close: () => {
      clearTimeout(timer)
      worker?.terminate()
      worker = null
      current = next = null
    },
  }
}
