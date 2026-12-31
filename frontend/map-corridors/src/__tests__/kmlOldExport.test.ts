/**
 * Regression of 2026-12-29: files exported before version 2.1.0. That version
 * wrote the document name over the start point and added a second point called SP
 * with `role: exact`. Leaving out every point with that role took the only SP of
 * the file, and with it all corridors, on import and also from a stored session.
 *
 * The fixtures are written by the real exporter of the tag desktop-v2.0.1, with
 * photos called "A - TP1.jpg" and "TP 77". RED-twice.kml was loaded into that
 * version and exported once more, so it repeats the photo "TP 77" as a turning point.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it, vi } from 'vitest'
import type { Feature, FeatureCollection } from 'geojson'
import { DISCIPLINE_CONFIGS, findAppWritten } from '@airq/shared-route-core'
import { findNamedPoints } from '../../../shared-route-core/src/corridors/preciseCorridor'
import { createKmlExport } from '../kmlExport/createKmlExport'
import { parseTextToGeoJSON } from '../parsers/detect'
import { computeRoute } from '@airq/shared-route-core'
import { prepareRoute } from '../routeImport/prepareRoute'

vi.mock('../utils/groundMarkerPng', () => ({ rasterizeGroundMarkerSet: async () => ({ icons: {}, failed: [] }) }))

const fixture = (path: string) => readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures', path), 'utf-8')
const load = async (text: string) => {
  const result = await prepareRoute(new File([text], 'x.kml'), DISCIPLINE_CONFIGS.rally)
  if (!result.ok) throw new Error(result.reason)
  return result
}
type Built = ReturnType<typeof computeRoute>

/**
 * What is measured from the file: corridors, gates and exact points with their
 * coordinates, in steps of about 1 m. `points` are only the places of the labels;
 * the author's label of SP stood 70 m beside the track, the one of the export is
 * on it, so names alone are compared.
 */
const course = ({ route, warnings }: Pick<Built, 'route' | 'warnings'>) => {
  const { sp, tps, fp } = findNamedPoints(route.geojson!)
  const { leftSegments, rightSegments, gates, exactPoints } = route
  const built = { leftSegments, rightSegments, gates, exactPoints }
  return {
    points: [sp && 'SP', ...tps.map(p => p.name), fp && 'FP'],
    built: JSON.parse(JSON.stringify(built), (_k, v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v)),
    // The renamed start point is still in the file, under the name of the document.
    warnings: warnings.filter(w => w.key !== 'unrecognised'),
  }
}
const count = (fc: unknown) => (fc as FeatureCollection | null)?.features.length ?? 0

describe('a KML exported by version 2.0.1 (2026-12-29)', () => {
  it.each([
    ['RED.kml', 'RED.kml'],
    ['RED-twice.kml', 'RED.kml'],
    ['RED_SC.kml', 'RED_SC.kml'],
    ['MZB_2026_RED.kml', 'MZB_2026_RED.kml'],
    ['RF_RED.kml', 'RF_RED.kml'],
    ['RF_2_RED.kml', 'RF_2_RED.kml'],
  ])('%s gives the course of its source, also from a stored session and after more exports', async (file, source) => {
    const before = course(await load(fixture(source)))
    expect(before.points[0]).toBe('SP')
    expect(count(before.built.leftSegments)).toBeGreaterThan(0)
    const text = fixture(`export-2.0.1/${file}`)

    let loaded = await load(text)
    expect(course(loaded)).toEqual(before)

    // The session holds the file as it was parsed; opening it computes the route again.
    const reopened = computeRoute(parseTextToGeoJSON(text, 'x.kml'), DISCIPLINE_CONFIGS.rally)
    expect(course(reopened)).toEqual(before)
    // The cleaned route is stable, otherwise the recompute in App.tsx would never end.
    expect(computeRoute(reopened.route.geojson!, DISCIPLINE_CONFIGS.rally).route.geojson).toBe(reopened.route.geojson)

    // From the stored text twice, then from the route alone (a lost original).
    for (const original of [true, true, false]) {
      const { route } = loaded
      const { kml } = await createKmlExport({
        originalKml: original ? loaded.originalKml : null, route: route.geojson, docName: 'Plzeň 2026',
        corridorLines: [route.leftSegments, route.rightSegments, route.gates],
        markers: [{ id: 'p', name: 'SP', lng: 13.7, lat: 50 }], groundMarkers: [],
      })
      loaded = await load(kml)
      expect(course(loaded)).toEqual(before)
      expect(loaded.ignoredPins).toBe(1)
      // One course point per name: the repeated ones are gone.
      const names = (loaded.route.geojson as FeatureCollection).features
        .filter((f: Feature) => f.geometry?.type === 'Point').map(f => f.properties?.name)
      expect(names.filter(n => n === 'SP')).toHaveLength(1)
      expect(names).not.toContain('TP 77')
    }
  })

  it('drops the repeated start once the author has renamed his own back to SP', async () => {
    const repaired = fixture('export-2.0.1/RED.kml').replace('<name>corridors_export</name>', '<name>SP</name>')
    expect((await load(repaired)).route).toEqual((await load(fixture('RED.kml'))).route)
  })

  it.each([
    ['the author has a point of that name', [['SP', 'exact'], ['SP', undefined]], [true, false]],
    ['nothing else has the name', [['corridors_export', undefined], ['SP', 'exact']], [false, false]],
    ['a photo of that name comes later', [['SP', 'exact'], ['SP', 'track_photos']], [false, true]],
    ['a photo of that name was there first', [['TP 7', 'track_photos'], ['TP 7', 'exact']], [true, true]],
    ['it is there twice', [['SP', 'exact'], [' SP ', 'exact']], [false, true]],
    ['it has no name', [[undefined, 'exact'], ['', 'exact']], [true, true]],
  ])('decides about an exact point when %s', (_when, points, ours) => {
    expect(findAppWritten(points.map(([name, role]) => ({ name, role, geometryType: 'Point' })))).toEqual(ours)
  })
})
