// The App-level half of the curved-leg fix (LMC-N01, 2026-12-29). The matcher and
// the split only know the arc when App hands them the course; without that every
// unit test still passes. Renders App with RF_RED and one photo on the arc after
// CP 13, and checks the printed distance and both ways the picks are written.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, cleanup, waitFor } from '@testing-library/react'
import type { MapPicksFile } from '@airq/shared-handoff'
import type { CorridorsSession } from '../hooks/useCorridorSessionOPFS'
import { calculateDistance } from '../corridors/segments'
import { _resetMapPicksWriterForTests } from '../handoff/mapPicksWriter'
import { fixture, loadCourse } from './helpers/courseMatcher'

const rec = vi.hoisted(() => ({ map: [] as Record<string, unknown>[], panel: [] as Record<string, unknown>[] }))
vi.mock('../map/MapProviderView', () => ({
  MapProviderView: (p: Record<string, unknown>) => { rec.map.push(p); return null },
}))
vi.mock('../components/PhotoListPanel', () => ({
  PhotoListPanel: (p: Record<string, unknown>) => { rec.panel.push(p); return null },
}))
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

const state = vi.hoisted(() => ({ session: null as unknown }))
const sessionApi = vi.hoisted(() => ({
  backendAvailable: true,
  storage: { writeJSON: vi.fn(async () => {}), readJSON: vi.fn(async () => null) },
  photosDir: { path: '/photos' },
  competitionDir: { path: '/competition' },
  getLiveSession: () => state.session,
  setMapStyleId: vi.fn(),
  setSetBreakWaypointName: vi.fn(),
  setMarkers: vi.fn(),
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
  closeIfDeleted: vi.fn(async () => {}),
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
  useCorridorSessionOPFS: () => ({ ...sessionApi, session: state.session }),
}))

import App from '../App'

const course = loadCourse(fixture('RF_RED.kml'))
const cp13 = course.waypoints.find(w => w.name === 'CP 13')!
/** A vertex of the arc about 1.2 km after CP 13, where no corridor is. */
const onArc = cp13.trackToNext!.find(c => calculateDistance(cp13.coord, c) > 1200)!

/** Sets of the picks in the last map-picks.json that was written. */
const lastWrittenSets = () => {
  const [, , file] = sessionApi.storage.writeJSON.mock.lastCall as unknown as [unknown, string, MapPicksFile]
  return file.picks.map(p => p.set)
}

describe('App on a course with a curved leg', () => {
  beforeEach(() => {
    rec.map.length = 0
    rec.panel.length = 0
    _resetMapPicksWriterForTests()
    // "Send to the editor" exists only for an open competition, and leaves the page.
    window.history.replaceState({}, '', '/?competitionId=c1')
    ;(window as unknown as { electronAPI?: unknown }).electronAPI = { navigateToApp: vi.fn() }
    state.session = {
      id: 's', version: 1, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets',
      discipline: 'rally', use1NmAfterSp: false, setBreakWaypointName: 'CP 13',
      ...course.route,
      markers: [{ id: 'pm-1', photoId: 'pm-1', name: 'DSC_1.jpg', flag: 'pick-track', lng: onArc[0], lat: onArc[1] }],
      groundMarkers: [], noGpsPhotos: [], noGpsTrayOpen: false,
    } as unknown as CorridorsSession
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    window.history.replaceState({}, '', '/')
    delete (window as unknown as { electronAPI?: unknown }).electronAPI
  })

  it('measures the photo from CP 13, in a straight line', () => {
    render(<App />)
    const distances = rec.map.at(-1)!.markerDistanceNmById as Record<string, number | null>
    expect(distances['pm-1']).toBeCloseTo(calculateDistance(cp13.coord, onArc) / 1852, 2)
  })

  it('writes it into the set that starts at CP 13, by itself and when sending to the editor', async () => {
    render(<App />)
    await waitFor(() => expect(sessionApi.storage.writeJSON).toHaveBeenCalled())
    expect(lastWrittenSets()).toEqual(['set2'])

    sessionApi.storage.writeJSON.mockClear()
    await act(async () => { (rec.panel.at(-1)!.onSendToEditor as () => void)() })
    await waitFor(() => expect(sessionApi.storage.writeJSON).toHaveBeenCalled())
    expect(lastWrittenSets()).toEqual(['set2'])
  })
})
