// 2026-12-31: a leg of 300 km was searched in the page, which did not answer for 5 s. Now a
// web worker does it. There is none in this test environment, so both ends are joined here
// by a port that copies the messages like a real one; a real worker is in the browser tests.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CourseDataError, encodeTile, searchMarginKm, tilesAround, type LngLat } from '@airq/shared-route-network'
import { createDrawingStore } from '../drawingStore'
import { createLegSearcher, type LegEnds, type LegOffers, type LegSearcher } from '../legSearcher'
import { createLegWorker } from '../legWorker'
import { createRemoteSearcher, type SearchPort } from '../remoteSearcher'
import { hostSearches, type FromSearch, type ToSearch } from '../searchHost'
import { A, B, C, D, smallNetwork } from './support/smallNetwork'
import { through } from './support/screen'

const LEG: LegEnds = { from: A, to: B }, OTHER: LegEnds = { from: B, to: C }
const never = () => new AbortController().signal
const nextTurn = () => new Promise<void>((resolve) => { setTimeout(resolve) })

/** Workers made for a searcher. `host` says what one does with the messages; the default is the real other end. */
function workers(network = smallNetwork()) {
  const started: { got: ToSearch[]; isTerminated: boolean; say: (message: FromSearch) => void; breakDown: () => void }[] = []
  const real = (say: (message: FromSearch) => void) => hostSearches(() => network.read, say)
  let host = real
  const start = (): SearchPort => {
    const listeners = new Map<string, (event: unknown) => void>()
    const say = (message: FromSearch) => { const data: unknown = structuredClone(message); setTimeout(() => listeners.get('message')?.({ data })) }
    const mine = { got: [] as ToSearch[], isTerminated: false, say, breakDown: () => listeners.get('error')?.({ message: 'broken' }) }
    started.push(mine)
    const take = host(say)
    return {
      addEventListener: ((type: string, listener: (event: unknown) => void) => { listeners.set(type, listener) }) as SearchPort['addEventListener'],
      postMessage: (message: ToSearch) => { const data = structuredClone(message); mine.got.push(data); setTimeout(() => { if (!mine.isTerminated) take(data) }) },
      terminate: () => { mine.isTerminated = true },
    }
  }
  return { network, started, start, setHost: (next: typeof real | null) => { host = next ?? real } }
}
/** A worker that starts and then works on its first question for ever, without hearing anything. */
const deaf = (say: (message: FromSearch) => void) => (message: ToSearch) => { if ('open' in message) say({ ready: true }) }

let log: ReturnType<typeof vi.spyOn>
beforeEach(() => { log = vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.useRealTimers(); log.mockRestore() })

