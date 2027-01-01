// How a way for one leg is looked for: the questions, and the plain answer to them.
//
// The search is long work without a pause: 5 s of a fast processor for a leg of 300 km. So
// the application lets a web worker answer (remoteSearcher.ts, searchHost.ts), which runs the
// very same searcher as the tests and a browser without workers do here.

import {
  createTileSource, hasDataAt, LAYERS, nearLines, offeredWays, searchMarginKm, SEARCHED, wayAlong,
  type Followed, type Layer, type LegOption, type LngLat, type NearLine, type Network, type ReadCourseData, type TileSource,
} from '@airq/shared-route-network'

/** The two ends of a leg. */
export interface LegEnds { readonly from: LngLat; readonly to: LngLat }

/**
 * The lines near each end of a leg, a few of each kind and the nearest first. A way begins and
 * ends only on a line, so this says why there is none and where the points would have to be.
 */
export interface LegNear { readonly from: readonly NearLine[]; readonly to: readonly NearLine[] }

/** What can be offered for a leg, and what lies near its ends. Without data there it is only the straight line and nothing. */
export interface LegOffers { readonly options: readonly LegOption[]; readonly near: LegNear; readonly hasData: boolean; readonly dataVersion: string }

/**
 * The way along one thing, null when nothing leads there. `near` knows only the kinds of
 * lines that were looked through for it; it is missing where there are no data, because then
 * nobody knows what lies there.
 */
export interface LegWay { readonly way: LegOption | null; readonly near?: LegNear; readonly dataVersion: string }

/**
 * Answers questions about legs. Both reject with a `CourseDataError` when the map data cannot
 * be read, and with the reason of `signal` when nobody waits for the answer any more.
 */
export interface LegSearcher {
  offers: (leg: LegEnds, signal: AbortSignal) => Promise<LegOffers>
  way: (along: Followed, leg: LegEnds, signal: AbortSignal) => Promise<LegWay>
  /** Let go of everything. The next question begins anew. */
  close: () => void
}

/** What has to be loaded to follow something. A combination does without lanes, see combine.ts. */
const layersFor = (along: Followed): readonly Layer[] => (along === 'mix' ? LAYERS.filter((layer) => layer !== 'lane') : [along])

/** Let whoever shares this thread do something: the browser draw, the worker hear that a search is cancelled. */
const breathe = () => new Promise<void>((resolve) => { setTimeout(resolve) })

/** `work`, or a rejection as soon as `signal` is aborted. The work itself may go on; what it loads stays loaded. */
export function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason as Error)
    if (signal.aborted) onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

/** A searcher that works on the thread it is called in. */
export function createLegSearcher(read: ReadCourseData): LegSearcher {
  let source: Promise<TileSource> | null = null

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
    // Exactly the room the search looks in; with less the answer would depend on what was loaded before.
    const marginKm = searchMarginKm(from, to)
    if (hasData) await Promise.all(layers.map(async (layer) => { networks[layer] = await tiles.load(layer, [from, to], marginKm) }))
    return { networks, hasData, dataVersion: tiles.index.data }
  }

  const nearOf = (networks: Partial<Record<Layer, Network>>, { from, to }: LegEnds): LegNear => ({ from: nearLines(networks, from), to: nearLines(networks, to) })

  /** One way of many. The search itself cannot be interrupted, so the pause is before each. */
  async function wayOf(networks: Partial<Record<Layer, Network>>, along: Followed, { from, to }: LegEnds, signal: AbortSignal) {
    await breathe()
    signal.throwIfAborted()
    return wayAlong(networks, along, from, to)
  }

  return {
    offers: async (leg, signal) => {
      const { networks, hasData, dataVersion } = await unlessAborted(linesFor(leg, LAYERS), signal)
      const usable: LegOption[] = []
      if (hasData) {
        for (const along of SEARCHED) {
          const way = await wayOf(networks, along, leg, signal)
          if (way) usable.push(way)
        }
      }
      return { options: offeredWays(usable, leg.from, leg.to), near: nearOf(networks, leg), hasData, dataVersion }
    },
    way: async (along, leg, signal) => {
      const { networks, hasData, dataVersion } = await unlessAborted(linesFor(leg, layersFor(along)), signal)
      return { way: await wayOf(networks, along, leg, signal), ...(hasData && { near: nearOf(networks, leg) }), dataVersion }
    },
    close: () => { source = null },
  }
}
