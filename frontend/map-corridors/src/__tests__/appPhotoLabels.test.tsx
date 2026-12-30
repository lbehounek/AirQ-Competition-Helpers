// The map owns the answer-sheet letters (2026-12-29). `photoLabels.test.ts` proves
// the rule on plain data; this file proves that App really uses it, on the props
// the map receives and on the updates it stores.
//
// Mock set follows appExcludesTurningPhotos.test.tsx.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, waitFor } from '@testing-library/react'
import type { CorridorsSession } from '../hooks/useCorridorSessionOPFS'
import type { PhotoMarker } from '@airq/shared-route-core'

const rec = vi.hoisted(() => ({ map: [] as Record<string, unknown>[] }))

vi.mock('../map/MapProviderView', () => ({
  MapProviderView: (p: Record<string, unknown>) => { rec.map.push(p); return <div data-testid="map-stub" /> },
}))
vi.mock('../components/PhotoListPanel', () => ({ PhotoListPanel: () => null }))
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null, NO_GPS_PHOTO_DRAG_TYPE: 'x' }))
vi.mock('../components/PhotoCompareModal', () => ({ PhotoCompareModal: () => null }))
vi.mock('../components/PhotoPreviewModal', () => ({ PhotoPreviewModal: () => null }))
const i18n = vi.hoisted(() => ({ t: (k: string) => k, locale: 'en', setLocale: () => {} }))
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => i18n }))
vi.mock('../hooks/useMapStyle', () => ({ useMapStyle: () => ['mapbox-streets', vi.fn(), []] }))
vi.mock('../config/mapProviders', () => ({
  getStyleForId: () => 'mapbox://styles/mapbox/streets-v12',
  setProviderToken: vi.fn(),
  subscribeToProvider: () => () => {},
  getProviderSnapshot: () => 0,
  getMapboxAccessToken: () => '',
}))

let currentSession: unknown = null

const sessionApi = vi.hoisted(() => ({
  backendAvailable: true,
  storage: {
    writeJSON: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
    readJSON: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => null),
  },
  photosDir: { path: '/photos' },
  competitionDir: { path: '/competitions/comp-1' },
  setMapStyleId: vi.fn(),
  setSetBreakWaypointName: vi.fn(),
  setMarkers: vi.fn<(update: (prev: readonly PhotoMarker[]) => readonly PhotoMarker[]) => Promise<boolean>>(async () => true),
  setGroundMarkers: vi.fn(),
  setNoGpsPhotos: vi.fn(),
  setNoGpsTrayOpen: vi.fn(),
  getExistingContentHashes: () => new Set<string>(),
  commitImportedPhotos: vi.fn(),
  placeNoGpsPhoto: vi.fn(),
  removePhoto: vi.fn(),
  renamePhoto: vi.fn(),
  setUse1NmAfterSp: vi.fn(),
  setComputedData: vi.fn(),
  commitRoute: vi.fn(),
  isLoading: false,
  loadError: null,
  saveStatus: 'idle',
  saveFailed: false,
  retryLoad: vi.fn(),
  flushSession: vi.fn(async () => true),
  flushSessionOnUnload: vi.fn(),
  hasUnsavedSession: () => false,
  loadOriginalKmlText: vi.fn(),
}))

vi.mock('../hooks/useCorridorSessionOPFS', () => ({
  useCorridorSessionOPFS: () => ({ ...sessionApi, session: currentSession }),
}))

import App from '../App'

/** A photo marker; `id` doubles as the photo id. */
const photo = (id: string, over: Partial<PhotoMarker>): PhotoMarker =>
  ({ id, photoId: id, lng: 14, lat: 50, name: `${id}.jpg`, ...over })

const session = (markers: PhotoMarker[]) => ({
  id: 's', version: 1, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets',
  discipline: 'rally', use1NmAfterSp: false, geojson: null,
  leftSegments: null, rightSegments: null, gates: null, points: null, exactPoints: null,
  markers, groundMarkers: [], noGpsPhotos: [], noGpsTrayOpen: false,
}) as unknown as CorridorsSession

/** Run the last stored update on the markers of the session. */
const stored = (markers: readonly PhotoMarker[]) => sessionApi.setMarkers.mock.calls.at(-1)![0](markers)

describe('App: letters of photos', () => {
  beforeEach(() => { rec.map.length = 0 })
  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it('UX-N03 2026-12-29: a letter of a rejected photo is offered as free', () => {
    currentSession = session([photo('pm-old', { flag: 'reject', label: 'A' }), photo('pm-b', { label: 'B' })])
    render(<App />)
    expect(rec.map.at(-1)!.usedLabels).toEqual(['B'])
  })

  it('UX-N03 2026-12-29: rejecting a photo on the map releases its letter', () => {
    const markers = [photo('pm-a', { flag: 'pick-track', label: 'A' })]
    currentSession = session(markers)
    render(<App />)
    ;(rec.map.at(-1)!.onPhotoReject as (id: string) => void)('pm-a')
    const [a] = stored(markers)
    expect(a.flag).toBe('reject')
    expect(a.label).toBeUndefined()
    expect(a.labelUpdatedAt).toEqual(expect.any(String))
  })

  it('UX-02 2026-12-29: a leftover photo-helper-picks.json cannot change a letter on the map', async () => {
    // The former way back from the editor. Its rows carried inflated times, so an
    // old letter "won" over the one just set on the map.
    sessionApi.storage.readJSON.mockImplementation(async (...args: unknown[]) => (args[1] === 'photo-helper-picks.json'
      ? { version: 1, updatedAt: 'x', picks: [{ photoId: 'pm-a', label: 'Z', labelUpdatedAt: '2999-01-01T00:00:00Z' }] }
      : null))
    currentSession = session([photo('pm-a', { flag: 'pick-track', label: 'A', labelUpdatedAt: '2026-01-01T00:00:00Z' })])
    render(<App />)
    document.dispatchEvent(new Event('visibilitychange'))
    // The write of map-picks.json is debounced; once it is out, a read of the old
    // file on mount would long have been applied.
    await waitFor(() => expect(sessionApi.storage.writeJSON).toHaveBeenCalled(), { timeout: 3000 })
    expect(sessionApi.setMarkers).not.toHaveBeenCalled()
    expect(sessionApi.storage.writeJSON.mock.calls[0][2]).toMatchObject({
      picks: [{ photoId: 'pm-a', label: 'A' }], otherLabels: {},
    })
  })

  it('letters of plain markers 2026-12-29: the letter of a marker without a photo goes to the editor', async () => {
    const plain: PhotoMarker = { id: 'click-1', lng: 14, lat: 50, name: '', label: 'C' }
    currentSession = session([photo('pm-a', { flag: 'pick-track' }), plain])
    render(<App />)
    await waitFor(() => expect(sessionApi.storage.writeJSON).toHaveBeenCalled(), { timeout: 3000 })
    expect(sessionApi.storage.writeJSON.mock.calls[0][2]).toMatchObject({ markerLabels: ['C'], otherLabels: {} })
  })
})