describe('a search on another thread', () => {
  it('gives the same answers as one in the page, and is told the full address of the data', async () => {
    const { network, start, started } = workers()
    const remote = createRemoteSearcher(start, () => 'https://example.com/data', () => { throw new Error('not in the page') })
    const direct = createLegSearcher(network.read)
    for (const leg of [LEG, OTHER, { from: C, to: D }]) expect(await remote.offers(leg, never())).toEqual(await direct.offers(leg, never()))
    expect(await remote.way('water', LEG, never())).toEqual(await direct.way('water', LEG, never()))
    expect((await remote.way('water', OTHER, never())).way).toBeNull()
    expect(started).toHaveLength(1)
    expect(started[0].got[0]).toEqual({ open: 'https://example.com/data' })
  })
  // 2027-01-01: why a leg cannot go along something has to get over from the worker as well.
  it('says what lies near both ends of a leg', async () => {
    const { network, start } = workers(), remote = createRemoteSearcher(start, () => '', () => createLegSearcher(network.read))
    const beside: LegEnds = { from: [A[0], A[1] - 0.001], to: B }, { near } = await remote.offers(beside, never())
    expect(near.from).toEqual([{ along: 'water', distanceM: expect.closeTo(111, 0), isOn: false, at: A, parts: [expect.any(Number)] }])
    expect(near.to.map(({ along, distanceM }) => [along, distanceM])).toEqual(expect.arrayContaining([['water', 0], ['road', 0]]))
    // One way looks through one kind of lines only.
    expect((await remote.way('road', beside, never())).near).toEqual({ from: [], to: [{ along: 'road', distanceM: 0, isOn: true, at: B, parts: [expect.any(Number)] }] })
    const abroad = { from: [18.9, 47.5], to: [19.1, 47.6] } as const
    expect(await remote.offers(abroad, never())).toMatchObject({ hasData: false, near: { from: [], to: [] } })
    expect((await remote.way('road', abroad, never())).near).toBeUndefined()
  })
  it('says which file could not be read and why, like in the page', async () => {
    const { network, start } = workers()
    network.breakFiles('water', 'missing')
    const error = await createRemoteSearcher(start, () => '', () => createLegSearcher(network.read)).offers(LEG, never()).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(CourseDataError)
    expect(error).toMatchObject({ failure: 'missing', path: 'water/75_250.bin' })
  })

  it('that is cancelled ends at once, and the worker goes on with the next question', async () => {
    const { network, start, started } = workers(), remote = createRemoteSearcher(start, () => '', () => createLegSearcher(network.read))
    network.hold()
    const controller = new AbortController(), cancelled = remote.offers(LEG, controller.signal).catch((reason: unknown) => reason)
    await nextTurn()
    controller.abort(new Error('nobody waits'))
    expect(await cancelled).toMatchObject({ message: 'nobody waits' })
    network.release()
    expect((await remote.offers(OTHER, never())).options.map(({ along }) => along)).toEqual(['straight', 'road'])
    expect(started).toHaveLength(1)
    expect(started[0].got).toContainEqual({ id: 1, cancel: true })
  })
  it('that does not hear it is cancelled is thrown away, and what waits is asked anew', async () => {
    vi.useFakeTimers()
    const { network, start, started, setHost } = workers(), remote = createRemoteSearcher(start, () => '', () => createLegSearcher(network.read))
    setHost(deaf)
    const controller = new AbortController(), cancelled = remote.offers(LEG, controller.signal).catch(() => 'cancelled')
    await vi.advanceTimersByTimeAsync(10)
    setHost(null)
    controller.abort()
    let found: LegOffers | null = null
    void remote.offers(OTHER, never()).then((offers) => { found = offers })
    expect(await cancelled).toBe('cancelled')
    await vi.advanceTimersByTimeAsync(300)
    expect([started.length, found]).toEqual([1, null])
    await vi.advanceTimersByTimeAsync(1000)
    expect(started.map(({ isTerminated }) => isTerminated)).toEqual([true, false])
    expect(found!.options.map(({ along }) => along)).toEqual(['straight', 'road'])
  })

  // Found by a review on 2026-12-31: on a slow network every quick click threw the worker away
  // before it had loaded, and began to download it again.
  it('is not thrown away for a cancelled question while it is still loading', async () => {
    vi.useFakeTimers()
    const { network, start, started, setHost } = workers(), remote = createRemoteSearcher(start, () => '', () => createLegSearcher(network.read))
    // Loads for 5 s, then takes what has been sent meanwhile, as a real worker does.
    setHost((say) => {
      const take = hostSearches(() => network.read, say), loaded = new Promise<void>((done) => { setTimeout(done, 5000) })
      return (message) => { void loaded.then(() => take(message)) }
    })
    for (const leg of [LEG, OTHER, LEG]) {
      const controller = new AbortController(), cancelled = remote.offers(leg, controller.signal).catch(() => 'cancelled')
      await vi.advanceTimersByTimeAsync(600)
      controller.abort()
      expect(await cancelled).toBe('cancelled')
      await vi.advanceTimersByTimeAsync(600)
    }
    let found: LegOffers | null = null
    void remote.offers(OTHER, never()).then((offers) => { found = offers })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(started.map(({ isTerminated }) => isTerminated)).toEqual([false])
    expect(found!.options.map(({ along }) => along)).toEqual(['straight', 'road'])
  })
  it('is thrown away when it does not hear of a question cancelled before it was ready', async () => {
    vi.useFakeTimers()
    const { network, start, started, setHost } = workers(), remote = createRemoteSearcher(start, () => '', () => createLegSearcher(network.read))
    setHost(() => () => {})
    const controller = new AbortController()
    void remote.offers(LEG, controller.signal).catch(() => {})
    controller.abort()
    let found: LegOffers | null = null
    void remote.offers(OTHER, never()).then((offers) => { found = offers })
    await vi.advanceTimersByTimeAsync(5000)
    expect(started.map(({ isTerminated }) => isTerminated)).toEqual([false])
    setHost(null)
    started[0].say({ ready: true })
    await vi.advanceTimersByTimeAsync(1000)
    expect(started.map(({ isTerminated }) => isTerminated)).toEqual([true, false])
    expect(found!.options.map(({ along }) => along)).toEqual(['straight', 'road'])
  })

  it.each<[string, (made: ReturnType<typeof workers>) => () => SearchPort]>([
    ['is refused by the browser', () => () => { throw new DOMException('blocked', 'SecurityError') }],
    ['cannot be loaded', ({ start, started }) => () => { const port = start(); setTimeout(() => started[0].breakDown()); return port }],
  ])('is done in the page when the worker %s', async (_name, startOf) => {
    const made = workers()
    made.setHost(() => () => {})
    const remote = createRemoteSearcher(startOf(made), () => '', () => createLegSearcher(made.network.read))
    expect((await remote.offers(LEG, never())).options.map(({ along }) => along)).toEqual(['straight', 'water'])
    expect((await remote.offers(OTHER, never())).options.map(({ along }) => along)).toEqual(['straight', 'road'])
    expect(log).toHaveBeenCalledTimes(1)
  })
  it('that breaks down in the middle fails, and the next question gets a new worker', async () => {
    const { network, start, started, setHost } = workers(), remote = createRemoteSearcher(start, () => '', () => createLegSearcher(network.read))
    setHost(deaf)
    const broken = remote.offers(LEG, never()).catch((reason: unknown) => reason)
    await nextTurn(); await nextTurn()
    started[0].breakDown()
    expect(await broken).toBeInstanceOf(Error)
    setHost(null)
    expect((await remote.offers(LEG, never())).options).toHaveLength(2)
    expect(started.map(({ isTerminated }) => isTerminated)).toEqual([true, false])
    // The course is secret until the competition: nothing of it may get into the log.
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/15\.|50\./)
  })
  it('that is closed keeps no worker', async () => {
    const { network, start, started } = workers(), remote = createRemoteSearcher(start, () => '', () => createLegSearcher(network.read))
    await remote.offers(LEG, never())
    remote.close()
    expect(started[0].isTerminated).toBe(true)
  })
})

