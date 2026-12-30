import { describe, expect, it } from 'vitest'
import type { GeoJSON } from 'geojson'
import { buildCourseMatcher } from '../src/corridors/courseMatcher'
import { DISCIPLINE_CONFIGS } from '../src/corridors/preciseCorridor'
import { buildCourse, fixture, readCourseFile } from './support/courseMatcher'

const point = (name: string, coordinates: [number, number]) =>
  ({ type: 'Feature', properties: { role: 'exact', name }, geometry: { type: 'Point', coordinates } })
const side = (coordinates: unknown[]) =>
  ({ type: 'Feature', properties: { segment: 'SP-TP1' }, geometry: { type: 'LineString', coordinates } })
const collection = (...features: object[]) => ({ type: 'FeatureCollection', features }) as unknown as GeoJSON

describe('buildCourseMatcher', () => {
  // 2026-12-30: the check of an opened file lets such a line through, and the matcher is
  // built while the page renders, so the competition could never be shown on the map.
  it.each((['leftSegments', 'rightSegments'] as const).flatMap((where) =>
    [null, [], [14.05], [null, null], ['x', 'y']].map((point) => [JSON.stringify(point), where, point] as const),
  ))('%s in %s is left out and the corridor still works', (_text, damaged, none) => {
    const sides = {
      leftSegments: [[14, 50.01], [14.05, 50.01], [14.1, 50.01]] as unknown[],
      rightSegments: [[14, 49.99], [14.05, 49.99], [14.1, 49.99]] as unknown[],
    }
    sides[damaged][1] = none
    const course = buildCourseMatcher({
      exactPoints: collection(point('SP', [14, 50]), point('TP1', [14.1, 50])),
      leftSegments: collection(side(sides.leftSegments)),
      rightSegments: collection(side(sides.rightSegments)),
    }, DISCIPLINE_CONFIGS.rally)
    expect(course.corridors).toHaveLength(1)
    expect(course.corridors[0].ring.flat().every((n) => n > 14 - 0.01)).toBe(true) // no 0 and no NaN
    expect(course.match([{ id: 'p', lng: 14.05, lat: 50 }]).p).toMatchObject({ startName: 'SP' })
  })

  it('a side that is not a list of points has no corridor', () => {
    const course = buildCourseMatcher({
      exactPoints: collection(point('SP', [14, 50]), point('TP1', [14.1, 50])),
      leftSegments: collection(side('nonsense' as never)),
      rightSegments: collection(side([[14, 49.99], [14.1, 49.99]])),
    }, DISCIPLINE_CONFIGS.rally)
    expect(course.corridors).toEqual([])
  })

  // 2026-12-30: a point that is none in the route made the search for the way endless, so
  // the map froze. On the old code this test does not fail, it never ends.
  it.each([[[14.5]], [[]], ['x'], [[1e308, 50]], [[14.5, 1e300]]])('a route with the point %j still has the corridors and legs of the rest', (none) => {
    const geojson = structuredClone(readCourseFile(fixture('RF_RED.kml'))) as unknown as
      { features: { geometry: { type: string; coordinates: unknown[] } }[] }
    const { exactPoints, leftSegments, rightSegments } = buildCourse(geojson as unknown as GeoJSON).route
    const whole = buildCourseMatcher({ geojson: geojson as unknown as GeoJSON, exactPoints, leftSegments, rightSegments }, DISCIPLINE_CONFIGS.rally)
    for (const { geometry } of geojson.features) {
      if (geometry.type === 'LineString') geometry.coordinates.splice(1, 0, none)
    }
    const damaged = buildCourseMatcher({ geojson: geojson as unknown as GeoJSON, exactPoints, leftSegments, rightSegments }, DISCIPLINE_CONFIGS.rally)
    expect(damaged.waypoints).toEqual(whole.waypoints)
    expect(damaged.corridors).toEqual(whole.corridors)
  })
})
