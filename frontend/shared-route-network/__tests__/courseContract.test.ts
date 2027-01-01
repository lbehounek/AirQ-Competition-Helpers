// @vitest-environment jsdom
// A drawing between two computations of shared-route-core, on the real course files. That
// package is imported by path and only here: it depends on this one, not the other way round.
// The browser is needed for reading the KML alone.

import type { Feature, FeatureCollection, GeoJSON, Position } from 'geojson'
import { describe, expect, it } from 'vitest'
import { fixture, readCourseFile } from '../../shared-route-core/__tests__/support/courseMatcher'
import { buildCourseMatcher, computeRoute, corridorConfig } from '../../shared-route-core/src/index'
import { findNamedPoints } from '../../shared-route-core/src/corridors/preciseCorridor'
import { isTpGatePerpendicular } from '../../shared-route-core/src/corridors/segments'
import {
  chooseWay, courseChecksum, declaredCourse, declaredLegs, drawingFromCourse, drawingToGeojson, insertPoint, isCoursePointName, isReadFromCourse, isSameCourse,
  keepAllStraight, LEG_PROPERTY, movePoint, OSM_CREDIT, pointNames, removePoint, setScenic, settled, type CourseDrawing, type LngLat,
} from '../src/index.ts'
import { along, bent } from './support/drawings.ts'

const RULES = corridorConfig('rally', false)
/** Everything `drawingFromCourse` needs, made as the application makes it. */
function compute(course: GeoJSON) {
  const { route, warnings } = computeRoute(course, RULES)
  const { waypoints, coveredLegs } = buildCourseMatcher(route, RULES)
  return { geojson: route.geojson!, waypoints, warnings, coveredLegs }
}
const FILES = ['RED.kml', 'RED_SC.kml', 'MZB_2026_RED.kml', 'RF_RED.kml', 'RF_2_RED.kml']
const COURSES = Object.fromEntries(FILES.map((file) => {
  const course = compute(readCourseFile(fixture(file)))
  return [file, { ...course, drawing: drawingFromCourse(course)! }]
}))
const features = (geojson: GeoJSON) => (geojson as FeatureCollection).features
const lineCount = (geojson: GeoJSON, test: (line: Position[], feature: Feature) => boolean) =>
  features(geojson).filter((feature) => feature.geometry.type === 'LineString' && test(feature.geometry.coordinates, feature)).length
const isGate = (line: Position[]) => isTpGatePerpendicular(line as [number, number][])
const gates = (geojson: GeoJSON) => lineCount(geojson, (line, { properties }) => isGate(line) && !(LEG_PROPERTY.order in (properties ?? {})))
const pointsNamed = (geojson: GeoJSON, pattern: RegExp) => features(geojson).filter((f) => f.geometry.type === 'Point' && pattern.test(f.properties?.name)).map((f) => f.properties?.name)
const apply = (drawing: CourseDrawing, file: string) => {
  const ready = settled(keepAllStraight(drawing))
  if (!ready) throw new Error('not settled')
  return drawingToGeojson(ready, { geojson: COURSES[file].geojson, drawing: COURSES[file].drawing })
}

