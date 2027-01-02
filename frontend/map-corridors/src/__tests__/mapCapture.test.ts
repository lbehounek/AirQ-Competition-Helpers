import { describe, it, expect, vi, afterEach } from 'vitest'
import { captureMapForPrint, detectOrientation, isOnPage, PrintContextLostError, resolveLabelCollisions, withTimeout } from '../utils/mapCapture'
import type { PrintLabelBox } from '../utils/mapCapture'

/** Handlers of the map being printed, by event; 'load' and 'idle' come at once. */
const mapEvents = vi.hoisted(() => new Map<string, () => void>())
/** The event during which the graphics card gives up, instead of the event itself. */
const failure = vi.hoisted(() => ({ insteadOf: '' }))
vi.mock('../mapEngine', () => ({
  setEngineAccessToken: () => {},
  gl: {
    // Named PrintMap, because the class would otherwise hide the global Map.
    Map: class PrintMap {
      once(event: string, handler: () => void) {
        mapEvents.set(event, handler)
        if (event === failure.insteadOf) setTimeout(() => mapEvents.get('webglcontextlost')?.())
        else if (event === 'load' || event === 'idle') handler()
      }
      // What the map says on its way: nothing here, it is ready at once.
      on() {}
      off() {}
      fitBounds() {}
      getCanvas() { return document.createElement('canvas') }
      remove() {}
    },
  },
}))

// ---------------------------------------------------------------------------
// detectOrientation
// ---------------------------------------------------------------------------
describe('detectOrientation', () => {
  const LANDSCAPE_W = 3508
  const PORTRAIT_W = 2480

  it('wide track near equator → landscape', () => {
    // 2° lng × 1° lat at equator — lng dominates
    const bbox: [[number, number], [number, number]] = [[10, -0.5], [12, 0.5]]
    expect(detectOrientation(bbox).width).toBe(LANDSCAPE_W)
  })

  it('tall track near equator → portrait', () => {
    // 0.5° lng × 2° lat at equator — lat dominates
    const bbox: [[number, number], [number, number]] = [[10, -1], [10.5, 1]]
    expect(detectOrientation(bbox).width).toBe(PORTRAIT_W)
  })

  it('square track near equator → landscape (>= favors landscape)', () => {
    // 1° × 1° at equator: cos(0) = 1, so lngSpan == latSpan → >=
    const bbox: [[number, number], [number, number]] = [[0, -0.5], [1, 0.5]]
    expect(detectOrientation(bbox).width).toBe(LANDSCAPE_W)
  })

  it('square track at 60° latitude → portrait (Mercator compresses lng)', () => {
    // 1° × 1° at lat 60: cos(60°) = 0.5, so lngSpan = 0.5 < latSpan = 1
    const bbox: [[number, number], [number, number]] = [[14, 59.5], [15, 60.5]]
    expect(detectOrientation(bbox).width).toBe(PORTRAIT_W)
  })

  it('wide track at high latitude can still be landscape', () => {
    // 6° lng × 1° lat at lat 50: cos(50°) ≈ 0.643, lngSpan ≈ 3.86 > 1
    const bbox: [[number, number], [number, number]] = [[14, 49.5], [20, 50.5]]
    expect(detectOrientation(bbox).width).toBe(LANDSCAPE_W)
  })

  it('Czech Republic typical track (lat ~49.5°)', () => {
    // Narrow rally track: ~0.05° lng × 0.15° lat
    // cos(49.5°) ≈ 0.649, lngSpan ≈ 0.032 < 0.15
    const bbox: [[number, number], [number, number]] = [[16.6, 49.1], [16.65, 49.25]]
    expect(detectOrientation(bbox).width).toBe(PORTRAIT_W)
  })

  it('degenerate single-point bbox → landscape (0 >= 0)', () => {
    const bbox: [[number, number], [number, number]] = [[15, 50], [15, 50]]
    expect(detectOrientation(bbox).width).toBe(LANDSCAPE_W)
  })
})

