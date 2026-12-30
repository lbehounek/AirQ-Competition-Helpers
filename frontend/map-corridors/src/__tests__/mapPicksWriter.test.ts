import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Mock } from 'vitest'
import type { StorageInterface, DirectoryHandle } from '@airq/shared-storage'
import {
  buildMapPickEntry,
  buildMapPicks,
  scheduleWriteMapPicks,
  flushPendingMapPicks,
  getMapPicksSaveState,
  subscribeMapPicksSaveState,
  _resetMapPicksWriterForTests,
  type MapPicksFile,
} from '../handoff/mapPicksWriter'
import type { PhotoMarker } from '../types/markers'
import { matchPointsToCorridors } from '../corridors/matchPoints'

function pm(over: Partial<PhotoMarker>): PhotoMarker {
  return { id: 'pm', lng: 14, lat: 50, name: 'x.jpg', ...over } as PhotoMarker
}

describe('buildMapPickEntry', () => {
  it('returns null for KML markers (no photoId)', () => {
    expect(buildMapPickEntry(pm({}))).toBeNull()
  })

  it('defaults absent flag to "neutral"', () => {
    const e = buildMapPickEntry(pm({ photoId: 'pid' }))!
    expect(e.flag).toBe('neutral')
  })

  it('preserves explicit pick categories + reject (category rides the wire)', () => {
    expect(buildMapPickEntry(pm({ photoId: 'pid', flag: 'pick-track' }))!.flag).toBe('pick-track')
    expect(buildMapPickEntry(pm({ photoId: 'pid', flag: 'pick-turning' }))!.flag).toBe('pick-turning')
    expect(buildMapPickEntry(pm({ photoId: 'pid', flag: 'reject' }))!.flag).toBe('reject')
  })

  it('forwards label when present', () => {
    expect(buildMapPickEntry(pm({ photoId: 'pid', label: 'A' }))!.label).toBe('A')
  })

  it('omits the letter a rejected photo of an old session still stores (UX-N03, 2026-12-29)', () => {
    expect(buildMapPickEntry(pm({ photoId: 'pid', flag: 'reject', label: 'A' }))!.label).toBeUndefined()
  })

  it('omits label when absent (cleaner downstream diff)', () => {
    expect(buildMapPickEntry(pm({ photoId: 'pid' }))!.label).toBeUndefined()
  })

  it('projects the custom displayName into entry.filename (Photo Helper tile shows TP1)', () => {
    const e = buildMapPickEntry(pm({ photoId: 'pid', name: 'DSC_0001.JPG', displayName: 'TP1' }))!
    expect(e.filename).toBe('TP1')
  })

  it('falls back to the original filename when no custom name is set', () => {
    const e = buildMapPickEntry(pm({ photoId: 'pid', name: 'DSC_0001.JPG' }))!
    expect(e.filename).toBe('DSC_0001.JPG')
  })

  it('writes capturedAt to gps when EXIF GPS was present at import', () => {
    const e = buildMapPickEntry(pm({
      photoId: 'pid',
      lng: 14, lat: 50,
      capturedAt: { lng: 14, lat: 50, altitude: 350, timestamp: '2024-01-01T00:00:00Z' },
    }))!
    expect(e.gps?.capturedAt).toEqual({
      lng: 14, lat: 50, altitude: 350, timestamp: '2024-01-01T00:00:00Z',
    })
  })

  it('omits subjectAt when subject equals capture (no drag yet)', () => {
    const e = buildMapPickEntry(pm({
      photoId: 'pid',
      lng: 14, lat: 50,
      capturedAt: { lng: 14, lat: 50 },
    }))!
    expect(e.gps?.subjectAt).toBeUndefined()
  })

  it('writes subjectAt when subject moved away from capture (user dragged pin)', () => {
    const e = buildMapPickEntry(pm({
      photoId: 'pid',
      lng: 14.5, lat: 50.5,
      capturedAt: { lng: 14, lat: 50 },
    }))!
    expect(e.gps?.subjectAt).toEqual({ lng: 14.5, lat: 50.5 })
  })

  it('writes subjectAt for no-GPS picks (no capturedAt at all)', () => {
    // Phase 6 places no-GPS photos at the drop coord. They have no
    // capturedAt; subjectAt is the only coordinate the reader gets.
    const e = buildMapPickEntry(pm({
      photoId: 'pid',
      lng: 14, lat: 50,
      flag: 'pick-track',
      // no capturedAt
    }))!
    expect(e.gps?.subjectAt).toEqual({ lng: 14, lat: 50 })
    expect(e.gps?.capturedAt).toBeUndefined()
  })

  it('omits gps entirely when there is nothing to record (KML-style placement of a photo)', () => {
    // Theoretical edge — photo marker without capturedAt and lng/lat
    // matching capturedAt (which doesn't exist). subjectMoved=true via
    // the !capturedAt branch — so this actually emits subjectAt. Test
    // documents that subjectAt is always emitted for no-capture photos.
    const e = buildMapPickEntry(pm({ photoId: 'pid', lng: 14, lat: 50 }))!
    expect(e.gps).toEqual({ subjectAt: { lng: 14, lat: 50 } })
  })
})