describe.each(FILES)('%s opened for drawing', (file) => {
  const { drawing, waypoints, warnings, geojson } = COURSES[file]
  /** Gates that do not cross the track today, so their waypoint is 15 m beside them (CP 9 of RF_RED). */
  const uselessGates = warnings.filter(({ key }) => key === 'noGateLine').length

  it('has its points and names, and a track for every leg', () => {
    expect(pointNames(drawing)).toEqual(waypoints.map(({ name }) => name))
    expect(drawing.points.map(({ at }) => at)).toEqual(waypoints.map(({ coord }) => coord))
    expect(drawing.legs.map(({ along: what, state }) => `${what} ${state}`)).toEqual(drawing.legs.map(() => 'own done'))
    expect(drawing.course).toBe(courseChecksum(JSON.parse(JSON.stringify(geojson))))
  })
  it('is scenic exactly where the author left the line open', () => {
    const open = warnings.flatMap((warning) => (warning.key === 'dashed' || warning.key === 'interrupted' ? [`${warning.from}→${warning.to}`] : []))
    const names = pointNames(drawing)
    expect(drawing.legs.flatMap(({ scenic }, i) => (scenic ? [`${names[i]}→${names[i + 1]}`] : []))).toEqual(open)
  })
  it('gives the same ids every time', () => { expect(drawingFromCourse(COURSES[file])).toEqual(drawing) })
  // 2026-12-31: rules set for the course of a file made it look like one drawn in the application.
  it('is told from a course made from a drawing, also when nothing of it was changed', () => {
    expect(isReadFromCourse({ ...drawing, rules: { kind: 'fai', discipline: 'rally' } })).toBe(true)
    expect(isReadFromCourse({ ...drawing, course: courseChecksum(apply(drawing, file).geojson) })).toBe(false)
  })
  it('becomes a course with the same waypoints, gates and other points', () => {
    const { geojson: now, leftOutLines } = apply(drawing, file)
    expect(gates(now)).toBe(gates(geojson) - uselessGates)
    expect(pointsNamed(now, /^SC/)).toEqual(pointsNamed(geojson, /^SC/))
    expect(declaredCourse(now, drawing.legs.length)?.map(({ line }) => line)).toEqual(drawing.legs.map(({ line }) => line))
    const again = compute(now).waypoints
    expect(again.map(({ name }) => name)).toEqual(waypoints.map(({ name }) => name))
    again.forEach(({ coord }, i) => coord.forEach((value, k) => { expect(value).toBeCloseTo(waypoints[i].coord[k], 6) }))
    // Two arrows drawn in every one of these files; not the legs, however many dashes they are.
    expect(leftOutLines).toBe(2)
  })
  it('loses only the gate of a point that moved', () => {
    const { id, at } = drawing.points[2]
    const { geojson: now } = apply(movePoint(drawing, id, [at[0] + 0.0004, at[1] + 0.0002]), file)
    expect(gates(now)).toBe(gates(geojson) - uselessGates - 1)
    expect(pointsNamed(now, /^SC/)).toEqual(pointsNamed(geojson, /^SC/))
  })
})

describe('a drawing of a course from a file', () => {
  const at = (lng: number, lat: number): LngLat => [lng, lat]
  const waypoint = (name: string, lng: number, lat: number, trackToNext?: LngLat[]) => ({ name, coord: at(lng, lat), ...(trackToNext && { trackToNext }) })
  const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }
  it('has a lost leg where the file has no track', () => {
    const waypoints = [waypoint('SP', 15, 50, [at(15, 50), at(15.1, 50.03), at(15.2, 50)]), waypoint('CP 1', 15.2, 50), waypoint('FP', 15.4, 49.9)]
    const drawing = drawingFromCourse({ geojson: EMPTY, waypoints, warnings: [{ key: 'interrupted', from: 'CP 1', to: 'FP' }] })
    expect(drawing?.legs[1]).toEqual({ along: 'own', state: 'lost', scenic: false, line: [at(15.2, 50), at(15.4, 49.9)] })
  })
  it.each(['dashed', 'interrupted'])('is scenic where the file is %s, and only there', (key) => {
    const track = [at(15, 50), at(15.1, 50.03), at(15.2, 50)]
    const waypoints = [waypoint('SP', 15, 50, track), waypoint('CP 1', 15.2, 50, [at(15.2, 50), at(15.4, 49.9)]), waypoint('FP', 15.4, 49.9)]
    expect(drawingFromCourse({ geojson: EMPTY, waypoints, warnings: [{ key, from: 'SP', to: 'CP 1' }] })?.legs.map(({ scenic }) => scenic)).toEqual([true, false])
  })
  it('stays with a corridor when it is only too short for one today', () => {
    const waypoints = [waypoint('SP', 15, 50, [at(15, 50), at(15.001, 50)]), waypoint('FP', 15.001, 50)]
    expect(drawingFromCourse({ geojson: EMPTY, waypoints, warnings: [{ key: 'legTooShort', from: 'SP', to: 'FP' }] })?.legs[0].scenic).toBe(false)
  })
  it('cannot be made without a start or a second point', () => {
    for (const waypoints of [[], [waypoint('SP', 15, 50)], [waypoint('TP 1', 15, 50), waypoint('FP', 15.2, 50)]]) {
      expect(drawingFromCourse({ geojson: EMPTY, waypoints, warnings: [] })).toBeNull()
    }
  })
  it('of another course shares no id', () => {
    const ids = new Set(COURSES['RED.kml'].drawing.points.map(({ id }) => id))
    expect(COURSES['RF_2_RED.kml'].drawing.points.filter(({ id }) => ids.has(id))).toEqual([])
  })
})

