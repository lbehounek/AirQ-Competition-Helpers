// Photos on curved legs (LMC-N01, 2026-12-29). The matcher measured to the
// straight line between two turning points; a photo on an arc after a sharp turn
// was printed with the previous turning point. RF_RED.kml: 35 of 200 points lying
// exactly on the leg CP 13 → CP 14 were given to CP 12.

import { describe, expect, it, vi } from 'vitest'
import { basename } from 'path'
import type { GeoJSON } from 'geojson'
import { nearestPointOnLine } from '@turf/nearest-point-on-line'
import { lineString, point, polygon } from '@turf/helpers'
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import { buildLegTracks } from '../corridors/legTracks'
import { buildRouteWaypoints } from '../corridors/buildRouteWaypoints'
import { buildContinuousTrack, calculateDistance } from '../corridors/segments'
import { matchPointsToCorridors, type RouteWaypoint } from '../corridors/matchPoints'
import { distanceToPolylineM } from '../corridors/polylineDistance'
import { courseFiles, fixture, loadCourse, type Course } from './helpers/courseMatcher'

type LonLat = [number, number]
type Sample = { id: string; lng: number; lat: number; alongM: number; leg: number; fromStartM: number; toEndM: number }

/**
 * Points every `stepM` along the drawn course, each with the leg it lies on.
 *
 * The leg comes from the distance along the WHOLE course, not from `buildLegTracks`,
 * so the expectation does not repeat the code under test. Valid for the shipped
 * files, which are drawn in order and never cross themselves.
 */
function samplesAlongCourse(course: Course, stepM: number): Sample[] {
  const track = buildContinuousTrack(course.route.geojson!).map(c => [c[0], c[1]] as LonLat)
  const line = lineString(track)
  const reached = course.waypoints.map(w =>
    nearestPointOnLine(line, point(w.coord)).properties.location! * 1000)
  expect(reached, 'the course is drawn in the order it is flown').toEqual([...reached].sort((a, b) => a - b))

  const out: Sample[] = []
  let alongM = 0
  for (let i = 1; i < track.length; i++) {
    const [a, b] = [track[i - 1], track[i]]
    const lengthM = calculateDistance(a, b)
    for (let d = 0; d < lengthM; d += stepM) {
      const at = alongM + d
      const leg = reached.filter(m => m <= at).length - 1
      if (leg < 0 || leg >= course.waypoints.length - 1) continue
      const t = d / lengthM
      out.push({
        id: String(out.length), lng: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t,
        alongM: at, leg, fromStartM: at - reached[leg], toEndM: reached[leg + 1] - at,
      })
    }
    alongM += lengthM
  }
  return out
}

const match = (course: Course, points: readonly { id: string; lng: number; lat: number }[]) =>
  matchPointsToCorridors(points, course.corridors, course.waypoints, course.coveredLegs)

const insideCorridorOf = (course: Course, startName: string, p: { lng: number; lat: number }): boolean =>
  course.corridors.some(c => c.startName === startName && booleanPointInPolygon([p.lng, p.lat], polygon([c.ring])))

/** At a waypoint two legs meet; within this distance either of them is right. */
const AT_WAYPOINT_M = 2
/**
 * After a sharp turn the new leg first runs back through the end of the previous
 * corridor. Photos there belong to that corridor (the new leg has none in its
 * first mile), so the previous turning point is right for them. The
 * longest such stretch in the shipped files is 520 m, after CP 13 of RF_RED.
 */
const TURN_ZONE_M = 600

