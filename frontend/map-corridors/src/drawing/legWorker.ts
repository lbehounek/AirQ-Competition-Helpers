// The work behind the drawing: finds the ways the drawing waits for and those to offer.
//
// One thing at a time, and before each the newest drawing is asked what is most needed. So
// a click between two searches is served next, and nobody works on what is already gone.
// The search itself is done by a `LegSearcher`, in the application on another thread.

import {
  answerSearch, CourseDataError, openSearches, retrySearches,
  type CourseDataFailure, type Followed, type LegOption, type LegSearch,
} from '@airq/shared-route-network'
import type { DrawingStore } from './drawingStore'
import type { LegEnds, LegNear, LegOffers, LegSearcher, LegWay } from './legSearcher'

/** What somebody wants to know: all the ways between two places, or with `along` only whether one leads along that. */
export interface Wanted extends LegEnds { readonly along?: Followed }

export interface LegWorker {
  /** Say what will be needed; the first ones are the most urgent. */
  want: (wanted: readonly Wanted[]) => void
  /** The offers for a leg when they are known. */
  offers: (leg: LegEnds) => LegOffers | undefined
  /**
   * What lies near the ends of a leg of the kind `along` is, as far as anybody has looked.
   * Known also for a leg whose way was searched and not found, before its offers are.
   */
  near: (leg: LegEnds, along: Followed) => LegNear | undefined
  /** The way along one thing when it is known, null when there is none. */
  way: (leg: LegEnds, along: Followed) => LegOption | null | undefined
  /** Whether looking for it failed. */
  hasFailed: (one: Wanted) => boolean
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
const wayKey = (leg: LegEnds, along: Followed) => `${keyOf(leg)} ${along}`
const wantedKey = (one: Wanted) => (one.along ? wayKey(one, one.along) : keyOf(one))
const endsOf = ({ from, to }: LegSearch): LegEnds => ({ from: from.at, to: to.at })

/** Something being worked on. `isNeeded` says whether anybody still waits for it. */
interface Job { readonly isNeeded: () => boolean; readonly work: (signal: AbortSignal) => Promise<void> }

/** The worker of one open drawing. Does nothing until `start`. */
export function createLegWorker(store: DrawingStore, searcher: LegSearcher): LegWorker {
  let wanted: readonly Wanted[] = []
  let failure: CourseDataFailure | null = null
  let isStarted = false, isRunning = false, revision = 0
  /** Ends the job that is being worked on, when it is no longer needed or when `isAnyway`. */
  let cancel: (isAnyway: boolean) => void = () => {}
  const known = new Map<string, LegOffers>(), failed = new Set<string>()
  /** The answers of the searches for one way, by the leg and what it was to go along. */
  const ways = new Map<string, LegWay>()
  const listeners = new Set<() => void>()
  const tell = () => { revision += 1; listeners.forEach((listener) => listener()) }

  /** The way along one thing. Often it is among the offers the user has just looked at. */
  async function wayOf(leg: LegEnds, along: Followed, signal: AbortSignal): Promise<Pick<LegWay, 'way' | 'dataVersion'>> {
    const offers = known.get(keyOf(leg)), offered = offers?.options.find((option) => option.along === along)
    if (offers && offered) return { way: offered, dataVersion: offers.dataVersion }
    const key = wayKey(leg, along), found = ways.get(key) ?? await searcher.way(along, leg, signal)
    // Before the answer gets into the drawing: whoever hears of a lost leg asks at once why.
    ways.set(key, found)
    return found
  }

  /** What to do now: first what the drawing waits for, then the offers. */
  function nextJob(): Job | null {
    const [search] = openSearches(store.get().present)
    if (search) {
      const isSame = (other: LegSearch) => other.along === search.along && keyOf(endsOf(other)) === keyOf(endsOf(search))
      return {
        isNeeded: () => openSearches(store.get().present).some(isSame),
        work: async (signal) => {
          const found = await wayOf(endsOf(search), search.along, signal).catch((error: unknown) => {
            if (signal.aborted) return null
            fail(error)
            return 'noData' as const
          })
          if (found) store.settle((drawing) => answerSearch(drawing, search, found))
        },
      }
    }
    const next = wanted.find((one) => !isFound(one))
    if (!next) return null
    const key = wantedKey(next), { from, to, along } = next
    return {
      isNeeded: () => wanted.some((one) => wantedKey(one) === key),
      work: (signal) => (along ? wayOf({ from, to }, along, signal) : searcher.offers({ from, to }, signal).then((offers) => { known.set(key, offers) })).then(
        () => {},
        (error: unknown) => { if (!signal.aborted) { fail(error); failed.add(key) } },
      ),
    }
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

  /** The way along one thing, as far as anybody has looked. The offers do without a combination that is nothing new, so they cannot say there is none. */
  const knownWay = (leg: LegEnds, along: Followed): LegOption | null | undefined => {
    const offers = known.get(keyOf(leg)), offered = offers?.options.find((option) => option.along === along)
    return offered ?? (offers?.hasData && along !== 'mix' ? null : ways.get(wayKey(leg, along))?.way)
  }
  const isFound = (one: Wanted) => failed.has(wantedKey(one)) || (one.along ? knownWay(one, one.along) !== undefined : known.has(keyOf(one)))
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  // Every edit can bring a leg that waits.
  let unsubscribe = () => {}
  return {
    want: (now) => { wanted = now; look() },
    offers: (leg) => known.get(keyOf(leg)),
    near: (leg, along) => {
      const offers = known.get(keyOf(leg))
      return offers?.hasData ? offers.near : ways.get(wayKey(leg, along))?.near
    },
    way: knownWay,
    hasFailed: (one) => failed.has(wantedKey(one)),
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
