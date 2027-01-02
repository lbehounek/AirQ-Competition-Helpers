// How the print of a map waits for the map (utils/printWait.ts). Each of these failed on the
// code before 2027-01-02, which waited a fixed 15 s for `idle` and printed whatever was there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrintCancelledError, PrintNetworkError, QUIET_MS, waitForMap, waitForWholeMap, watchTiles, type WatchedMap } from '../utils/printWait'

type Listener = (event?: unknown) => void
/** A map that says what the test tells it to. */
function fakeMap(sources: Record<string, unknown> = {}) {
  const lasting = new Map<string, Set<Listener>>(), once = new Map<string, Listener[]>()
  const map: WatchedMap = {
    on: (type, listener) => { lasting.set(type, (lasting.get(type) ?? new Set()).add(listener)) },
    off: (type, listener) => { lasting.get(type)?.delete(listener) },
    once: (type, listener) => { once.set(type, [...(once.get(type) ?? []), listener]) },
    getSource: (id) => sources[id],
  }
  const say = (type: string, event?: unknown) => {
    for (const listener of [...(lasting.get(type) ?? [])]) listener(event)
    for (const listener of once.get(type) ?? []) listener(event)
    once.delete(type)
  }
  return { map, say, listening: () => [...lasting.values()].reduce((sum, set) => sum + set.size, 0) }
}
const tileError = (status = 0) => ({ sourceId: 'base', tile: {}, error: { status } })
/** How a promise ended, without an unhandled rejection in between. */
const ending = (promise: Promise<unknown>) => { const end = { error: undefined as unknown, isDone: false }; promise.then(() => { end.isDone = true }, (error: unknown) => { end.error = error }); return end }

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('waitForMap', () => {
  it('waits as long as the map keeps getting somewhere, far beyond the 15 s of before', async () => {
    const { map, say, listening } = fakeMap(), end = ending(waitForMap(map, 'idle', { quietMs: 20_000, totalMs: 180_000 }))
    for (let second = 0; second < 90; second += 10) { await vi.advanceTimersByTimeAsync(10_000); say('data') }
    expect(end).toEqual({ error: undefined, isDone: false })
    say('idle')
    await vi.advanceTimersByTimeAsync(0)
    expect(end.isDone).toBe(true)
    // Nothing is left listening on a map that is about to be thrown away.
    expect(listening()).toBe(0)
  })

  it('gives up as a network failure when the map has been silent for the quiet time', async () => {
    // A minute by default: a slow line that still works must not be refused (second review, 2027-01-02).
    expect(QUIET_MS).toBe(60_000)
    const { map, say } = fakeMap(), end = ending(waitForMap(map, 'load', { quietMs: 20_000, totalMs: 180_000 }))
    await vi.advanceTimersByTimeAsync(15_000)
    say('dataloading')
    await vi.advanceTimersByTimeAsync(19_000)
    expect(end.error).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(end.error).toBeInstanceOf(PrintNetworkError)
  })

  it('has an end even when the map keeps talking for ever', async () => {
    const { map, say } = fakeMap(), end = ending(waitForMap(map, 'idle', { quietMs: 20_000, totalMs: 60_000 }))
    for (let second = 0; second < 70; second += 5) { await vi.advanceTimersByTimeAsync(5_000); say('render') }
    expect(end.error).toBeInstanceOf(PrintNetworkError)
  })

  it('ends at once when the user gives the print up, also when that was before it began', async () => {
    const { map } = fakeMap(), stop = new AbortController(), end = ending(waitForMap(map, 'idle', { signal: stop.signal }))
    stop.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect(end.error).toBeInstanceOf(PrintCancelledError)
    const again = ending(waitForMap(map, 'idle', { signal: stop.signal }))
    await vi.advanceTimersByTimeAsync(0)
    expect(again.error).toBeInstanceOf(PrintCancelledError)
  })
})