describe('every point on the drawn course belongs to its own leg (2026-12-29)', () => {
  const files = courseFiles()
  it('finds the course files of the repository', () => {
    expect(files.map(f => basename(f)).sort()).toEqual(
      ['BLUE.kml', 'MZB_2026_RED.kml', 'RED.kml', 'RED_SC.kml', 'RF_2_RED.kml', 'RF_RED.kml'])
  })

  for (const file of files) {
    for (const discipline of ['rally', 'precision'] as const) {
      it(`${basename(file)}, ${discipline}`, () => {
        const course = loadCourse(file, discipline)
        const names = course.waypoints.map(w => w.name)
        const samples = samplesAlongCourse(course, 50)
        expect(samples.length).toBeGreaterThan(1000)
        const matches = match(course, samples)
        const wrong = samples.filter(s => {
          if (s.fromStartM <= AT_WAYPOINT_M || s.toEndM <= AT_WAYPOINT_M) return false
          const got = matches[s.id]?.startName
          if (got === names[s.leg]) return false
          const previous = names[s.leg - 1]
          return !(s.fromStartM <= TURN_ZONE_M && got === previous && insideCorridorOf(course, previous, s))
        })
        expect(wrong.map(s => `${names[s.leg]} +${Math.round(s.fromStartM)} m → ${matches[s.id]?.startName}`)).toEqual([])
      })
    }
  }

  it('RF_RED: a photo on the arc after CP 13 is measured from CP 13', () => {
    const course = loadCourse(fixture('RF_RED.kml'))
    const cp13 = course.waypoints.findIndex(w => w.name === 'CP 13')
    const onArc = samplesAlongCourse(course, 50).filter(s => s.leg === cp13 && s.fromStartM > TURN_ZONE_M)
    expect(onArc.length).toBeGreaterThan(150)
    const matches = match(course, onArc)
    for (const s of onArc) {
      expect(matches[s.id]).toEqual({ startName: 'CP 13', startCoord: course.waypoints[cp13].coord })
    }
  })
})