// 2027-01-01: the search looked farther around a long leg than its map was loaded for, so a main
// road that swings out was left for side roads, unless a leg searched before had loaded it.
describe('the map for a leg', () => {
  it('reaches as far around a long leg as the search looks', async () => {
    const from: LngLat = [12.37, 50.1], to: LngLat = [14.4, 50.1], marginKm = searchMarginKm(from, to)
    const around = tilesAround([from, to], 0.2, marginKm)
    expect(around.length).toBeGreaterThan(tilesAround([from, to], 0.2, 8).length)
    const asked: string[] = [], empty = encodeTile([])
    const sizes = Object.fromEntries(tilesAround([from, to], 0.2, marginKm + 40).map((name) => [name, empty.length]))
    const index = { format: 2, area: 'test', tile: 0.2, scale: 100_000, data: '2026-10-27', attribution: 'test', layers: { road: sizes, lane: sizes, rail: sizes, water: sizes, power: sizes } }
    const searcher = createLegSearcher((path) => {
      if (path.startsWith('road/')) asked.push(path.slice('road/'.length, -'.bin'.length))
      return Promise.resolve(Uint8Array.from(path === 'index.json' ? new TextEncoder().encode(JSON.stringify(index)) : empty).buffer)
    })
    await searcher.way('road', { from, to }, never())
    expect([...asked].sort()).toEqual([...around].sort())
  })
})

