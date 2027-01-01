/**
 * When the app reports, as opposed to what (usageReports.test.ts): an event for an
 * outcome is sent after that outcome. Review findings of 2026-12-23: a photo
 * whose placement failed was still reported as having got a category, and no test
 * covered the rule "one report per outage" in the real app.
 */
import { createElement, forwardRef, useImperativeHandle, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { PhotoFlag } from '@airq/shared-route-core'

// The map and the list are reduced to the callbacks this test needs.
vi.mock('../map/MapProviderView', () => ({
  MapProviderView: forwardRef(function MapStub(
    { provisionalPlacement, onProvisionalCommit }: {
      provisionalPlacement?: object | null
      onProvisionalCommit?: (flag: PhotoFlag | null) => void
    },
    ref,
  ): ReactNode {
    useImperativeHandle(ref, () => ({ getCenter: () => ({ lng: 14, lat: 50 }), fillRoom: () => {} }))
    return provisionalPlacement
      ? createElement('button', { onClick: () => onProvisionalCommit?.('pick-track') }, 'commit')
      : null
  }),
}))
vi.mock('../components/PhotoListPanel', () => ({
  PhotoListPanel: ({ onNoGpsPhotoClick }: { onNoGpsPhotoClick: (id: string) => void }) =>
    createElement('button', { onClick: () => onNoGpsPhotoClick('pm-1') }, 'place'),
}))
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null, NO_GPS_PHOTO_DRAG_TYPE: 'x' }))
vi.mock('../components/PhotoCompareModal', () => ({ PhotoCompareModal: () => null }))
vi.mock('../components/PhotoPreviewModal', () => ({ PhotoPreviewModal: () => null }))
vi.mock('../contexts/I18nContext', () => ({
  useI18n: () => ({ t: (k: string) => k, locale: 'en', setLocale: vi.fn() }),
}))
vi.mock('../hooks/useMapStyle', () => ({ useMapStyle: () => ['mapbox-streets', vi.fn(), []] }))
vi.mock('../config/mapProviders', () => ({
  getStyleForId: () => 'mapbox://styles/mapbox/streets-v12',
  setProviderToken: vi.fn(),
  subscribeToProvider: () => () => {},
  getProviderSnapshot: () => 0,
  getMapboxAccessToken: () => '',
}))

const { sessionApi } = vi.hoisted(() => ({
  sessionApi: {
    session: {
      id: 's', version: 1, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets',
      discipline: 'rally', use1NmAfterSp: false, geojson: null, leftSegments: null,
      rightSegments: null, gates: null, points: null, exactPoints: null, markers: [], groundMarkers: [],
      noGpsPhotos: [{ photoId: 'pm-1', filename: 'secret.jpg' }], noGpsTrayOpen: true,
    },
    backendAvailable: true,
    storage: { writeJSON: vi.fn() },
    photosDir: { path: '/photos' },
    // null keeps the map-picks handoff effect from firing during the test.
    competitionDir: null,
    getExistingContentHashes: () => new Set<string>(),
    placeNoGpsPhoto: vi.fn(),
    isLoading: false,
    loadError: null,
    saveStatus: 'idle',
    saveFailed: false,
    flushSession: vi.fn(async () => true),
    flushSessionOnUnload: vi.fn(),
    hasUnsavedSession: () => false,
    retryLoad: vi.fn(),
  },
}))
vi.mock('../hooks/useCorridorSessionOPFS', () => ({ useCorridorSessionOPFS: () => ({ ...sessionApi }) }))

import App from '../App'
import { markTourSeen } from '../onboarding/mapCorridorsTour'

const send = vi.fn()
const page = window as unknown as { _t?: { send: typeof send } }
/** Names of the reports sent so far. */
const sent = () => send.mock.calls.map(([name]) => name)

beforeEach(() => {
  send.mockClear()
  page._t = { send }
  sessionApi.saveFailed = false
  // Keeps the offer of the tour off the page; shell.test.tsx covers it.
  markTourSeen()
  window.matchMedia = window.matchMedia || ((query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList))
})
afterEach(() => {
  cleanup()
  delete page._t
  vi.restoreAllMocks()
})

describe('placing a photo without GPS', () => {
  /** Drop a pin for the photo and commit it as a track photo. */
  const placeAsTrackPhoto = async () => {
    fireEvent.click(screen.getByText('place'))
    await act(async () => { fireEvent.click(screen.getByText('commit')) })
  }

  it('reports the category only when the photo was really placed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<App />)
    sessionApi.placeNoGpsPhoto.mockResolvedValueOnce(false)
    await placeAsTrackPhoto()
    sessionApi.placeNoGpsPhoto.mockRejectedValueOnce(new Error('disk full'))
    await placeAsTrackPhoto()
    expect(sessionApi.placeNoGpsPhoto).toHaveBeenCalledTimes(2)
    expect(sent()).toEqual([])

    // The failures must not have used up the one report per visit.
    sessionApi.placeNoGpsPhoto.mockResolvedValueOnce(true)
    await placeAsTrackPhoto()
    expect(send.mock.calls).toEqual([['map_photo_flagged', { flag: 'track' }]])
  })
})

describe('saving that fails', () => {
  it('is reported once per outage, and so is its end', () => {
    const { rerender } = render(<App />)
    for (const failed of [true, true, false, false]) {
      sessionApi.saveFailed = failed
      rerender(<App />)
    }
    expect(sent()).toEqual(['save_failed', 'save_recovered'])
  })
})