describe('buildLegTracks', () => {
  const line = (...coordinates: LonLat[]): GeoJSON =>
    ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })
  const course = (...lines: LonLat[][]): GeoJSON =>
    ({ type: 'FeatureCollection', features: lines.map(l => line(...l) as never) })
  const at = (...coords: LonLat[]) => coords.map(coord => ({ coord }))
  /** Longitudes of a leg on the equator, rounded, to compare shapes easily. */
  const lngs = (leg: LonLat[] | null) => leg?.map(c => Math.round(c[0] * 1000) / 1000)

  it('starts and ends each leg in its waypoint, also when the waypoint is beside the track', () => {
    // 0.001° of latitude is 111 m.
    const waypoints = at([0, 0.001], [0.1, 0.001], [0.2, 0.001])
    const legs = buildLegTracks(course([[0, 0], [0.05, 0.004], [0.2, 0]]), waypoints)
    expect(legs[0]!.length).toBeGreaterThan(2)
    expect(legs.map(l => l![0])).toEqual([waypoints[0].coord, waypoints[1].coord])
    expect(legs.map(l => l!.at(-1))).toEqual([waypoints[1].coord, waypoints[2].coord])
  })

  it('cuts a course that crosses itself in route order, not at the nearest pass', () => {
    // East along the equator, a loop north, and back south across the start of the
    // course at lng 0.05. TP 2 lies exactly where the course crosses itself.
    const crossing: LonLat = [0.05, 0]
    const track: LonLat[] = [[0, 0], [0.2, 0], [0.2, 0.1], [0.05, 0.1], [0.05, -0.1]]
    const legs = buildLegTracks(course(track), at([0, 0], [0.2, 0.1], crossing, [0.05, -0.1]))
    expect(legs[0]).toContainEqual([0.2, 0])
    expect(legs[1]).toContainEqual([0.05, 0.1])
    expect(legs[1]).not.toContainEqual([0.2, 0])
    expect(legs[2]!.every(c => c[0] === 0.05)).toBe(true)
  })

  it('keeps a loop with the turning point it starts in', () => {
    // TP 1 is where the loop starts and ends, so both passes are equally near.
    const track: LonLat[] = [[0, 0], [0.1, 0], [0.1, 0.1], [0.05, 0.1], [0.05, 0.05], [0.1, 0], [0.2, 0]]
    const legs = buildLegTracks(course(track), at([0, 0], [0.1, 0], [0.2, 0]))
    expect(legs[0]).not.toContainEqual([0.05, 0.1])
    expect(legs[1]).toContainEqual([0.05, 0.1])
  })

  it('tells start and finish apart on a course that ends where it began', () => {
    const track: LonLat[] = [[0, 0], [0.1, 0.02], [0.2, 0], [0.1, -0.02], [0, 0]]
    const legs = buildLegTracks(course(track), at([0, 0], [0.2, 0], [0, 0]))
    expect(legs[0]).toContainEqual([0.1, 0.02])
    expect(legs[0]).not.toContainEqual([0.1, -0.02])
    expect(legs[1]).toContainEqual([0.1, -0.02])
    expect(legs[1]).not.toContainEqual([0.1, 0.02])
  })

  it('joins a leg drawn in separate lines and splits the space at a turning point', () => {
    // 100 m missing on both sides of the waypoint at 0.1, and 2 km inside leg 2.
    const legs = buildLegTracks(
      course([[0, 0], [0.05, 0.01], [0.099, 0]], [[0.101, 0], [0.12, 0]], [[0.14, 0], [0.2, 0]]),
      at([0, 0], [0.1, 0], [0.2, 0]),
    )
    expect(lngs(legs[0])).toEqual([0, 0, 0.05, 0.099, 0.1])
    expect(lngs(legs[1])).toEqual([0.1, 0.101, 0.12, 0.14, 0.2, 0.2])
  })

  it('leaves out a line that is not part of the route', () => {
    // A diversion 30 km north, stored between the two legs.
    const legs = buildLegTracks(
      course([[0, 0], [0.1, 0]], [[0, 0.3], [0.1, 0.3], [0.2, 0.3]], [[0.1, 0], [0.2, 0]]),
      at([0, 0], [0.1, 0], [0.2, 0]),
    )
    expect(legs.flat().every(c => c![1] === 0)).toBe(true)
  })

  it('gives no track for a waypoint far from every line, and only for its legs', () => {
    const legs = buildLegTracks(course([[0, 0], [0.4, 0]]), at([0, 0], [0.1, 0], [0.2, 0.05], [0.3, 0], [0.4, 0]))
    expect(legs.map(l => l === null)).toEqual([false, true, true, false])
  })

  it('gives no track for legs stored in another order than they are flown', () => {
    const legs = buildLegTracks(
      course([[0.2, 0], [0.3, 0]], [[0, 0], [0.1, 0]]),
      at([0, 0], [0.1, 0], [0.2, 0], [0.3, 0]),
    )
    // One of the two lines keeps its leg; the other must not get a made-up one.
    expect(legs.filter(l => l === null)).toHaveLength(2)
  })

  it('handles two waypoints at one place and a file without a line', () => {
    const legs = buildLegTracks(course([[0, 0], [0.2, 0]]), at([0, 0], [0.1, 0], [0.1, 0], [0.2, 0]))
    expect(legs.every(l => l !== null)).toBe(true)
    expect(buildLegTracks(course(), at([0, 0], [0.1, 0]))).toEqual([null])
    expect(buildLegTracks(course([[0, 0], [0.2, 0]]), [])).toEqual([])
  })
})