describe('buildMapPicks', () => {
  it('skips KML markers and projects ONLY photo markers flagged as pick', () => {
    // User feedback 2026-05-17: "Poslat do editoru (N)" must match the
    // number of photos that actually transfer. The button counts picks,
    // so the writer emits picks only — non-pick (neutral / reject /
    // un-flagged) markers stay on the corridor side, where their flag
    // is still tracked on PhotoMarker.flag.
    const result = buildMapPicks([
      pm({ id: 'kml', photoId: undefined }),
      pm({ id: 'p1', photoId: 'pid-1', flag: 'pick-track' }),
      pm({ id: 'p2', photoId: 'pid-2' }), // no flag → neutral → excluded
      pm({ id: 'p3', photoId: 'pid-3', flag: 'reject' }), // excluded
      pm({ id: 'p4', photoId: 'pid-4', flag: 'pick-turning' }), // turning still crosses
    ])
    expect(result.map(e => e.photoId)).toEqual(['pid-1', 'pid-4'])
  })

  it('excludes a marker whose flag is explicitly absent (neutral default)', () => {
    expect(buildMapPicks([pm({ id: 'p1', photoId: 'pid-1' })])).toEqual([])
  })

  it('excludes reject-flagged markers (reject state lives only in corridor session)', () => {
    expect(buildMapPicks([pm({ id: 'p1', photoId: 'pid-1', flag: 'reject' })])).toEqual([])
  })

  it('returns [] for empty input', () => {
    expect(buildMapPicks([])).toEqual([])
  })

  it('emits picks in ROUTE order (filename) regardless of input order', () => {
    const result = buildMapPicks([
      pm({ id: 'c', photoId: 'pid-c', name: 'c.jpg', flag: 'pick-track' }),
      pm({ id: 'a', photoId: 'pid-a', name: 'a.jpg', flag: 'pick-track' }),
      pm({ id: 'b', photoId: 'pid-b', name: 'b.jpg', flag: 'pick-turning' }),
    ])
    expect(result.map(e => e.photoId)).toEqual(['pid-a', 'pid-b', 'pid-c'])
  })
})

