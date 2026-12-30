// Small pure parts of App: which file goes where, what a photo is called, what is drawn.

import { describe, expect, it } from 'vitest'
import type { FeatureCollection } from 'geojson'
import type { NoGpsPhoto, PhotoMarker } from '@airq/shared-route-core'
import { classifyFiles } from '../fileDrop/classifyFiles'
import { courseOverlays } from '../map/courseOverlays'
import { findPhoto } from '../photoPreview/findPhoto'

describe('classifyFiles', () => {
  it('sends only kml and gpx to the route, whatever their type says, and keeps the order', () => {
    const file = (name: string, type = '') => new File(['x'], name, { type })
    const { kml, image } = classifyFiles([
      file('b.jpg'), file('RED.KML'), file('notes.txt', 'application/vnd.google-earth.kml+xml'), file('a.gpx', 'image/jpeg'), file('kml'),
    ])
    expect(kml.map(f => f.name)).toEqual(['RED.KML', 'a.gpx'])
    expect(image.map(f => f.name)).toEqual(['b.jpg', 'notes.txt', 'kml'])
  })
})

describe('findPhoto', () => {
  const marker: PhotoMarker = {
    id: 'm', photoId: 'p1', lng: 14, lat: 49, name: 'IMG_1.jpg', capturedAt: { lng: 14, lat: 49, timestamp: '2026-05-01T10:00:00' },
  }
  const noGps: NoGpsPhoto = { photoId: 'p2', filename: 'IMG_2.jpg', displayName: 'Castle' }

  it('finds a photo on the map and one without a place', () => {
    expect(findPhoto('p1', [marker], [noGps])).toEqual({
      photoId: 'p1', filename: 'IMG_1.jpg', originalFilename: 'IMG_1.jpg', timestamp: '2026-05-01T10:00:00',
    })
    expect(findPhoto('p2', [marker], [noGps])).toEqual({
      photoId: 'p2', filename: 'Castle', originalFilename: 'IMG_2.jpg', timestamp: undefined,
    })
  })

  it('returns null for a photo that is gone', () => {
    expect(findPhoto('p3', [marker], [noGps])).toBeNull()
  })
})

describe('courseOverlays', () => {
  const data: FeatureCollection = { type: 'FeatureCollection', features: [] }
  const route = { geojson: data, leftSegments: data, rightSegments: data, gates: data, points: data, exactPoints: data }

  it('draws the layers in a fixed order, and one side of the corridor for precision', () => {
    expect(courseOverlays(route, 'rally').map(o => o.id))
      .toEqual(['uploaded-geojson', 'left-segments', 'right-segments', 'gates', 'waypoints', 'exact-points'])
    expect(courseOverlays(route, 'precision').map(o => o.id))
      .toEqual(['uploaded-geojson', 'left-segments', 'gates', 'waypoints', 'exact-points'])
  })

  it('leaves out what the course does not have', () => {
    expect(courseOverlays({ geojson: data, gates: null }, 'rally').map(o => o.id)).toEqual(['uploaded-geojson'])
    expect(courseOverlays({}, 'rally')).toEqual([])
  })
})
