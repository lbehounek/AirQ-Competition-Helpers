// The print of a map as a whole (utils/mapCapture.ts) with a map that can fail: that the
// waiting, the asking again, the refusal, the cancel and the filter of what is off the sheet
// are really used by it. The second review of 2027-01-02 found that each could be taken out
// of captureMapForPrint without one unit test noticing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureMapForPrint, type PrintPage } from '../utils/mapCapture'
import { PrintCancelledError, PrintNetworkError } from '../utils/printWait'

type Listener = (event?: unknown) => void
/** What the map being printed does: how many of its tries leave one picture missing, and how many pictures come. */
const script = vi.hoisted(() => ({ failingTries: 0, loaded: 3, tries: 0, setTiles: 0, maps: 0, removed: 0 }))
vi.mock('../mapEngine', () => ({
  setEngineAccessToken: () => {},
  gl: {
    Map: class PrintMap {
      lasting = new Map<string, Set<Listener>>()
      constructor() { script.maps += 1 }
      on(type: string, listener: Listener) { this.lasting.set(type, (this.lasting.get(type) ?? new Set()).add(listener)) }
      off(type: string, listener: Listener) { this.lasting.get(type)?.delete(listener) }
      say(type: string, event: unknown) { for (const listener of [...(this.lasting.get(type) ?? [])]) listener(event) }
      once(event: string, handler: () => void) {
        if (event === 'load') return handler()
        if (event !== 'idle') return
        // One try of the base map: its pictures come, and one of them fails while the script says so.
        script.tries += 1
        for (let i = 0; i < script.loaded; i += 1) this.say('data', { dataType: 'source', sourceId: 'base', tile: {} })
        if (script.tries <= script.failingTries) this.say('error', { sourceId: 'base', tile: {}, error: { status: 503 } })
        handler()
      }
      getSource() { return { tiles: ['https://tiles.example.com/{z}/{x}/{y}'], setTiles: () => { script.setTiles += 1 } } }
      fitBounds() {}
      jumpTo() {}
      // A degree is 100 px from the corner, for what is printed without a page of its own.
      project([lng, lat]: [number, number]) { return { x: (lng - 14) * 100, y: (51 - lat) * 100 } }
      getCanvas() { return document.createElement('canvas') }
      remove() { script.removed += 1 }
    },
  },
}))

/** Everything written onto the finished picture. */
let written: string[]
beforeEach(() => {
  Object.assign(script, { failingTries: 0, loaded: 3, tries: 0, setTiles: 0, maps: 0, removed: 0 })
  written = []
  vi.useFakeTimers()
  const ctx = new Proxy({ measureText: (text: string) => ({ width: text.length * 20 }), fillText: (text: string) => { written.push(text) } } as Record<string, unknown>, {
    get: (target, name: string) => target[name] ?? (() => {}), set: () => true,
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as RenderingContext)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['picture'])))
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const print = (more: Partial<Parameters<typeof captureMapForPrint>[0]> = {}) => captureMapForPrint({ bbox: [[14, 50], [15, 51]], style: 'x', attribution: '', overlays: [], markers: [], ...more })
/** How a print ended, while the pauses between its tries are let pass. */
async function ended<T>(promise: Promise<T>): Promise<{ value?: T; error?: unknown }> {
  const end: { value?: T; error?: unknown } = {}
  promise.then((value) => { end.value = value }, (error: unknown) => { end.error = error })
  await vi.advanceTimersByTimeAsync(30_000)
  return end
}

describe('the print of a map whose base map does not all come', () => {
  it('asks for the missing pictures again and prints when they come', async () => {
    script.failingTries = 2
    const { value } = await ended(print())
    expect(value).toMatchObject({ missing: 0 })
    expect([script.tries, script.setTiles]).toEqual([3, 2])
  })

  it('makes nothing when one is still missing after the third try, and says how many', async () => {
    script.failingTries = 99
    const { value, error } = await ended(print())
    expect(value).toBeUndefined()
    expect(error).toBeInstanceOf(PrintNetworkError)
    expect((error as PrintNetworkError).missing).toBe(1)
    expect(script.tries).toBe(3)
    // The map that was made for it is thrown away.
    expect(script.removed).toBe(script.maps)
  })

  it('says of no number when nothing came at all: there is no map to print around the holes', async () => {
    Object.assign(script, { failingTries: 99, loaded: 0 })
    const { error } = await ended(print())
    expect(error).toBeInstanceOf(PrintNetworkError)
    expect((error as PrintNetworkError).missing).toBeNull()
  })

  it('prints all the same for a user who was told and wants it, after the same tries, and says what is missing', async () => {
    script.failingTries = 99
    const { value, error } = await ended(print({ acceptsMissing: true }))
    expect(error).toBeUndefined()
    expect(value).toMatchObject({ missing: 1 })
    expect(script.tries).toBe(3)
  })

  it('still makes nothing for that user when nothing came at all', async () => {
    Object.assign(script, { failingTries: 99, loaded: 0 })
    expect((await ended(print({ acceptsMissing: true }))).error).toBeInstanceOf(PrintNetworkError)
  })
})

describe('a print that is given up', () => {
  it('ends as cancelled and makes no picture, before the map and between two tries', async () => {
    const stop = new AbortController()
    stop.abort()
    expect((await ended(print({ signal: stop.signal }))).error).toBeInstanceOf(PrintCancelledError)

    script.failingTries = 99
    const later = new AbortController(), running = print({ signal: later.signal })
    const end: { error?: unknown } = {}
    running.catch((error: unknown) => { end.error = error })
    await vi.advanceTimersByTimeAsync(500)
    later.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect(end.error).toBeInstanceOf(PrintCancelledError)
    expect(script.tries).toBe(1)
  })
})

describe('what is written on a page of its own', () => {
  const page: PrintPage = {
    width: 400, height: 300, source: { width: 200, height: 150, center: [14.5, 50.5], zoom: 9 }, edge: 20, mime: 'image/jpeg',
    area: { x: 10, y: 10, width: 380, height: 280 },
    // A degree is 100 px from the middle of the page.
    project: ([lng, lat]) => ({ x: 200 + (lng - 14.5) * 100, y: 150 - (lat - 50.5) * 100 }),
    draw: () => {}, finish: () => {},
  }
  const markers = [{ lng: 14.6, lat: 50.5, text: 'ON-SHEET' }, { lng: 19, lat: 50.5, text: 'FAR-EAST' }, { lng: 14.5, lat: 44, text: 'FAR-SOUTH' }]

  it('has the names of the photos on the sheet and of no other', async () => {
    const { value, error } = await ended(print({ page, markers }))
    expect(error).toBeUndefined()
    expect(value).toBeDefined()
    expect(written).toContain('ON-SHEET')
    expect(written).not.toContain('FAR-EAST')
    expect(written).not.toContain('FAR-SOUTH')
  })

  it('has all of them when the course is fitted into the paper, which holds everything', async () => {
    await ended(print({ markers }))
    expect(written).toEqual(expect.arrayContaining(['ON-SHEET', 'FAR-EAST', 'FAR-SOUTH']))
  })
})