describe('buildRouteWaypoints with the course', () => {
  const exactPoints = {
    features: [['SP', 0], ['TP 1', 0.1], ['FP', 0.2]].map(([name, lng]) =>
      ({ properties: { role: 'exact', name }, geometry: { coordinates: [lng, 0] } })),
  }

  it('gives each waypoint the track to the next one, the last has none', () => {
    const geojson: GeoJSON = { type: 'LineString', coordinates: [[0, 0], [0.05, 0.02], [0.1, 0], [0.2, 0]] }
    const [sp, tp1, fp] = buildRouteWaypoints(exactPoints, geojson)
    expect(sp.trackToNext).toContainEqual([0.05, 0.02])
    expect(tp1.trackToNext).toBeDefined()
    expect(fp.trackToNext).toBeUndefined()
  })

  it('keeps straight legs, and says so, when the stored course cannot be read', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = { type: 'LineString', coordinates: [[0, 0], null, [0.2, 0]] } as unknown as GeoJSON
    const waypoints = buildRouteWaypoints(exactPoints, broken)
    expect(waypoints.map(w => w.name)).toEqual(['SP', 'TP 1', 'FP'])
    expect(waypoints.every(w => w.trackToNext === undefined)).toBe(true)
    expect(err).toHaveBeenCalled()
    err.mockRestore()
  })
})

describe('corridors of a course that crosses itself (2026-12-29)', () => {
  const box = (name: string, startCoord: LonLat, [minLng, minLat, maxLng, maxLat]: [number, number, number, number]) => ({
    name, startName: name, startCoord, bbox: [minLng, minLat, maxLng, maxLat] as [number, number, number, number],
    ring: [[minLng, minLat], [maxLng, minLat], [maxLng, maxLat], [minLng, maxLat], [minLng, minLat]] as LonLat[],
  })
  // SP → TP1 east along the equator, TP1 → TP2 north and back west, TP2 → FP south
  // across the first leg at lng 0.05. 0.0027° is 300 m, the half width of a corridor.
  const waypoints: RouteWaypoint[] = [
    { name: 'SP', coord: [0, 0], trackToNext: [[0, 0], [0.2, 0]] },
    { name: 'TP1', coord: [0.2, 0], trackToNext: [[0.2, 0], [0.2, 0.1], [0.05, 0.1]] },
    { name: 'TP2', coord: [0.05, 0.1], trackToNext: [[0.05, 0.1], [0.05, -0.1]] },
    { name: 'FP', coord: [0.05, -0.1] },
  ]
  const first = box('SP', [0, 0], [0.01, -0.0027, 0.2, 0.0027])
  const last = box('TP2', [0.05, 0.1], [0.0473, -0.1, 0.0527, 0.08])
  const startOf = (corridors: typeof first[], lng: number, lat: number, route = waypoints) =>
    matchPointsToCorridors([{ id: 'p', lng, lat }], corridors, route).p?.startName

  it('inside two corridors the nearer track wins, whatever their order', () => {
    for (const corridors of [[first, last], [last, first]]) {
      expect(startOf(corridors, 0.0501, 0.002)).toBe('TP2')
      expect(startOf(corridors, 0.052, 0.0001)).toBe('SP')
    }
  })

  it('a photo on a leg without a corridor that crosses a corridor belongs to that leg', () => {
    expect(startOf([first], 0.05, 0.002)).toBe('TP2')
    expect(startOf([first], 0.052, 0.0001)).toBe('SP')
  })

  it('at the turn the corridor that ends there keeps its photos', () => {
    // 200 m before TP1 and 100 m beside the track, with a turn back by 170°.
    const sharp: RouteWaypoint[] = [
      waypoints[0],
      { name: 'TP1', coord: [0.2, 0], trackToNext: [[0.2, 0], [0.1, 0.02]] },
      { name: 'FP', coord: [0.1, 0.02] },
    ]
    expect(distanceToPolylineM([0.195, 0.0009], sharp[1].trackToNext!))
      .toBeLessThan(distanceToPolylineM([0.195, 0.0009], sharp[0].trackToNext!))
    expect(startOf([first], 0.195, 0.0009, sharp)).toBe('SP')
  })

  it('without a drawn track the corridor is never overruled', () => {
    const straight = waypoints.map(({ name, coord }) => ({ name, coord }))
    expect(startOf([first], 0.05, 0.002, straight)).toBe('SP')
  })
})
