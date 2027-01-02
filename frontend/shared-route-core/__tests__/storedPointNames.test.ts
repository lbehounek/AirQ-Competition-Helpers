import { describe, expect, it } from 'vitest'
import type { FeatureCollection } from 'geojson'
import { DISCIPLINE_CONFIGS } from '../src/corridors/preciseCorridor'
import { computeRoute } from '../src/routeImport/computeRoute'
import { withStoredPointNames } from '../src/routeImport/storedPointNames'

const point = (name: string, lng: number, lat: number) => ({ type: 'Feature' as const, properties: { name }, geometry: { type: 'Point' as const, coordinates: [lng, lat] } })
/** A course of three points, 10 km apart, with a line through them. */
const course = (names: readonly [string, string, string]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: [
    point(names[0], 15, 50), point(names[1], 15.14, 50), point(names[2], 15.28, 50),
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[15, 50], [15.14, 50], [15.28, 50]] } },
  ],
})

describe('the names of points of an ultralight course as they are stored', () => {
  it('VBT, OB 1 and KBT of a file become SP, TP 1 and FP', () => {
    const stored = withStoredPointNames(course(['VBT', 'OB 1', 'KBT'])) as FeatureCollection
    expect(stored.features.slice(0, 3).map((feature) => feature.properties?.name)).toEqual(['SP', 'TP 1', 'FP'])
  })

  // 2027-01-02: the map computes the route again whenever it is given another object and
  // stores the result. A copy of an unchanged course made an ultralight competition save
  // session.json several times a second, for ever, and "Saving…" never ended.
  it('a course that needs no change is the same object, so that computing it again ends', () => {
    const given = course(['SP', 'TP 1', 'FP'])
    expect(withStoredPointNames(given)).toBe(given)
    const once = computeRoute(given, DISCIPLINE_CONFIGS.ul).route.geojson
    expect(computeRoute(once, DISCIPLINE_CONFIGS.ul).route.geojson).toBe(once)
  })
})