describe('waitForWholeMap', () => {
  it('is content with a map whose pictures all came', async () => {
    const { map, say } = fakeMap(), end = ending(waitForWholeMap(map, watchTiles(map)))
    say('idle')
    await vi.advanceTimersByTimeAsync(0)
    expect(end.isDone).toBe(true)
  })

  it('asks for failed pictures again and is content when they come', async () => {
    const setTiles = vi.fn(), { map, say } = fakeMap({ base: { tiles: ['https://tiles.example.com/{z}/{x}/{y}'], setTiles } })
    const end = ending(waitForWholeMap(map, watchTiles(map), { pauseMs: 1000 }))
    say('error', tileError())
    say('idle')
    await vi.advanceTimersByTimeAsync(999)
    expect(setTiles).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(setTiles).toHaveBeenCalledWith(['https://tiles.example.com/{z}/{x}/{y}'])
    expect(end.isDone).toBe(false)
    say('idle')
    await vi.advanceTimersByTimeAsync(0)
    expect(end).toEqual({ error: undefined, isDone: true })
  })

  it('refuses the print when pictures are still missing after the last try: no page with coarse blocks reported as done', async () => {
    const setTiles = vi.fn(), { map, say } = fakeMap({ base: { tiles: ['https://tiles.example.com/{z}/{x}/{y}'], setTiles } })
    const end = ending(waitForWholeMap(map, watchTiles(map), { tries: 3, pauseMs: 1000 }))
    for (const pause of [1000, 2000]) {
      say('error', tileError(503))
      say('idle')
      await vi.advanceTimersByTimeAsync(pause)
      expect(end.error).toBeUndefined()
    }
    expect(setTiles).toHaveBeenCalledTimes(2)
    say('error', tileError(503))
    say('idle')
    await vi.advanceTimersByTimeAsync(0)
    expect(end.error).toBeInstanceOf(PrintNetworkError)
  })

  it('refuses at once what cannot be asked for again', async () => {
    const { map, say } = fakeMap({ base: {} }), end = ending(waitForWholeMap(map, watchTiles(map), { pauseMs: 1000 }))
    say('error', tileError())
    say('idle')
    await vi.advanceTimersByTimeAsync(1000)
    expect(end.error).toBeInstanceOf(PrintNetworkError)
  })

  // A 404 at the zoom of the print is a hole in the page like any other failure; only an
  // error that is of no picture (the style, a font) is none.
  it('counts a picture the provider does not have (404) as missing, and an error of the style as none', async () => {
    const { map, say } = fakeMap({ base: {} }), tiles = watchTiles(map), end = ending(waitForWholeMap(map, tiles))
    say('error', { error: { status: 500 } })
    say('idle')
    await vi.advanceTimersByTimeAsync(0)
    expect(end.isDone).toBe(true)

    const other = fakeMap({ base: {} }), otherTiles = watchTiles(other.map), refused = ending(waitForWholeMap(other.map, otherTiles, { pauseMs: 10 }))
    other.say('data', { dataType: 'source', tile: {}, sourceId: 'base' })
    other.say('error', tileError(404))
    other.say('idle')
    await vi.advanceTimersByTimeAsync(10)
    expect(refused.error).toBeInstanceOf(PrintNetworkError)
    expect((refused.error as PrintNetworkError).missing).toBe(1)
    expect(otherTiles.counts()).toEqual({ missing: 1, loaded: 1 })
  })

  it('counts a picture that failed twice once, and begins anew with every try', async () => {
    const setTiles = vi.fn(), { map, say } = fakeMap({ base: { tiles: ['https://tiles.example.com/{z}/{x}/{y}'], setTiles } }), tiles = watchTiles(map)
    const picture = {}
    say('error', { sourceId: 'base', tile: picture, error: { status: 503 } })
    say('error', { sourceId: 'base', tile: picture, error: { status: 503 } })
    say('error', tileError(503))
    expect(tiles.counts().missing).toBe(2)
    expect(tiles.retry()).toBe(true)
    expect(tiles.counts()).toEqual({ missing: 0, loaded: 0 })
  })
})