describe('a course from a drawing', () => {
  const RED = COURSES['RED.kml']
  it('renumbers, keeps the credit and the scenic legs, and reads back the same', () => {
    let drawing = insertPoint(RED.drawing, 2, { id: 'new', at: [13.66, 50.29] })
    drawing = chooseWay(drawing, 4, { along: 'water', points: bent(drawing, 4) }, '2026-12')
    drawing = setScenic(along(drawing, 5, 'rail'), 5, false)
    const { geojson } = apply(drawing, 'RED.kml')
    expect(findNamedPoints(geojson).tps.map(({ name }) => name)).toEqual(['TP 1', 'TP 2', 'TP 3', 'TP 4', 'TP 5', 'TP 6'])
    expect(declaredLegs(geojson).map(({ order, scenic, source }) => [order, scenic, source])).toEqual([
      [0, false, null], [1, false, null], [2, false, null], [3, false, null], [4, true, OSM_CREDIT], [5, false, OSM_CREDIT], [6, false, null],
    ])
    // What the computation says about it when it uses the declaration.
    const names = pointNames(drawing)
    const waypoints = drawing.points.map(({ at: coord }, i) => ({ name: names[i], coord, trackToNext: declaredCourse(geojson, 7)?.[i]?.line }))
    const back = drawingFromCourse({ geojson, waypoints, warnings: [] })!
    expect(back.legs.map(({ scenic, line }) => [scenic, line])).toEqual(drawing.legs.map(({ scenic, line }) => [scenic, line]))
    expect(isSameCourse({ ...back, points: drawing.points }, keepAllStraight(drawing))).toBe(true)
  })
  it('drops the gates of removed points and carries over areas, notes and gates in one placemark', () => {
    const gateOf = (i: number) => features(RED.geojson).filter((f) => f.geometry.type === 'LineString' && isGate(f.geometry.coordinates))[i].geometry
    const area: Feature = { type: 'Feature', properties: { name: 'Zákaz' }, geometry: { type: 'Polygon', coordinates: [[[14, 50], [14.1, 50], [14, 50.1], [14, 50]]] } }
    const border: Position[] = [[13.2, 49.8], [13.3, 49.7], [13.9, 49.71]]
    // From one leg to the next: both ends lie on the course, the line does not.
    const shortcut: Position[] = [0, 1].map((i) => { const [[ax, ay], [bx, by]] = RED.drawing.legs[i].line; return [(ax + bx) / 2, (ay + by) / 2] })
    const more: Feature[] = [
      area,
      { type: 'Feature', properties: { name: 'OT 4' }, geometry: { type: 'Point', coordinates: [13.7, 50.02] } },
      { type: 'Feature', properties: { name: 'mix' }, geometry: { type: 'GeometryCollection', geometries: [gateOf(1), { type: 'LineString', coordinates: border }] } },
      { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: [border, shortcut] } },
    ]
    const geojson: FeatureCollection = { type: 'FeatureCollection', features: [...features(RED.geojson), ...more] }
    const { geojson: now, leftOutLines } = drawingToGeojson(settled(removePoint(RED.drawing, RED.drawing.points[3].id))!, { geojson, drawing: RED.drawing })
    expect(leftOutLines).toBe(2 + 3) // the arrows of the file, the border twice, the shortcut
    expect(gates(now)).toBe(6)
    expect(features(now)).toContain(area)
    expect(pointsNamed(now, /^OT/)).toEqual(['OT 4'])
    expect(features(now).find(({ properties }) => properties?.name === 'mix')?.geometry).toEqual({ type: 'GeometryCollection', geometries: [gateOf(1)] })
  })
  it('that replaces a drawn one leaves none of its legs behind', () => {
    const first = apply(RED.drawing, 'RED.kml').geojson
    const { geojson, leftOutLines } = drawingToGeojson(settled(RED.drawing)!, { geojson: first, drawing: RED.drawing })
    expect([geojson, leftOutLines]).toEqual([first, 0])
  })
})