// ---------------------------------------------------------------------------
// withTimeout
// ---------------------------------------------------------------------------
describe('withTimeout', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('resolves when inner promise resolves before timeout', async () => {
    const result = await withTimeout(Promise.resolve(42), 1000, 'timeout')
    expect(result).toBe(42)
  })

  it('rejects with original error when inner promise rejects before timeout', async () => {
    const err = new Error('inner failure')
    await expect(withTimeout(Promise.reject(err), 1000, 'timeout')).rejects.toThrow('inner failure')
  })

  it('rejects with timeout message when inner promise does not settle', async () => {
    vi.useFakeTimers()
    const never = new Promise<void>(() => {})
    const p = withTimeout(never, 5000, 'Map timed out')
    vi.advanceTimersByTime(5000)
    await expect(p).rejects.toThrow('Map timed out')
  })

  it('inner resolve after timeout is harmless (no double settle)', async () => {
    vi.useFakeTimers()
    let resolve!: (v: string) => void
    const inner = new Promise<string>(r => { resolve = r })
    const p = withTimeout(inner, 100, 'timeout')
    vi.advanceTimersByTime(100)
    await expect(p).rejects.toThrow('timeout')
    // Late resolve — should not throw or cause issues
    resolve('late')
  })
})

// ---------------------------------------------------------------------------
// resolveLabelCollisions — pill packing for the printed A4.
// The print projects raw coordinates with no marker fan, so photos taken at the
// same turning point land on one pixel; without this their names would render
// as an unreadable pile (client feedback 2026-07-23).
// ---------------------------------------------------------------------------
describe('resolveLabelCollisions', () => {
  const box = (x: number, y: number, w = 100, h = 40): PrintLabelBox => ({ x, y, w, h })

  it('leaves well-separated pills exactly where they were', () => {
    expect(resolveLabelCollisions([box(0, 100), box(0, 500), box(0, 900)]))
      .toEqual([100, 500, 900])
  })

  it('pushes an exactly co-located pill below the first', () => {
    // Same point: second drops one pill height + gap (40 + 4).
    expect(resolveLabelCollisions([box(0, 100), box(0, 100)], 4)).toEqual([100, 144])
  })

  it('stacks a whole cluster without any pair overlapping', () => {
    const ys = resolveLabelCollisions(Array.from({ length: 5 }, () => box(0, 200)), 4)
    expect(ys).toEqual([200, 244, 288, 332, 376])
    // Pairwise check rather than trusting the literal above.
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(40)
  })

  it('does not move pills that merely share a row but not a column', () => {
    // Far apart horizontally — no overlap, so no nudge.
    expect(resolveLabelCollisions([box(0, 100), box(500, 100)])).toEqual([100, 100])
  })

  it('nudges on partial overlap, not just exact coincidence', () => {
    // 50px apart with 100px-wide pills → they overlap horizontally, and share y.
    expect(resolveLabelCollisions([box(0, 100), box(50, 110)], 4)).toEqual([100, 154])
  })

  it('preserves input order and keeps earlier markers in their natural spot', () => {
    // Stability matters: two prints of the same map must lay out identically.
    const boxes = [box(0, 300), box(0, 300), box(0, 300)]
    expect(resolveLabelCollisions(boxes)[0]).toBe(300)
    expect(resolveLabelCollisions(boxes)).toEqual(resolveLabelCollisions(boxes))
  })

  it('only ever moves pills down, never up or sideways', () => {
    const ys = resolveLabelCollisions([box(0, 100), box(0, 100), box(0, 100)])
    for (const y of ys) expect(y).toBeGreaterThanOrEqual(100)
  })

  it('terminates on a large degenerate cluster (every pill on one pixel)', () => {
    const ys = resolveLabelCollisions(Array.from({ length: 60 }, () => box(0, 0)))
    expect(ys).toHaveLength(60)
    expect(new Set(ys).size).toBe(60) // all distinct — nothing left stacked
  })

  it('handles an empty list', () => {
    expect(resolveLabelCollisions([])).toEqual([])
  })
})