describe('the work for an open drawing', () => {
  /** A searcher that never finds anything and remembers who was asked and who was sent away. */
  function endless() {
    const asked: { leg: LegEnds; along?: string; signal: AbortSignal }[] = []
    const wait = (signal: AbortSignal) => new Promise<never>((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason as Error)) })
    const searcher: LegSearcher = {
      offers: (leg, signal) => { asked.push({ leg, signal }); return wait(signal) },
      way: (along, leg, signal) => { asked.push({ leg, along, signal }); return wait(signal) },
      close: vi.fn(),
    }
    return { asked, searcher }
  }

  it('lets go of a leg nobody looks at any more, and begins the new one at once', async () => {
    const { asked, searcher } = endless(), worker = createLegWorker(createDrawingStore(through([A, B, C])), searcher)
    worker.start()
    worker.want([LEG])
    worker.want([{ from: [...A], to: [...B] }]) // the same leg, said once more
    expect(asked.map(({ signal }) => signal.aborted)).toEqual([false])
    worker.want([OTHER])
    await nextTurn()
    expect(asked.map(({ leg, signal }) => [leg, signal.aborted])).toEqual([[LEG, true], [OTHER, false]])
    expect([worker.failure(), worker.hasFailed(LEG)]).toEqual([null, false])
    worker.stop()
    expect(asked[1].signal.aborted).toBe(true)
    expect(searcher.close).toHaveBeenCalled()
  })
  it('tries one way as well, asks for nothing twice, and has it ready for the leg that then goes along it', async () => {
    const network = smallNetwork(), searcher = createLegSearcher(network.read), way = vi.spyOn(searcher, 'way')
    const store = createDrawingStore(through([A, B, C])), worker = createLegWorker(store, searcher)
    worker.start()
    worker.want([{ ...LEG, along: 'water' }, { ...LEG, along: 'rail' }])
    expect(worker.way(LEG, 'water')).toBeUndefined()
    await vi.waitFor(() => expect(worker.way(LEG, 'rail')).toBeNull())
    expect(worker.way(LEG, 'water')).toMatchObject({ along: 'water' })
    store.settle((drawing) => ({ ...drawing, legs: drawing.legs.map((one, i) => (i === 0 ? { along: 'water', state: 'searching', scenic: true, line: [A, B] } : one)) }))
    await vi.waitFor(() => expect(store.get().present.legs[0]).toMatchObject({ along: 'water', state: 'done' }))
    expect(way).toHaveBeenCalledTimes(2)
    // All the ways at once say it too, but not that there is no combination: one that is nothing new is left out of them.
    worker.want([LEG])
    await worker.whenFound([LEG])
    expect([worker.way(LEG, 'road'), worker.way(LEG, 'mix')]).toEqual([null, undefined])
    worker.stop()
  })
  it('lets go of a search whose point has moved', async () => {
    const water = { along: 'water', state: 'searching', scenic: true } as const
    const store = createDrawingStore(through([A, B, C], { 0: water })), { asked, searcher } = endless()
    const worker = createLegWorker(store, searcher)
    worker.start()
    store.edit((drawing) => ({ ...drawing, rules: { kind: 'fai', discipline: 'rally' } }), { what: 'rules' })
    expect(asked[0].signal.aborted).toBe(false)
    store.edit(() => through([D, B, C], { 0: water }), { what: 'move' })
    await nextTurn()
    expect(asked.map(({ along, leg, signal }) => [along, leg.from, signal.aborted])).toEqual([['water', A, true], ['water', D, false]])
    expect(store.get().present.legs[0].state).toBe('searching')
    worker.stop()
  })
})
