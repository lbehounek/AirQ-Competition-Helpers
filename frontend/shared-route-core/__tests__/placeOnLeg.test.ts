// Where a photo lies on its leg, checked against a calculation that shares no code with the
// app: the haversine formula written out here. These numbers are shown in the window of a
// photo and compared with the limits of the rules of LAA ČR (art. 2.8.7(a), (b)).
import { describe, expect, it } from 'vitest'
import { besideAxisM, buildCourseMatcher, computeRoute, corridorConfig, distancesIn, fromPointNames, placeOnLeg } from '../src'
import type { FeatureCollection } from 'geojson'

const UL = corridorConfig('ul', false)
const R = 6_371_008.8
const rad = (deg: number) => (deg * Math.PI) / 180
/** Great-circle metres between two places, by the haversine formula. */
const haversineM = ([aLng, aLat]: readonly number[], [bLng, bLat]: readonly number[]): number => {
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLng - aLng) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

// A course near Jihlava with a bend, not along a meridian: SP, two turning points, FP.
const POINTS: ReadonlyArray<readonly [string, number, number]> = [['SP', 15.50, 49.40], ['TP 1', 15.72, 49.47], ['TP 2', 15.95, 49.38], ['FP', 16.10, 49.52]]
const geojson: FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: POINTS.map(([, lng, lat]) => [lng, lat]) } },
    ...POINTS.map(([name, lng, lat]) => ({ type: 'Feature' as const, properties: { name }, geometry: { type: 'Point' as const, coordinates: [lng, lat] } })),
  ],
}
const COURSE = buildCourseMatcher(computeRoute(geojson, UL).route, UL)

/** A place on the leg from point `i`, this part of the way along it, moved to the north by `northM`. */
const onLeg = (i: number, part: number, northM = 0) => {
  const [, aLng, aLat] = POINTS[i], [, bLng, bLat] = POINTS[i + 1]
  return { lng: aLng + (bLng - aLng) * part, lat: aLat + (bLat - aLat) * part + northM / 111_195 }
}

describe('a place on its leg', () => {
  it('is measured from the point before, as a judge would with a ruler', () => {
    const photos = [{ id: 'a', ...onLeg(0, 0.5) }, { id: 'b', ...onLeg(1, 0.7) }, { id: 'c', ...onLeg(2, 0.25) }]
    const matches = COURSE.match(photos)
    expect(fromPointNames(photos, matches)).toEqual({ a: 'SP', b: 'TP 1', c: 'TP 2' })
    const shown = distancesIn(photos, matches, 'km')
    photos.forEach((photo, i) => {
      const [, lng, lat] = POINTS[i]
      const expected = haversineM([lng, lat], [photo.lng, photo.lat]) / 1000
      // The sheet prints two decimals: the two calculations may differ by less than 10 m.
      expect(Math.abs(shown[photo.id]! - expected), photo.id).toBeLessThan(0.01)
    })
  })

  it('is measured from the axis across it', () => {
    // 150 m to the north of a leg that runs to the east-north-east is a little less across it.
    const photo = { id: 'a', ...onLeg(0, 0.5, 150) }
    const matches = COURSE.match([photo])
    const [, aLng, aLat] = POINTS[0], [, bLng, bLat] = POINTS[1]
    // Independent: the angle of the leg on a flat map of that latitude.
    const east = (bLng - aLng) * Math.cos(rad((aLat + bLat) / 2)), north = bLat - aLat
    const expected = 150 * Math.abs(east) / Math.hypot(east, north)
    const beside = besideAxisM([photo], matches, COURSE.waypoints).a!
    expect(Math.abs(beside - expected)).toBeLessThanOrEqual(1)
    expect(placeOnLeg([photo.lng, photo.lat], matches.a, COURSE.waypoints)).toMatchObject({ index: 0, from: { name: 'SP' }, to: { name: 'TP 1' } })
  })

  it('is unknown for what lies on no leg', () => {
    expect(besideAxisM([{ id: 'far', lng: 10, lat: 40 }], {}, COURSE.waypoints)).toEqual({ far: null })
    expect(placeOnLeg([10, 40], null, COURSE.waypoints)).toBeNull()
  })
})