describe('resolveLabelCollisions — page bound', () => {
  const box = (x: number, y: number, w = 100, h = 46): PrintLabelBox => ({ x, y, w, h })

  it('never pushes a pill past the bottom of the page', () => {
    // PR #113 review F2: the southernmost turning point projects to y ~2380 on
    // a 2480px A4, and each nudge is ~50px. Four photos of that one point would
    // walk the 3rd and 4th clean off the sheet — losing exactly the names this
    // packer exists to preserve. Overlapping at the edge is the lesser evil.
    const ys = resolveLabelCollisions(Array.from({ length: 5 }, () => box(0, 2380)), 4, 2480)
    for (const y of ys) {
      expect(y + 23, `pill centre ${y} spills past the page`).toBeLessThanOrEqual(2480)
    }
  })

  it('still stacks normally when there is room below', () => {
    // The bound must not disturb the common case.
    expect(resolveLabelCollisions([box(0, 100), box(0, 100)], 4, 2480)).toEqual([100, 150])
  })

  it('defaults to unbounded so existing callers are unaffected', () => {
    expect(resolveLabelCollisions([box(0, 100), box(0, 100)], 4)).toEqual([100, 150])
  })
})

// ---------------------------------------------------------------------------
// 2026-12-29: Chromium resets a graphics process that takes too long, which an A4
// can on a slow computer. No call failed, and an empty sheet was saved as a print.
// ---------------------------------------------------------------------------
describe('captureMapForPrint when the graphics card gives up', () => {
  afterEach(() => { vi.restoreAllMocks(); failure.insteadOf = '' })

  /** Print an empty map; `whileEncoding` happens before the PNG is ready. */
  const print = (whileEncoding: () => void) => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ drawImage: () => {}, strokeText: () => {}, fillText: () => {} } as unknown as RenderingContext)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => {
      whileEncoding()
      done(new Blob(['png']))
    })
    return captureMapForPrint({ bbox: [[14, 50], [15, 51]], style: 'x', attribution: '', overlays: [], markers: [] })
  }

  it('reports it instead of handing over an empty sheet', async () => {
    await expect(print(() => mapEvents.get('webglcontextlost')?.())).rejects.toThrow(PrintContextLostError)
  })

  // 2026-12-29: asked only after the PNG was made, so a loss while the map was still
  // loading ended after 15 s with the raw English "Map style load timed out".
  it.each(['load', 'idle'])("reports it at once when it happens before '%s'", async (event) => {
    failure.insteadOf = event
    const started = Date.now()
    await expect(print(() => {})).rejects.toThrow(PrintContextLostError)
    expect(Date.now() - started).toBeLessThan(5_000)
  })

  it('returns the picture otherwise', async () => {
    expect((await print(() => {})).blob.size).toBe(3)
  })
})

// Regression, 2027-01-02: photos far off a map sheet had their names printed in a row at its frame.
describe('isOnPage', () => {
  const page = { area: { x: 59, y: 59, width: 3390, height: 2362 } }
  it('keeps what lies on the map of the page, its edge included', () => {
    expect(isOnPage(page)({ x: 59, y: 59 })).toBe(true)
    expect(isOnPage(page)({ x: 1700, y: 1200 })).toBe(true)
    expect(isOnPage(page)({ x: 3449, y: 2421 })).toBe(true)
  })
  it('leaves out what lies beside it, in the white border too', () => {
    expect(isOnPage(page)({ x: 58, y: 1200 })).toBe(false)
    expect(isOnPage(page)({ x: 9000, y: 1200 })).toBe(false)
    expect(isOnPage(page)({ x: 1700, y: -4000 })).toBe(false)
    expect(isOnPage(page)({ x: 1700, y: 2422 })).toBe(false)
  })
  it('keeps everything when the course is fitted into the paper, which holds it all', () => {
    expect(isOnPage(undefined)({ x: -50, y: 99999 })).toBe(true)
  })
})
