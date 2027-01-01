// The real course files opened for drawing, changed and computed again (2026-12-30). What
// nobody touched has to stay: photos are placed by it and sheets may be printed.

import type { FeatureCollection, GeoJSON, LineString } from 'geojson'
import { describe, expect, it } from 'vitest'
import { insertPoint, keepAllStraight, movePoint, pointNames, type LngLat } from '@airq/shared-route-network'
import { calculateDistance, corridorConfig } from '../src'
import { distanceToPolylineM } from '../src/corridors/polylineDistance'
import { fixture, readCourseFile } from './support/courseMatcher'
import { alongLine, applied, opened, type Applied } from './support/drawnCourses'

type LonLat = [number, number]
const FILES = ['RED.kml', 'RED_SC.kml', 'MZB_2026_RED.kml', 'RF_RED.kml', 'RF_2_RED.kml']
const COURSES = Object.fromEntries(FILES.map(file => [file, opened(readCourseFile(fixture(file)))]))
const distance = (a: LngLat, b: LngLat) => calculateDistance([a[0], a[1]], [b[0], b[1]])

/** Both borders of every corridor by "from→to", without the distance in the name. */
const corridors = ({ route }: Applied) => {
  const sides = (collection: GeoJSON | null) => (collection as FeatureCollection | null)?.features ?? []
  const legOf = (name: string) => name.slice(name.indexOf('after-') + 6)
  return new Map(sides(route.leftSegments).map((left, i) =>
    [legOf(left.properties?.segment), [left, sides(route.rightSegments)[i]].map(f => (f.geometry as LineString).coordinates as LonLat[])]))
}
/** Photos beside each leg, four of them well inside it. */
const beside = ({ matcher }: Applied) => matcher.waypoints.flatMap(({ trackToNext }, leg) => {
  if (!trackToNext) return []
  const length = trackToNext.slice(1).reduce((sum, place, i) => sum + distance(trackToNext[i], place), 0)
  return [0.3, 0.5, 0.7, 0.9].map(part => {
    const [lng, lat] = alongLine(trackToNext, length * part, distance)
    return { id: `${leg} ${part}`, leg, lng: lng + 0.001, lat: lat + 0.0008 }
  })
})
/** The farthest place of one line from the other. */
const apart = (a: LonLat[], b: LonLat[]) => Math.max(...a.map(p => distanceToPolylineM(p, b)), ...b.map(p => distanceToPolylineM(p, a)))

describe.each(FILES)('%s applied without a change', file => {
  const before = COURSES[file]
  const after = applied(before.drawing, before)
  it('uses its declaration, in the same places', () => {
    expect([before.declaration, after.declaration]).toEqual(['none', 'used'])
    expect(after.matcher.waypoints.map(w => [w.name, w.coord])).toEqual(before.matcher.waypoints.map(w => [w.name, w.coord]))
    expect(after.matcher.waypoints.map(w => w.trackToNext)).toEqual([...before.drawing.legs.map(l => l.line), undefined])
  })
  it('has the same corridors and none new', () => {
    const [old, now] = [corridors(before), corridors(after)]
    expect([...now.keys()]).toEqual([...old.keys()])
    for (const [leg, sides] of old) sides.forEach((side, i) => {
      // In RF_RED the gate of CP 9 was measured from a vertex 37 m away.
      expect(apart(side, now.get(leg)![i]), leg).toBeLessThan(file === 'RF_RED.kml' && leg.startsWith('CP 9→') ? 40 : 1)
    })
  })
  it('gives every photo to the same leg', () => {
    const photos = beside(before)
    expect(after.matcher.match(photos)).toEqual(before.matcher.match(photos))
  })
  it('says nothing about lines and gates', () => { expect(after.warnings).toEqual([]) })
  it.each([corridorConfig('rally', true), corridorConfig('precision', false)])('is the same under other rules', rules => {
    const old = opened(readCourseFile(fixture(file)), rules)
    const now = applied(old.drawing, old, rules)
    expect([now.declaration, [...corridors(now).keys()]]).toEqual(['used', [...corridors(old).keys()]])
  })
})

