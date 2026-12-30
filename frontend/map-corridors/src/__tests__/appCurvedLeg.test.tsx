// The App-level half of the curved-leg fix (LMC-N01, 2026-12-29). The matcher and
// the split only know the arc when App hands them the course; without that every
// unit test still passes. Renders App with RF_RED and one photo on the arc after
// CP 13, and checks the printed distance and both ways the picks are written.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, cleanup, waitFor } from '@testing-library/react'
import type { MapPicksFile } from '@airq/shared-handoff'
import type { CorridorsSession } from '../hooks/useCorridorSessionOPFS'
import { polygon } from '@turf/helpers'
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import { distanceToPolylineM } from '../../../shared-route-core/src/corridors/polylineDistance'
import { calculateDistance } from '@airq/shared-route-core'
import { fixture, loadCourse } from '../../../shared-route-core/__tests__/support/courseMatcher'
import { _resetMapPicksWriterForTests } from '../handoff/mapPicksWriter'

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

/** A place inside the corridor of leg `leg` that is nearer to the track of the next leg. */
function nearNextLegInCorridor(leg: number): { lng: number; lat: number } {
  const [own, next] = [course.waypoints[leg], course.waypoints[leg + 1]]
  const { ring } = course.corridors.find(c => c.startName === own.name)!
  for (const [lng, lat] of next.trackToNext!.slice(1).map(([x, y]) =>
    [next.coord[0] + (x - next.coord[0]) * 0.2, next.coord[1] + (y - next.coord[1]) * 0.2])) {
    const p: [number, number] = [lng, lat]
    if (booleanPointInPolygon(p, polygon([ring])) &&
      distanceToPolylineM(p, next.trackToNext!) < distanceToPolylineM(p, own.trackToNext!) - 5) return { lng, lat }
  }
  throw new Error('no such place')
}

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

  // Review, 2026-12-29: the split looked for the nearest leg by itself, so a photo
  // in the end of the corridor before CP 13 was printed "from CP 12" and sent to the
  // sheet that starts at CP 13.
  it('sends a photo printed "from CP 12" to the sheet of CP 12, although CP 13 is nearer', async () => {
    const leg12 = course.waypoints.findIndex(w => w.name === 'CP 12')
    const photo = nearNextLegInCorridor(leg12)
    const session = state.session as { markers: Record<string, unknown>[] }
    session.markers = [{ ...session.markers[0], ...photo }]

    render(<App />)
    const distances = rec.map.at(-1)!.markerDistanceNmById as Record<string, number | null>
    expect(distances['pm-1']).toBeCloseTo(calculateDistance(course.waypoints[leg12].coord, [photo.lng, photo.lat]) / 1852, 2)
    await waitFor(() => expect(sessionApi.storage.writeJSON).toHaveBeenCalled())
    expect(lastWrittenSets()).toEqual(['set1'])

    sessionApi.storage.writeJSON.mockClear()
    await act(async () => { (rec.panel.at(-1)!.onSendToEditor as () => void)() })
    await waitFor(() => expect(sessionApi.storage.writeJSON).toHaveBeenCalled())
    expect(lastWrittenSets()).toEqual(['set1'])

    // The panel draws the line between the sets from the same match.
    const panelMatches = rec.panel.at(-1)!.trackMatchById as Record<string, { startName: string }>
    expect(panelMatches['pm-1'].startName).toBe('CP 12')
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

  // Two fixes of 2026-12-29 write into the same file: the sheet of a photo comes from
  // its leg, the letters outside the picks from all markers. The letters are an
  // optional argument, so a call without them would compile and only here be seen.
  it('sends the sheet and the letters outside the picks together, both times', async () => {
    const session = state.session as { markers: Record<string, unknown>[] }
    const [onTheArc] = session.markers
    session.markers = [
      { ...onTheArc, label: 'A' },
      { ...onTheArc, id: 'pm-2', photoId: 'pm-2', name: 'DSC_2.jpg', flag: 'neutral', label: 'B' },
      { id: 'click-1', name: '', lng: onArc[0], lat: onArc[1], label: 'C' },
    ]
    const expected = {
      picks: [{ photoId: 'pm-1', set: 'set2', label: 'A' }], otherLabels: { 'pm-2': 'B' }, markerLabels: ['C'],
    }
    const lastFile = () => (sessionApi.storage.writeJSON.mock.lastCall as unknown as [unknown, string, MapPicksFile])[2]

    render(<App />)
    await waitFor(() => expect(sessionApi.storage.writeJSON).toHaveBeenCalled())
    expect(lastFile()).toMatchObject(expected)

    sessionApi.storage.writeJSON.mockClear()
    await act(async () => { (rec.panel.at(-1)!.onSendToEditor as () => void)() })
    await waitFor(() => expect(sessionApi.storage.writeJSON).toHaveBeenCalled())
    expect(lastFile()).toMatchObject(expected)
  })
})