describe('buildMapPicks — set-break assignment (route TP)', () => {
  // Straight west→east route; a photo's longitude is its distance along it.
  const route = () => [
    { name: 'SP', coord: [0, 0] as [number, number] },
    { name: 'TP1', coord: [1, 0] as [number, number] },
    { name: 'TP2', coord: [2, 0] as [number, number] },
    { name: 'FP', coord: [3, 0] as [number, number] },
  ]
  // Picks spread along the route; emission order is still by filename.
  const markers = () => [
    pm({ id: 'a', photoId: 'pid-a', name: 'a.jpg', flag: 'pick-track', lng: 0.5, lat: 0 }),
    pm({ id: 'b', photoId: 'pid-b', name: 'tp1.jpg', flag: 'pick-turning', lng: 1.5, lat: 0 }),
    pm({ id: 'c', photoId: 'pid-c', name: 'c.jpg', flag: 'pick-track', lng: 2.5, lat: 0 }),
  ]

  /** The split as App passes it, with the matches of the answer sheet. */
  const split = (photos: PhotoMarker[], breakWaypointName: string | null) =>
    ({ waypoints: route(), breakWaypointName, trackMatchById: matchPointsToCorridors(photos, [], route()) })

  it('adds NO set field when no break is designated (default fill)', () => {
    expect(buildMapPicks(markers(), split(markers(), null)).every(e => e.set === undefined)).toBe(true)
  })

  it('adds NO set field when there is no route (split omitted)', () => {
    expect(buildMapPicks(markers()).every(e => e.set === undefined)).toBe(true)
  })

  it('splits by route position — picks at/after the break TP → set2, before → set1', () => {
    const byId = Object.fromEntries(buildMapPicks(markers(), split(markers(), 'TP2')).map(e => [e.photoId, e.set]))
    expect(byId).toEqual({
      'pid-a': 'set1', // lng 0.5 — before TP2
      'pid-b': 'set1', // filed under TP1 — before TP2
      'pid-c': 'set2', // lng 2.5 — at/after TP2
    })
  })

  it('moves both kinds of photos when the break moves', () => {
    const result = buildMapPicks(markers(), split(markers(), 'TP1'))
    const byId = Object.fromEntries(result.map(e => [e.photoId, e.set]))
    expect(byId).toEqual({
      'pid-a': 'set1', // before TP1
      'pid-b': 'set2', // turning pick filed under TP1
      'pid-c': 'set2', // track pick, after TP1
    })
  })

  // LMC-N02, 2026-12-29.
  it('sends a turning-point photo by its name, and without a set when the name says nothing', () => {
    const photos = [
      pm({ id: 'f', photoId: 'pid-f', name: 'tp1.JPG', flag: 'pick-turning', lng: 2.9, lat: 0 }),
      pm({ id: 'u', photoId: 'pid-u', name: 'DSC_0123.JPG', flag: 'pick-turning', lng: 2.9, lat: 0 }),
    ]
    const byId = Object.fromEntries(buildMapPicks(photos, split(photos, 'TP2')).map(e => [e.photoId, e]))
    expect(byId['pid-f'].set).toBe('set1') // taken near FP, filed under TP1
    expect(byId['pid-u']).not.toHaveProperty('set')
  })

  // 2026-12-30: `fp` comes before `sp` in the alphabet, and the editor took that for the route.
  it('sends turning points in the order of the route with their point, with or without a split', () => {
    const photos = ['fp', 'IMG_7', 'sp', 'tp2 (2)', 'tp2', 'tp1'].map(name =>
      pm({ id: name, photoId: `pid-${name}`, name: `${name}.JPG`, flag: 'pick-turning' }))
    const expected = [['pid-sp', 0], ['pid-tp1', 1], ['pid-tp2 (2)', 2], ['pid-tp2', 2], ['pid-fp', 3], ['pid-IMG_7', undefined]]
    for (const breakName of [null, 'TP2']) {
      const picks = buildMapPicks(photos, split(photos, breakName))
      expect(picks.map(e => [e.photoId, e.point])).toEqual(expected)
    }
  })

  it('goes by the name given on the map, and never sends a point for a track photo', () => {
    const photos = [
      pm({ id: 'r', photoId: 'pid-r', name: 'IMG_1.JPG', displayName: 'TP2', flag: 'pick-turning' }),
      pm({ id: 't', photoId: 'pid-t', name: 'tp1.JPG', flag: 'pick-track' }),
    ]
    expect(buildMapPicks(photos, split(photos, null)).map(e => [e.photoId, e.point])).toEqual([['pid-r', 2], ['pid-t', undefined]])
  })

  it('emits no set when the break name is not a current waypoint (stale break)', () => {
    expect(buildMapPicks(markers(), split(markers(), 'TP9')).every(e => e.set === undefined)).toBe(true)
  })
})

describe('scheduleWriteMapPicks — debounce + serialization', () => {
  let storage: { writeJSON: Mock }
  let dir: DirectoryHandle

  beforeEach(() => {
    vi.useFakeTimers()
    storage = { writeJSON: vi.fn().mockResolvedValue(undefined) }
    dir = { path: '/competitions/comp-1' }
    _resetMapPicksWriterForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    _resetMapPicksWriterForTests()
  })

  it('does not write before the 300ms debounce', async () => {
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'pick' },
    ])
    expect(storage.writeJSON).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(299)
    expect(storage.writeJSON).not.toHaveBeenCalled()
  })

  it('writes exactly once after the debounce settles', async () => {
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'pick' },
    ])
    await vi.advanceTimersByTimeAsync(300)
    expect(storage.writeJSON).toHaveBeenCalledTimes(1)
  })

  it('coalesces rapid scheduling — only the LATEST data is written', async () => {
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'neutral' },
    ])
    await vi.advanceTimersByTimeAsync(100)
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'pick' },
    ])
    await vi.advanceTimersByTimeAsync(100)
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'reject' },
    ])
    await vi.advanceTimersByTimeAsync(300)
    expect(storage.writeJSON).toHaveBeenCalledTimes(1)
    const written = storage.writeJSON.mock.calls[0][2] as MapPicksFile
    expect(written.picks[0].flag).toBe('reject')
  })

  it('writes to the {photosDir.path}/map-picks.json filename', async () => {
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [])
    await vi.advanceTimersByTimeAsync(300)
    const [actualDir, actualName] = storage.writeJSON.mock.calls[0]
    expect(actualDir).toBe(dir)
    expect(actualName).toBe('map-picks.json')
  })

  it('emits MapPicksFile shape: version=1, ISO updatedAt, picks array', async () => {
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'pick' },
    ])
    await vi.advanceTimersByTimeAsync(300)
    const file = storage.writeJSON.mock.calls[0][2] as MapPicksFile
    expect(file.version).toBe(1)
    expect(typeof file.updatedAt).toBe('string')
    expect(() => new Date(file.updatedAt).toISOString()).not.toThrow()
    expect(Array.isArray(file.picks)).toBe(true)
  })
})

