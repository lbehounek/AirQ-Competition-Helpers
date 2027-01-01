// The work behind the drawing: finds the ways the drawing waits for and those to offer.
//
// One thing at a time, and before each the newest drawing is asked what is most needed. So
// a click between two searches is served next, and nobody works on what is already gone.
// The search itself is done by a `LegSearcher`, in the application on another thread.

import {
  answerSearch, CourseDataError, openSearches, retrySearches,
  type CourseDataFailure, type Followed, type LegSearch,
} from '@airq/shared-route-network'
import type { DrawingStore } from './drawingStore'
import type { LegEnds, LegNear, LegOffers, LegSearcher, LegWay } from './legSearcher'

export interface LegWorker {
  /** Say between which places ways will be offered; the first ones are the most urgent. */
  want: (legs: readonly LegEnds[]) => void
  /** The offers for a leg when they are known. */
  offers: (leg: LegEnds) => LegOffers | undefined
  /**
   * What lies near the ends of a leg of the kind `along` is, as far as anybody has looked.
   * Known also for a leg whose way was searched and not found, before its offers are.
   */
  near: (leg: LegEnds, along: Followed) => LegNear | undefined
  /** Whether looking for the offers of a leg failed. */
  hasFailed: (leg: LegEnds) => boolean
  /** Settles when each of these legs has its offers or has failed. Never rejects. */
  whenFound: (legs: readonly LegEnds[]) => Promise<void>
  /** Why the map data could not be read the last time, null while they can. */
  failure: () => CourseDataFailure | null
  /** Forget the failures and try again. */
  retry: () => void
  /** Changes with every answer; for `useSyncExternalStore`. */
  revision: () => number
  subscribe: (listener: () => void) => () => void
  /** Begin, or go on after `stop`. */
  start: () => void
  stop: () => void
}

const keyOf = ({ from, to }: LegEnds) => `${from.join()} ${to.join()}`
const endsOf = ({ from, to }: LegSearch): LegEnds => ({ from: from.at, to: to.at })

/** Something being worked on. `isNeeded` says whether anybody still waits for it. */
interface Job { readonly isNeeded: () => boolean; readonly work: (signal: AbortSignal) => Promise<void> }

/** The worker of one open drawing. Does nothing until `start`. */
export function createLegWorker(store: DrawingStore, searcher: LegSearcher): LegWorker {
  let wanted: readonly LegEnds[] = []
  let failure: CourseDataFailure | null = null
  let isStarted = false, isRunning = false, revision = 0
  /** Ends the job that is being worked on, when it is no longer needed or when `isAnyway`. */
  let cancel: (isAnyway: boolean) => void = () => {}
  const known = new Map<string, LegOffers>(), failed = new Set<string>()
  /** What the search for one way saw near the ends, by the leg and what it was to go along. */
  const seen = new Map<string, LegNear>()
  const listeners = new Set<() => void>()
  const tell = () => { revision += 1; listeners.forEach((listener) => listener()) }

  /** The way for a leg that waits. Often it is among the offers the user has just looked at. */
  async function answer(search: LegSearch, signal: AbortSignal): Promise<Pick<LegWay, 'way' | 'dataVersion'>> {
    const leg = endsOf(search), offers = known.get(keyOf(leg))
    const offered = offers?.options.find(({ along }) => along === search.along)
    if (offers && offered) return { way: offered, dataVersion: offers.dataVersion }
    const { way, near, dataVersion } = await searcher.way(search.along, leg, signal)
    // Before the answer gets into the drawing: whoever hears of a lost leg asks at once why.
    if (near) seen.set(`${keyOf(leg)} ${search.along}`, near)
    return { way, dataVersion }
  }

  /** What to do now: first what the drawing waits for, then the offers. */
  function nextJob(): Job | null {
    const [search] = openSearches(store.get().present)
    if (search) {
      const isSame = (other: LegSearch) => other.along === search.along && keyOf(endsOf(other)) === keyOf(endsOf(search))
      return {
        isNeeded: () => openSearches(store.get().present).some(isSame),
        work: async (signal) => {
          const found = await answer(search, signal).catch((error: unknown) => {
            if (signal.aborted) return null
            fail(error)
            return 'noData' as const
          })
          if (found) store.settle((drawing) => answerSearch(drawing, search, found))
        },
      }
    }
    const leg = wanted.find((ends) => !isFound(ends))
    return leg ? {
      isNeeded: () => wanted.some((ends) => keyOf(ends) === keyOf(leg)),
      work: (signal) => searcher.offers(leg, signal).then(
        (offers) => { known.set(keyOf(leg), offers) },
        (error: unknown) => { if (!signal.aborted) { fail(error); failed.add(keyOf(leg)) } },
      ),
    } : null
  }

  function fail(error: unknown) {
    // Anything else is a fault of ours. The leg gets no way either, but it must not pass unseen.
    if (!(error instanceof CourseDataError)) console.error('[drawing] the search failed:', error)
    failure = error instanceof CourseDataError ? error.failure : 'damaged'
  }

  /** Work until there is nothing left to do. */
  async function run() {
    if (isRunning) return
    isRunning = true
    for (let job = nextJob(); isStarted && job; job = nextJob()) {
      const controller = new AbortController(), { isNeeded, work } = job
      cancel = (isAnyway) => { if (isAnyway || !isNeeded()) controller.abort() }
      await work(controller.signal)
      tell()
    }
    cancel = () => {}
    isRunning = false
  }

  /** Something else may be wanted now: let go of what is not, and begin what is. */
  function look() {
    cancel(false)
    if (isStarted) void run()
  }

  const isFound = (leg: LegEnds) => known.has(keyOf(leg)) || failed.has(keyOf(leg))
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  // Every edit can bring a leg that waits.
  let unsubscribe = () => {}
  return {
    want: (legs) => { wanted = legs; look() },
    offers: (leg) => known.get(keyOf(leg)),
    near: (leg, along) => {
      const offers = known.get(keyOf(leg))
      return offers?.hasData ? offers.near : seen.get(`${keyOf(leg)} ${along}`)
    },
    hasFailed: (leg) => failed.has(keyOf(leg)),
    whenFound: (legs) => new Promise((resolve) => {
      if (legs.every(isFound)) return resolve()
      const stop = subscribe(() => { if (legs.every(isFound)) { stop(); resolve() } })
    }),
    failure: () => failure,
    retry: () => {
      failure = null
      failed.clear()
      store.settle(retrySearches)
      tell()
      if (isStarted) void run()
    },
    revision: () => revision,
    subscribe,
    start: () => {
      if (isStarted) return
      isStarted = true
      unsubscribe = store.subscribe(look)
      void run()
    },
    stop: () => {
      isStarted = false
      unsubscribe()
      cancel(true)
      searcher.close()
    },
  }
}
