/**
 * What the calculation gives for the real course files, as numbers in a snapshot
 * (2026-12-30, before the calculation moved to its own package). The other tests ask
 * about one rule at a time; this one notices any change of a corridor, a gate, a leg
 * or a warning, wherever it comes from.
 *
 * A changed snapshot means that organisers get another map from the same file. Update
 * it only together with an intended change of the calculation.
 */
import { describe, expect, it } from 'vitest'
import type { FeatureCollection, GeoJSON, LineString } from 'geojson'
import { computeRoute } from '../src/routeImport/computeRoute'
import { corridorConfig } from '../src/corridors/preciseCorridor'
import { polylineLengthM } from '../src/corridors/polylineDistance'
import { fixture, loadCourse, readCourseFile } from './support/courseMatcher'

const FILES = ['RED.kml', 'RED_SC.kml', 'MZB_2026_RED.kml', 'RF_RED.kml', 'RF_2_RED.kml', 'gpx/course.gpx']

const RULES = [
  { rules: 'rally', config: corridorConfig('rally', false) },
  { rules: 'rally, 1 NM after SP', config: corridorConfig('rally', true) },
  { rules: 'precision', config: corridorConfig('precision', false) },
]

type LonLat = [number, number]

/** A place to about 10 cm: enough to see a moved corridor, not the last bit of a sine. */
const place = (c: readonly number[]): string => `${c[0].toFixed(6)} ${c[1].toFixed(6)}`

/** Every line or point of a stored collection as one row of text. */
const rows = (collection: GeoJSON | null): string[] =>
  ((collection as FeatureCollection | null)?.features ?? []).map(({ properties, geometry }) => {
    const name = properties?.segment ?? properties?.name ?? ''
    if (geometry.type === 'Point') return `${name}: ${place(geometry.coordinates)}`
    const line = (geometry as LineString).coordinates as LonLat[]
    return `${name}: ${place(line[0])} → ${place(line.at(-1)!)}, ${line.length} points, ${polylineLengthM(line).toFixed(1)} m`
  })

describe.each(FILES)('the course of %s', file => {
  const source = readCourseFile(fixture(file))

  it.each(RULES)('gives the same corridors and gates ($rules)', ({ config }) => {
    const { route, warnings } = computeRoute(source, config)
    expect(rows(route.exactPoints).length).toBeGreaterThan(2)
    expect({
      points: rows(route.exactPoints),
      gates: rows(route.gates),
      left: rows(route.leftSegments),
      right: rows(route.rightSegments),
      warnings,
    }).toMatchSnapshot()
  })

  it('gives the same legs, and the same leg and distance beside the track', () => {
    const { waypoints, coveredLegs, match } = loadCourse(fixture(file))
    // A quarter, a half and three quarters along each leg, about 150 m aside.
    const beside = waypoints.flatMap(({ name, trackToNext }) => {
      const track = trackToNext ?? []
      return track.length < 2 ? [] : [0.25, 0.5, 0.75].map(part => {
        const at = track[Math.floor((track.length - 1) * part)]
        return { id: `${name} ${part}`, lng: at[0] + 0.0015, lat: at[1] + 0.001 }
      })
    })
    const matches = match(beside)
    expect({
      legs: waypoints.map(({ name, coord, trackToNext }) =>
        `${name}: ${place(coord)}, ${trackToNext ? `${trackToNext.length} points, ${polylineLengthM(trackToNext).toFixed(1)} m` : 'no track'}`),
      covered: [...coveredLegs],
      from: Object.fromEntries(beside.map(({ id }) => [id, matches[id]?.startName ?? null])),
    }).toMatchSnapshot()
  })
})