describe('scheduleWriteMapPicks — competition switch (two-dir flush)', () => {
  let storage: { writeJSON: Mock }

  beforeEach(() => {
    vi.useFakeTimers()
    storage = { writeJSON: vi.fn().mockResolvedValue(undefined) }
    _resetMapPicksWriterForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    _resetMapPicksWriterForTests()
  })

  it('flushes pending picks to the OLD dir before scheduling against a NEW dir (no payload swap)', async () => {
    const dirA: DirectoryHandle = { path: '/competitions/A' }
    const dirB: DirectoryHandle = { path: '/competitions/B' }
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dirA, [
      { photoId: 'pid-A', filename: 'a.jpg', flag: 'pick' },
    ])
    // Switch competition before the debounce fires:
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dirB, [
      { photoId: 'pid-B', filename: 'b.jpg', flag: 'reject' },
    ])
    // Allow the immediately-scheduled flush + the debounced new write.
    await vi.advanceTimersByTimeAsync(500)
    expect(storage.writeJSON).toHaveBeenCalledTimes(2)
    const [firstCall, secondCall] = storage.writeJSON.mock.calls
    // First call MUST be the OLD dir with OLD picks — the bug was that
    // the old picks landed in the new dir (or were silently dropped).
    expect(firstCall[0]).toBe(dirA)
    expect((firstCall[2] as MapPicksFile).picks[0].photoId).toBe('pid-A')
    expect(secondCall[0]).toBe(dirB)
    expect((secondCall[2] as MapPicksFile).picks[0].photoId).toBe('pid-B')
  })

  it('does NOT flush when only the picks payload changes (same dir, same storage)', async () => {
    const dir: DirectoryHandle = { path: '/competitions/A' }
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'pick' },
    ])
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'reject' },
    ])
    await vi.advanceTimersByTimeAsync(50)
    // Still nothing written yet (debounce coalesces; no flush triggered).
    expect(storage.writeJSON).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(300)
    expect(storage.writeJSON).toHaveBeenCalledTimes(1)
    expect((storage.writeJSON.mock.calls[0][2] as MapPicksFile).picks[0].flag).toBe('reject')
  })
})

describe('flushPendingMapPicks — error propagation (was silently swallowed)', () => {
  let storage: { writeJSON: Mock }
  let dir: DirectoryHandle

  beforeEach(() => {
    vi.useFakeTimers()
    storage = { writeJSON: vi.fn() }
    dir = { path: '/competitions/comp-1' }
    _resetMapPicksWriterForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    _resetMapPicksWriterForTests()
  })

  it('REJECTS when the underlying writeJSON rejects (was: silently resolved)', async () => {
    const quotaErr = Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
    storage.writeJSON.mockRejectedValue(quotaErr)
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'pick' },
    ])
    await expect(flushPendingMapPicks()).rejects.toBe(quotaErr)
  })

  it("RESOLVES when there's nothing pending (no caller can be misled by a prior failure)", async () => {
    storage.writeJSON.mockRejectedValue(new Error('boom'))
    // No schedule → nothing pending → flush is a no-op even if a prior
    // hypothetical write had failed. Callers asking "did MY flush land?"
    // get a true answer: there was nothing of mine to land.
    await expect(flushPendingMapPicks()).resolves.toBeUndefined()
  })

  it('does not break the queue: a failed write does not poison the next scheduled write', async () => {
    storage.writeJSON
      .mockRejectedValueOnce(new Error('first'))
      .mockResolvedValueOnce(undefined)
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'pick' },
    ])
    // Catch the rejection so vitest doesn't flag it as unhandled.
    await flushPendingMapPicks().catch(() => undefined)
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'reject' },
    ])
    await vi.advanceTimersByTimeAsync(300)
    expect(storage.writeJSON).toHaveBeenCalledTimes(2)
  })
})

