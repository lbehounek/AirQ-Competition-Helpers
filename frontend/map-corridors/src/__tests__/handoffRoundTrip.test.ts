// Cross-app handoff integration test: mapPicksWriter against an in-memory
// storage, end to end and without React. The editor's reader has its own tests
// (photo-helper/src/__tests__/useMapPicksSync.test.ts); importing it here would
// pull a cross-package dependency into this app's vitest run.
//
// The way back (photo-helper-picks.json) no longer exists: the map owns the
// letters. That an old file cannot change them is tested on the whole App in
// appPhotoLabels.test.tsx.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { StorageInterface, DirectoryHandle } from '@airq/shared-storage'
import {
  buildMapPicks,
  buildLabelsOutsidePicks,
  flushPendingMapPicks,
  scheduleWriteMapPicks,
  _resetMapPicksWriterForTests,
} from '../handoff/mapPicksWriter'
import type { PhotoMarker } from '@airq/shared-route-core'

// In-memory storage. Files are addressed by `${dir.path}::${name}`. Good
// enough for round-trip checks and lightly mirrors the OPFS/Electron
// layout. We only implement the methods the handoff code calls; throw
// loudly for anything else so a future caller addition is caught.
function makeStorage(): StorageInterface & { _files: Map<string, unknown>; _crash: boolean } {
  const files = new Map<string, unknown>()
  let crash = false
  const notImpl = (name: string) => () => { throw new Error(`fakeStorage: ${name} not implemented`) }
  const api = {
    _files: files,
    get _crash() { return crash },
    set _crash(v: boolean) { crash = v },
    async writeJSON(dir: DirectoryHandle, name: string, data: unknown) {
      if (crash) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
      files.set(`${dir.path}::${name}`, data)
    },
    async readJSON<T>(dir: DirectoryHandle, name: string): Promise<T | null> {
      const got = files.get(`${dir.path}::${name}`)
      return (got as T | undefined) ?? null
    },
    init: notImpl('init') as never,
    ensureSessionDirs: notImpl('ensureSessionDirs') as never,
    savePhotoFile: notImpl('savePhotoFile') as never,
    getPhotoBlob: notImpl('getPhotoBlob') as never,
    deletePhotoFile: notImpl('deletePhotoFile') as never,
    savePhotoThumb: notImpl('savePhotoThumb') as never,
    getPhotoThumb: notImpl('getPhotoThumb') as never,
    deletePhotoThumb: notImpl('deletePhotoThumb') as never,
    clearDirectory: notImpl('clearDirectory') as never,
    deleteSessionDir: notImpl('deleteSessionDir') as never,
    getDirectoryHandle: notImpl('getDirectoryHandle') as never,
    isAvailable: notImpl('isAvailable') as never,
    getStorageEstimate: notImpl('getStorageEstimate') as never,
    listDirectory: notImpl('listDirectory') as never,
  }
  return api as unknown as StorageInterface & { _files: Map<string, unknown>; _crash: boolean }
}

const compDir: DirectoryHandle = { path: '/competitions/comp-1' }

function pm(over: Partial<PhotoMarker>): PhotoMarker {
  return { id: over.id ?? 'pm-x', lng: 14, lat: 50, name: 'photo.jpg', ...over } as PhotoMarker
}

beforeEach(() => {
  vi.useFakeTimers()
  _resetMapPicksWriterForTests()
})

afterEach(() => {
  vi.useRealTimers()
  _resetMapPicksWriterForTests()
})

describe('cross-app round-trip — map writes, editor reads', () => {
  it('map writes a pick → editor side can read it from map-picks.json', async () => {
    const storage = makeStorage()
    const markers: PhotoMarker[] = [
      pm({ id: 'pm-1', photoId: 'pm-1', flag: 'pick-track', capturedAt: { lng: 14, lat: 50 } }),
    ]
    scheduleWriteMapPicks(storage, compDir, buildMapPicks(markers))
    await flushPendingMapPicks()
    const file = storage._files.get('/competitions/comp-1::map-picks.json') as { picks: Array<{ photoId: string; flag: string }> }
    expect(file).toBeTruthy()
    expect(file.picks).toHaveLength(1)
    // The pick category rides through the handoff as-is (track vs turning).
    expect(file.picks[0]).toMatchObject({ photoId: 'pm-1', flag: 'pick-track' })
  })

  it('UX-02 2026-12-29: tells the editor the letters of photos that are no longer picks', async () => {
    const storage = makeStorage()
    const markers: PhotoMarker[] = [
      pm({ id: 'pm-1', photoId: 'pm-1', flag: 'pick-track', label: 'A' }),
      pm({ id: 'pm-2', photoId: 'pm-2', label: 'B' }),
      // Rejected before the rule: the stored letter is not held any more.
      pm({ id: 'pm-3', photoId: 'pm-3', flag: 'reject', label: 'C' }),
      pm({ id: 'pm-4', photoId: 'pm-4' }),
      // Markers without a photo: only the letter goes over, there is nothing else.
      pm({ id: 'kml', label: 'E' }),
      pm({ id: 'click' }),
    ]
    scheduleWriteMapPicks(storage, compDir, buildMapPicks(markers), buildLabelsOutsidePicks(markers))
    await flushPendingMapPicks()
    expect(storage._files.get('/competitions/comp-1::map-picks.json')).toMatchObject({
      picks: [{ photoId: 'pm-1', label: 'A' }],
      otherLabels: { 'pm-2': 'B' },
      // 2026-12-29: missing here, the editor printed E on another photo.
      markerLabels: ['E'],
    })
  })
})

describe('cross-app round-trip — failure modes (silent in pre-fix code)', () => {
  it('flushPendingMapPicks REJECTS on quota error (was: silently resolved → caller navigated to stale file)', async () => {
    const storage = makeStorage()
    storage._crash = true
    scheduleWriteMapPicks(storage, compDir, [
      { photoId: 'pm-1', filename: 'a.jpg', flag: 'pick' },
    ])
    await expect(flushPendingMapPicks()).rejects.toMatchObject({ name: 'QuotaExceededError' })
    // …and the file genuinely never landed.
    expect(storage._files.has('/competitions/comp-1::map-picks.json')).toBe(false)
  })

  it('competition switch: picks for competition A do not leak into competition B map-picks file', async () => {
    const storage = makeStorage()
    const compDirB: DirectoryHandle = { path: '/competitions/comp-2' }
    scheduleWriteMapPicks(storage, compDir, [
      { photoId: 'pm-A', filename: 'a.jpg', flag: 'pick' },
    ])
    scheduleWriteMapPicks(storage, compDirB, [
      { photoId: 'pm-B', filename: 'b.jpg', flag: 'reject' },
    ])
    await vi.advanceTimersByTimeAsync(500)
    const a = storage._files.get('/competitions/comp-1::map-picks.json') as { picks: Array<{ photoId: string }> }
    const b = storage._files.get('/competitions/comp-2::map-picks.json') as { picks: Array<{ photoId: string }> }
    expect(a.picks[0].photoId).toBe('pm-A')
    expect(b.picks[0].photoId).toBe('pm-B')
  })
})
