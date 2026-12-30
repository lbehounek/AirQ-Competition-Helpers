import { describe, expect, it } from 'vitest'
import type { GeoJSON } from 'geojson'
import { buildCourseMatcher } from '../corridors/courseMatcher'
import { DISCIPLINE_CONFIGS } from '../corridors/preciseCorridor'

const point = (name: string, coordinates: [number, number]) =>
  ({ type: 'Feature', properties: { role: 'exact', name }, geometry: { type: 'Point', coordinates } })
const side = (coordinates: unknown[]) =>
  ({ type: 'Feature', properties: { segment: 'SP-TP1' }, geometry: { type: 'LineString', coordinates } })
const collection = (...features: object[]) => ({ type: 'FeatureCollection', features }) as unknown as GeoJSON

describe('buildCourseMatcher', () => {
  // 2026-12-30: the check of an opened file lets such a line through, and the matcher is
  // built while the page renders, so the competition could never be shown on the map.
  it.each(['leftSegments', 'rightSegments'] as const)('a point that is none in %s is left out and the corridor still works', (damaged) => {
    const sides = {
      leftSegments: [[14, 50.01], [14.05, 50.01], [14.1, 50.01]] as unknown[],
      rightSegments: [[14, 49.99], [14.05, 49.99], [14.1, 49.99]] as unknown[],
    }
    sides[damaged][1] = null
    const course = buildCourseMatcher({
      exactPoints: collection(point('SP', [14, 50]), point('TP1', [14.1, 50])),
      leftSegments: collection(side(sides.leftSegments)),
      rightSegments: collection(side(sides.rightSegments)),
    }, DISCIPLINE_CONFIGS.rally)
    expect(course.corridors).toHaveLength(1)
    expect(course.match([{ id: 'p', lng: 14.05, lat: 50 }]).p).toMatchObject({ startName: 'SP' })
  })
})
