// How the print of a map waits for the map. A fixed 15 s for the whole base map was too
// little on a slow line or a slow computer and far too long when the network was gone; and a
// map whose pictures failed to load still reported itself finished, so a sheet with coarse
// blocks in it was saved as a good print (review of 2027-01-02).

/**
 * The base map did not arrive, or not all of it: the network, as far as the app can tell.
 * `missing` says how many of its pictures were still missing after the last try, when the
 * others did come: then the user may choose to print without them. Null when nothing came
 * at all, or the map fell silent: there is nothing to print.
 */
export class PrintNetworkError extends Error {
  readonly missing: number | null
  constructor(message: string, missing: number | null = null) { super(message); this.missing = missing }
}
/** The user gave the print up. Nothing to report. */
export class PrintCancelledError extends Error {}

/**
 * How long nothing at all may happen on the map before the print gives up. A slow line that
 * still works can be silent for half a minute between two pictures; the wait is visible and
 * can be cancelled, so a long limit costs the user nothing.
 */
export const QUIET_MS = 60_000
/** How long one wait may take while things keep happening. */
export const TOTAL_MS = 180_000
/** How many times the pictures of the base map are asked for before the print is refused. */
export const TILE_TRIES = 3

type Listener = (event?: unknown) => void
/** What is needed of the map; both map libraries have it. */
export interface WatchedMap {
  on: (type: string, listener: Listener) => unknown
  off: (type: string, listener: Listener) => unknown
  once: (type: string, listener: Listener) => unknown
  getSource?: (id: string) => unknown
}

/** Everything a map reports while it is getting somewhere. */
const SIGNS_OF_LIFE = ['data', 'dataloading', 'render', 'error'] as const

export interface WaitOptions {
  /** Gives the wait up from outside: the user's "Cancel". */
  signal?: AbortSignal
  quietMs?: number
  totalMs?: number
}

/**
 * Wait until the map reports `event`. The limit goes by progress: the wait ends with a
 * `PrintNetworkError` when the map has been silent for `quietMs`, or after `totalMs` in all,
 * and with a `PrintCancelledError` as soon as `signal` says so.
 */
export function waitForMap(map: WatchedMap, event: 'load' | 'idle', { signal, quietMs = QUIET_MS, totalMs = TOTAL_MS }: WaitOptions = {}): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let quiet: ReturnType<typeof setTimeout>
    const giveUp = () => end(() => reject(new PrintNetworkError(`The map did not report '${event}'`)))
    const alive = () => { clearTimeout(quiet); quiet = setTimeout(giveUp, quietMs) }
    const total = setTimeout(giveUp, totalMs)
    const onAbort = () => end(() => reject(new PrintCancelledError('The print was cancelled')))
    function end(settle: () => void) {
      clearTimeout(quiet)
      clearTimeout(total)
      for (const sign of SIGNS_OF_LIFE) map.off(sign, alive)
      signal?.removeEventListener('abort', onAbort)
      settle()
    }
    if (signal?.aborted) return onAbort()
    signal?.addEventListener('abort', onAbort)
    for (const sign of SIGNS_OF_LIFE) map.on(sign, alive)
    alive()
    map.once(event, () => end(resolve))
  })
}

interface TileEvent { sourceId?: string; tile?: object; dataType?: string }

/**
 * Notes which pictures of the map failed to load, and how many came. Every failure counts,
 * a 404 too: at the zoom of the print a picture the provider does not have is a hole in the
 * page all the same, and the app cannot tell "outside what we cover" from "lost" by a number.
 * Nobody is stuck by it: when the rest of the map did come, the user may print without them.
 */
export function watchTiles(map: WatchedMap) {
  // By picture, so that one asked for twice counts once; a new try begins a new count.
  let failed = new Map<object, string>(), loaded = new Set<object>()
  const onError: Listener = (event) => {
    const { sourceId, tile } = (event ?? {}) as TileEvent
    // A failed picture of a source nobody named still counts: it cannot be asked for again.
    if (tile) failed.set(tile, sourceId ?? '')
  }
  const onData: Listener = (event) => {
    const { tile, dataType } = (event ?? {}) as TileEvent
    if (tile && dataType === 'source' && !failed.has(tile)) loaded.add(tile)
  }
  map.on('error', onError)
  map.on('data', onData)
  return {
    failed: (): string[] => [...new Set(failed.values())],
    /** How many pictures are missing, and how many came, in this try. */
    counts: () => ({ missing: failed.size, loaded: loaded.size }),
    /** Ask for all pictures of the failed sources again; false when one of them cannot be asked. */
    retry: (): boolean => {
      const sources = [...new Set(failed.values())].map((id) => map.getSource?.(id) as { tiles?: string[]; setTiles?: (tiles: string[]) => unknown } | undefined)
      if (sources.some((source) => !source?.setTiles || !source.tiles)) return false
      failed = new Map()
      loaded = new Set()
      for (const source of sources) source!.setTiles!([...source!.tiles!])
      return true
    },
    stop: () => { map.off('error', onError); map.off('data', onData) },
  }
}

/**
 * Wait until the whole map is drawn, with every picture of its base map. Failed pictures are
 * asked for again, after a pause that grows; when some are still missing after `tries`, the
 * print is REFUSED with a `PrintNetworkError` that says how many. A map for a competition
 * with blurred squares in it is worse than none: among forty printed copies nobody notices
 * it before the briefing. One picture a provider never has must not block every print for
 * good, though: with `acceptsMissing`, the user's informed choice, the map is taken as it is
 * after the same tries. Returns the number of pictures that are missing in it.
 */
export async function waitForWholeMap(map: WatchedMap, tiles: ReturnType<typeof watchTiles>, options: WaitOptions & { tries?: number; pauseMs?: number; acceptsMissing?: boolean } = {}): Promise<number> {
  const { tries = TILE_TRIES, pauseMs = 1500, acceptsMissing = false } = options
  /** Missing pictures among others that came can be printed around; with none that came there is no map. */
  const refusal = () => { const { missing, loaded } = tiles.counts(); return new PrintNetworkError('Some pictures of the base map did not load', loaded > 0 ? missing : null) }
  for (let attempt = 1; ; attempt += 1) {
    await waitForMap(map, 'idle', options)
    const { missing, loaded } = tiles.counts()
    if (!missing) return 0
    if (attempt >= tries) { if (acceptsMissing && loaded > 0) return missing; throw refusal() }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => { clearTimeout(timer); reject(new PrintCancelledError('The print was cancelled')) }
      const timer = setTimeout(() => { options.signal?.removeEventListener('abort', onAbort); resolve() }, pauseMs * attempt)
      options.signal?.addEventListener('abort', onAbort)
    })
    if (!tiles.retry()) { if (acceptsMissing && loaded > 0) return missing; throw refusal() }
  }
}
