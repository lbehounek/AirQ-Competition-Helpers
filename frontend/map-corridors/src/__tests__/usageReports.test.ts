import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GROUND_MARKER_TYPES, type PhotoMarker } from '@airq/shared-route-core'
import {
  reportGroundSign, reportMapLeft, reportMapStyle, reportPhotoFlagged, reportPhotoImport, reportRouteImported, reportRouteRefused,
} from '../usageReports'

const send = vi.fn()
const page = window as unknown as { _t?: { send: typeof send } }
beforeEach(() => {
  send.mockClear()
  page._t = { send }
})
afterEach(() => { delete page._t })

describe('map reports', () => {
  it('give the format of a route file, never its name', () => {
    reportRouteImported(new File([], 'Plasy 2026.KML'), 0)
    reportRouteRefused(new File([], 'secret.txt'), 'noTrack')
    expect(send.mock.calls).toEqual([
      ['route_imported', { format: 'kml', warnings: '0' }],
      ['route_refused', { format: 'other', reason: 'no_track' }],
    ])
  })
  it('count imported photos, those without GPS, and each reason of refusal', () => {
    const failed = (['heic', 'heic', 'corrupt'] as const).map((reason, i) => ({ name: `IMG_${i}.HEIC`, reason }))
    reportPhotoImport({
      ok: [{ exif: { capturedAt: { lat: 50, lng: 14 } } }, { exif: {} }],
      failed: failed as unknown as Parameters<typeof reportPhotoImport>[0]['failed'],
    })
    expect(send.mock.calls).toEqual([
      ['map_photos_added', { count: '2-5', without_gps: '1' }],
      ['map_photos_refused', { reason: 'heic', count: '2-5' }],
      ['map_photos_refused', { reason: 'corrupt', count: '1' }],
    ])
  })
  it('use the names of the catalogue for styles and categories, once per category', () => {
    reportMapStyle('mapbox-satellite')
    reportPhotoFlagged('pick-turning')
    reportPhotoFlagged('pick-turning')
    reportPhotoFlagged(null)
    expect(send.mock.calls).toEqual([['map_style_changed', { style: 'mapbox_satellite' }], ['map_photo_flagged', { flag: 'turning' }]])
  })
  it('name every ground sign in a form the relay lets through', () => {
    GROUND_MARKER_TYPES.forEach(reportGroundSign)
    expect(send).toHaveBeenCalledTimes(GROUND_MARKER_TYPES.length)
    for (const [, data] of send.mock.calls) expect(data.sign).toMatch(/^[a-z][a-z0-9_]{0,31}$/)
  })
  it('describe the map by ranges when it is left, without names or places', () => {
    const marker = (over: Partial<PhotoMarker>) => ({ id: 'm', lng: 14.42, lat: 50.08, name: 'Kostel', ...over }) as PhotoMarker
    const markers = [marker({ photoId: 'pm-1', flag: 'pick-track' }), marker({ photoId: 'pm-2', flag: 'reject' }), marker({})]
    reportMapLeft('editor', { markers })
    expect(send.mock.calls).toEqual([['map_sent_to_editor', { photos: '2-5', picked: '1', ground_signs: '0' }]])
  })
})
