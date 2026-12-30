// The work behind the drawing: finds the ways the drawing waits for and those to offer.
//
// One thing at a time, and before each the newest drawing is asked what is most needed. So
// a click between two searches is served next, and nobody works on what is already gone.

import {
  answerSearch, CourseDataError, createTileSource, hasDataAt, LAYERS, legOptions, openSearches, retrySearches, wayAlong,
  type CourseDataFailure, type Followed, type Layer, type LegOption, type LegSearch, type LngLat, type Network,
  type ReadCourseData, type TileSource,
} from '@airq/shared-route-network'
import type { DrawingStore } from './drawingStore'

/** Room around a leg for a way that goes around, in kilometres. */
const MARGIN_KM = 8

/** The two ends of a leg. */
export interface LegEnds { readonly from: LngLat; readonly to: LngLat }

/** What can be offered for a leg. Without data there it is only the straight line. */
export interface LegOffers { readonly options: readonly LegOption[]; readonly hasData: boolean; readonly dataVersion: string }

export interface LegWorker {
  /** Say between which places ways will be offered; the first ones are the most urgent. */
  want: (legs: readonly LegEnds[]) => void
  /** The offers for a leg when they are known. */
  offers: (leg: LegEnds) => LegOffers | undefined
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

/** What has to be loaded to follow something. A combination does without lanes, see combine.ts. */
const layersFor = (along: Followed): readonly Layer[] => (along === 'mix' ? LAYERS.filter((layer) => layer !== 'lane') : [along])

/** Let the browser draw and take clicks. A search itself cannot be interrupted. */
const breathe = () => new Promise<void>((resolve) => { setTimeout(resolve) })

/** The worker of one open drawing. Does nothing until `start`. */
export function createLegWorker(store: DrawingStore, read: ReadCourseData): LegWorker {
  let source: Promise<TileSource> | null = null
  let wanted: readonly LegEnds[] = []
  let failure: CourseDataFailure | null = null
  let isStarted = false, isRunning = false, revision = 0
  const known = new Map<string, LegOffers>(), failed = new Set<string>()
  const listeners = new Set<() => void>()
  const tell = () => { revision += 1; listeners.forEach((listener) => listener()) }

  /** The index is read once; one that failed is asked for again the next time. */
  const open = () => {
    source ??= createTileSource(read).catch((error: unknown) => { source = null; throw error })
    return source
  }

  /** The lines around a leg, and whether there are data at both its ends. */
  async function linesFor({ from, to }: LegEnds, layers: readonly Layer[]) {
    const tiles = await open()
    const hasData = hasDataAt(tiles.index, from) && hasDataAt(tiles.index, to)
    const networks: Partial<Record<Layer, Network>> = {}
    if (hasData) await Promise.all(layers.map(async (layer) => { networks[layer] = await tiles.load(layer, [from, to], MARGIN_KM) }))
    await breathe()
    return { networks, hasData, dataVersion: tiles.index.data }
  }

  async function findOffers(leg: LegEnds) {
    const { networks, hasData, dataVersion } = await linesFor(leg, LAYERS)
    known.set(keyOf(leg), { options: legOptions(networks, leg.from, leg.to), hasData, dataVersion })
  }

  /** The way for a leg that waits. Often it is among the offers the user has just looked at. */
  async function answer(search: LegSearch) {
    const leg = { from: search.from.at, to: search.to.at }, offers = known.get(keyOf(leg))
    const offered = offers?.options.find(({ along }) => along === search.along)
    if (offers && offered) return { way: offered, dataVersion: offers.dataVersion }
    const { networks, dataVersion } = await linesFor(leg, layersFor(search.along))
    return { way: wayAlong(networks, search.along, leg.from, leg.to), dataVersion }
  }

  /** What to do now: first what the drawing waits for, then the offers. */
  function nextJob(): (() => Promise<void>) | null {
    const [search] = openSearches(store.get().present)
    if (search) {
      return () => answer(search).then(
        (found) => store.settle((drawing) => answerSearch(drawing, search, found)),
        (error: unknown) => { fail(error); store.settle((drawing) => answerSearch(drawing, search, 'noData')) },
      )
    }
    const leg = wanted.find((ends) => !isFound(ends))
    return leg ? () => findOffers(leg).catch((error: unknown) => { fail(error); failed.add(keyOf(leg)) }) : null
  }

  function fail(error: unknown) {
    // Anything else is a fault of ours. The leg gets no way either, but it must not pass unseen.
    if (!(error instanceof CourseDataError)) console.error('[drawing] the search failed:', error)
    failure = error instanceof CourseDataError ? error.failure : 'damaged'
  }

  async function run() {
    if (isRunning) return
    isRunning = true
    for (let job = nextJob(); isStarted && job; job = nextJob()) {
      await job()
      tell()
    }
    isRunning = false
  }

  const isFound = (leg: LegEnds) => known.has(keyOf(leg)) || failed.has(keyOf(leg))
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  // Every edit can bring a leg that waits.
  let unsubscribe = () => {}
  return {
    want: (legs) => { wanted = legs; if (isStarted) void run() },
    offers: (leg) => known.get(keyOf(leg)),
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
      unsubscribe = store.subscribe(() => void run())
      void run()
    },
    stop: () => { isStarted = false; unsubscribe() },
  }
}