describe.each(FILES)('%s with one point moved', file => {
  const start = COURSES[file]
  const before = applied(start.drawing, start)
  const moved = 2
  const { id, at: [lng, lat] } = start.drawing.points[moved]
  const after = applied(keepAllStraight(movePoint(start.drawing, id, [lng + 0.01, lat + 0.005])), start)
  const names = pointNames(start.drawing)
  const isTouched = (leg: number) => leg === moved - 1 || leg === moved
  it('keeps every other leg to the last digit, and its photos', () => {
    expect(after.declaration).toBe('used')
    const [old, now] = [corridors(before), corridors(after)]
    before.drawing.legs.forEach(({ line }, leg) => {
      if (isTouched(leg)) return
      const name = `${names[leg]}→${names[leg + 1]}`
      expect(now.get(name), name).toEqual(old.get(name))
      expect(after.matcher.waypoints[leg].trackToNext).toEqual(line)
    })
    const photos = beside(before).filter(({ leg }) => !isTouched(leg))
    expect(photos.length).toBeGreaterThan(8)
    expect(after.matcher.match(photos)).toEqual(before.matcher.match(photos))
  })
  it('has the point exactly where it was put', () => {
    expect(after.matcher.waypoints[moved].coord).toEqual([lng + 0.01, lat + 0.005])
  })
})

// Guessed, the new point was pulled to the gate line of the point 300 m before it.
describe.each(['RED.kml', 'RED_SC.kml', 'RF_RED.kml'])('%s with a point put in 300 m after another', file => {
  const start = COURSES[file]
  it.each([1, 2, 4])('has it there, behind point %i', index => {
    const place = alongLine(start.drawing.legs[index].line, 300, distance)
    const drawing = insertPoint(start.drawing, index + 1, { id: 'new', at: place })
    const after = applied(drawing, start)
    const { waypoints } = after.matcher
    expect(after.declaration).toBe('used')
    expect(waypoints.map(w => w.name)).toEqual(pointNames(drawing))
    expect(waypoints.map(w => w.coord)).toEqual(drawing.points.map(p => p.at))
    expect(distance(waypoints[index].coord, waypoints[index + 1].coord)).toBeCloseTo(300, 0)
    expect(waypoints.slice(0, -1).map(w => w.trackToNext)).toEqual(drawing.legs.map(l => l.line))
    // The 300 m leave room for a gate 100 m behind the point.
    expect(after.warnings.filter(w => w.key === 'gateMoved')).toEqual([
      { key: 'gateMoved', from: waypoints[index].name, to: waypoints[index + 1].name, gate: 1, leg: '0.16', moved: '0.05' },
    ])
  })
})

it('a course read from a KML, where every value is text and places have an altitude, is the same', () => {
  const start = COURSES['MZB_2026_RED.kml']
  const after = applied(start.drawing, start)
  const text: GeoJSON = {
    type: 'FeatureCollection',
    features: (after.route.geojson as FeatureCollection).features.map(f => ({
      ...f,
      properties: Object.fromEntries(Object.entries(f.properties ?? {}).map(([key, value]) => [key, String(value)])),
      ...(f.geometry.type === 'LineString' && { geometry: { ...f.geometry, coordinates: f.geometry.coordinates.map(([lng, lat]) => [lng, lat, 0]) } }),
    })),
  }
  const again = opened(text)
  expect(again.declaration).toBe('used')
  expect({ ...again.route, geojson: null }).toEqual({ ...after.route, geojson: null })
  expect(again.matcher.waypoints).toEqual(after.matcher.waypoints)
  // The legs without a corridor are still scenic, although no warning says so.
  expect(again.drawing.legs.map(l => l.scenic)).toEqual(start.drawing.legs.map(l => l.scenic))
  expect(again.drawing.legs.some(l => l.scenic)).toBe(true)
})