describe('declared legs', () => {
  const leg = (properties: Record<string, unknown>): Feature => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: [[15, 50, 0], [15.1, 50.2, 0]] } })
  const course = (...legs: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features: legs })
  it('are read from the text a KML makes of them', () => {
    expect(declaredLegs(course(leg({ airqLeg: ' 1 ', airqScenic: 'true', airqSource: OSM_CREDIT }), leg({ airqLeg: 0, airqScenic: 'false' })))).toEqual([
      { order: 1, scenic: true, source: OSM_CREDIT, line: [[15, 50], [15.1, 50.2]] }, { order: 0, scenic: false, source: null, line: [[15, 50], [15.1, 50.2]] },
    ])
    expect(declaredCourse(course(leg({ airqLeg: '1' }), leg({ airqLeg: '0' })), 2)?.map(({ order }) => order)).toEqual([0, 1])
  })
  it.each([
    ['one is missing', ['0', '2']], ['one is there twice', ['0', '1', '1']], ['there is one more', ['0', '1', '2', '3']], ['one is no number', ['0', '1', 'x']], ['a number is not whole', ['0', '1', '1.5']],
  ])('are no course when %s', (_name, orders) => { expect(declaredCourse(course(...orders.map((airqLeg) => leg({ airqLeg }))), 3)).toBeNull() })
  it('are none in an ordinary file, and a wrong one is still seen', () => {
    expect(declaredLegs(COURSES['RED.kml'].geojson)).toEqual([])
    expect(declaredLegs(course(leg({ airqLeg: 'x' }))).map(({ order }) => order)).toEqual([null])
    expect(declaredCourse(course(), 0)).toBeNull()
  })
  // Found by a review on 2026-12-31: `null` in place of a point passed every check of a project
  // file, and reading it for the credits ended the page while the map was drawn.
  it.each([
    ['null', [[14, 50], null, [15, 50]]], ['text', [[14, 50], ['a', 'b'], [15, 50]]], ['nothing', null], ['an object', { 0: [14, 50] }],
  ])('a leg with %s in place of its points is no leg, but keeps its credit', (_what, coordinates) => {
    const damaged = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { airqLeg: 0, airqSource: OSM_CREDIT }, geometry: { type: 'LineString', coordinates } }] } as unknown as GeoJSON
    expect(declaredLegs(damaged)).toMatchObject([{ order: null, source: OSM_CREDIT }])
    expect(declaredLegs(damaged)[0].line.flat().every(Number.isFinite)).toBe(true)
    expect(declaredCourse(damaged, 1)).toBeNull()
  })
})

it('names of course points are read as the computation reads them', () => {
  const names = ['SP', 'FP', ' TP1 ', 'cp_15', 'TP-3', 'TP 6 (scenic)', 'CP 1 A', 'SC 01', 'OT 4', 'TP 4a', 'TP_4_b', 'Tperice', 'sp', 'TP', 'CP  2', 'TP 4.5']
  const taken = names.filter((name) => {
    const { sp, fp, tps } = findNamedPoints({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: [15, 50] } })
    return Boolean(sp ?? fp ?? tps[0])
  })
  expect(names.filter((name) => isCoursePointName(name.trim()))).toEqual(taken)
})
