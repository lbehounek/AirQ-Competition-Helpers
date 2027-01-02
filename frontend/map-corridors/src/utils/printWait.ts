// How the print of a map waits for the map. A fixed 15 s for the whole base map was too
// little on a slow line or a slow computer and far too long when the network was gone; and a
// map whose pictures failed to load still reported itself finished, so a sheet with coarse
// blocks in it was saved as a good print (review of 2027-01-02).

/** The base map did not arrive, or not all of it: the network, as far as the app can tell. */
export class PrintNetworkError extends Error {}
/** The user gave the print up. Nothing to report. */
export class PrintCancelledError extends Error {}

/** How long nothing at all may happen on the map before the print gives up. */
export const QUIET_MS = 20_000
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

interface TileError { sourceId?: string; tile?: unknown; error?: { status?: number } }

/**
 * Notes which sources of the map had a picture that failed to load. A place the provider has
 * no picture for (404) is no failure: the map is whole without it.
 */
export function watchTiles(map: WatchedMap) {
  const failed = new Set<string>()
  const onError: Listener = (event) => {
    const { sourceId, tile, error } = (event ?? {}) as TileError
    // A failed picture of a source nobody named still counts: it cannot be asked for again, so the print is refused.
    if (tile && error?.status !== 404) failed.add(sourceId ?? '')
  }
  map.on('error', onError)
  return {
    failed: (): string[] => [...failed],
    /** Ask for all pictures of the failed sources again; false when one of them cannot be asked. */
    retry: (): boolean => {
      const sources = [...failed].map((id) => map.getSource?.(id) as { tiles?: string[]; setTiles?: (tiles: string[]) => unknown } | undefined)
      failed.clear()
      if (sources.some((source) => !source?.setTiles || !source.tiles)) return false
      for (const source of sources) source!.setTiles!([...source!.tiles!])
      return true
    },
    stop: () => { map.off('error', onError) },
  }
}

/**
 * Wait until the whole map is drawn, with every picture of its base map. Failed pictures are
 * asked for again, after a pause that grows; when some are still missing after `tries`, the
 * print is REFUSED with a `PrintNetworkError`. A map for a competition with blurred blocks in
 * it is worse than none: among forty printed copies nobody notices it before the briefing.
 */
export async function waitForWholeMap(map: WatchedMap, tiles: ReturnType<typeof watchTiles>, options: WaitOptions & { tries?: number; pauseMs?: number } = {}): Promise<void> {
  const { tries = TILE_TRIES, pauseMs = 1500 } = options
  for (let attempt = 1; ; attempt += 1) {
    await waitForMap(map, 'idle', options)
    if (!tiles.failed().length) return
    if (attempt >= tries) throw new PrintNetworkError('Some pictures of the base map did not load')
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => { clearTimeout(timer); reject(new PrintCancelledError('The print was cancelled')) }
      const timer = setTimeout(() => { options.signal?.removeEventListener('abort', onAbort); resolve() }, pauseMs * attempt)
      options.signal?.addEventListener('abort', onAbort)
    })
    if (!tiles.retry()) throw new PrintNetworkError('Some pictures of the base map did not load')
  }
}