describe('flushPendingMapPicks', () => {
  let storage: { writeJSON: Mock }
  let dir: DirectoryHandle

  beforeEach(() => {
    vi.useFakeTimers()
    storage = { writeJSON: vi.fn().mockResolvedValue(undefined) }
    dir = { path: '/competitions/comp-1' }
    _resetMapPicksWriterForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    _resetMapPicksWriterForTests()
  })

  it('executes the pending write immediately (no debounce wait)', async () => {
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'pick' },
    ])
    expect(storage.writeJSON).not.toHaveBeenCalled()
    await flushPendingMapPicks()
    expect(storage.writeJSON).toHaveBeenCalledTimes(1)
  })

  it('is a no-op (and resolves) when nothing is pending', async () => {
    await expect(flushPendingMapPicks()).resolves.toBeUndefined()
    expect(storage.writeJSON).not.toHaveBeenCalled()
  })

  it('cancels the debounce timer — no second write fires later', async () => {
    scheduleWriteMapPicks(storage as unknown as StorageInterface, dir, [
      { photoId: 'pid', filename: 'x.jpg', flag: 'pick' },
    ])
    await flushPendingMapPicks()
    await vi.advanceTimersByTimeAsync(1000)
    expect(storage.writeJSON).toHaveBeenCalledTimes(1)
  })
})

describe('a failed write stays owed (review of the save status, 2026-12-23)', () => {
  const dir: DirectoryHandle = { path: '/competitions/comp-1' }
  const pick = (photoId: string) => [{ photoId, filename: `${photoId}.jpg`, flag: 'pick-track' as const }]
  const writtenIds = (writeJSON: Mock) =>
    writeJSON.mock.calls.map((call) => (call[2] as MapPicksFile).picks.map((p) => p.photoId))
  let writeJSON: Mock
  let storage: StorageInterface

  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    writeJSON = vi.fn().mockResolvedValue(undefined)
    storage = { writeJSON } as unknown as StorageInterface
    _resetMapPicksWriterForTests()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    _resetMapPicksWriterForTests()
  })

  it('is written by the next flush, and reported in the save state until then', async () => {
    const states: string[] = []
    const unsubscribe = subscribeMapPicksSaveState(() => states.push(getMapPicksSaveState()))
    writeJSON.mockRejectedValueOnce(new Error('quota'))
    scheduleWriteMapPicks(storage, dir, pick('a'))
    await vi.advanceTimersByTimeAsync(300)
    expect(getMapPicksSaveState()).toBe('failed')

    await flushPendingMapPicks()
    unsubscribe()
    expect(writtenIds(writeJSON)).toEqual([['a'], ['a']])
    expect(states).toEqual(['pending', 'failed', 'retrying', 'stored'])
    // Stored: nothing is left to write.
    await flushPendingMapPicks()
    expect(writeJSON).toHaveBeenCalledTimes(2)
  })

  it('gives way to newer picks, whose outcome decides', async () => {
    let failFirst: (err: Error) => void = () => {}
    writeJSON.mockImplementationOnce(() => new Promise((_resolve, reject) => { failFirst = reject }))
    scheduleWriteMapPicks(storage, dir, pick('old'))
    await vi.advanceTimersByTimeAsync(300)
    scheduleWriteMapPicks(storage, dir, pick('new'))
    failFirst(new Error('quota'))
    await vi.advanceTimersByTimeAsync(300)
    expect(writtenIds(writeJSON)).toEqual([['old'], ['new']])
    expect(getMapPicksSaveState()).toBe('stored')
  })

  it('a flush joins the write that is already running', async () => {
    let finish = () => {}
    writeJSON.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
    scheduleWriteMapPicks(storage, dir, pick('a'))
    await vi.advanceTimersByTimeAsync(300)
    let flushed = false
    const flush = flushPendingMapPicks().then(() => { flushed = true })
    await vi.advanceTimersByTimeAsync(10)
    expect(flushed, 'the bytes are not down yet').toBe(false)
    finish()
    await flush
    expect(writeJSON).toHaveBeenCalledTimes(1)
  })
})
