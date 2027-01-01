// A course that says itself which line is which leg (2026-12-30). `undeclared` is the same
// course for the guess from the shape of the lines, to show what the declaration changes.

import type { Feature, FeatureCollection, GeoJSON, LineString, Point } from 'geojson'
import { describe, expect, it, vi } from 'vitest'
import { buildContinuousTrack, buildCourseMatcher, calculateDistance, computeRoute, corridorConfig, creditsOf } from '../src'
import { declaredTracks, readDeclaration } from '../src/corridors/declaredCourse'
import { buildCourse } from './support/courseMatcher'
import { at, crossing, file, line, NAMES, ROUTE, waypoint, type XY } from './support/crossingCourse'
import { declared, leg, pointNamesFor, river, waypointsOf } from './support/declaredCourses'

const RALLY = corridorConfig('rally', false)
const PRECISION = corridorConfig('precision', false)
const featuresOf = (geojson: GeoJSON | null) => (geojson as FeatureCollection | null)?.features ?? []
const corridorNames = (geojson: GeoJSON | null) => featuresOf(geojson).map(f => f.properties?.segment as string)
const coordinatesOf = (f: Feature) => (f.geometry as LineString).coordinates as [number, number][]
const compute = (course: GeoJSON, rules = RALLY) => computeRoute(course, rules)
/** The same course without its declaration, as another program would draw it. */
const undeclared = (course: GeoJSON): GeoJSON => ({
  type: 'FeatureCollection',
  features: featuresOf(course).map(f => (f.properties && 'airqLeg' in f.properties ? { ...f, properties: {} } : f)),
})
const legsOf = (course: GeoJSON, rules = RALLY) => buildCourseMatcher(compute(course, rules).route, rules)
const expectTracks = (course: GeoJSON, legs: readonly XY[][]) => {
  const { waypoints } = legsOf(course)
  expect(waypoints.map(w => w.name)).toEqual(pointNamesFor(legs.length + 1))
  legs.forEach((points, i) => expect(waypoints[i].trackToNext).toEqual(points.map(at)))
}

describe('declared legs that the shape of the lines hides', () => {
  it('are used under 500 m, with a corridor behind a gate moved closer', () => {
    const legs: XY[][] = [[[0, 0], [8, 0]], [[8, 0], [8.24, 0]], [[8.24, 0], [16, 0]]] // the middle one is 444 m
    const course = declared(legs)
    const { route, warnings, declaration } = compute(course)
    expect(declaration).toBe('used')
    expectTracks(course, legs)
    expect(corridorNames(route.leftSegments)).toEqual(['5NM-after-SP→TP 1', '1NM-after-TP 1→TP 2', '1NM-after-TP 2→FP'])
    expect(warnings).toEqual([{ key: 'gateMoved', from: 'TP 1', to: 'TP 2', gate: 1, leg: '0.24', moved: '0.13' }])
    // Guessed, the leg does not exist: its line is a decoration.
    expect(corridorNames(compute(undeclared(course)).route.leftSegments)).not.toContain('1NM-after-TP 1→TP 2')
  })
  it('are used with three vertices, which would be a gate', () => {
    const legs: XY[][] = [[[0, 0], [8, 0]], [[8, 0], [8.7, 0.3], [9.4, 0]], [[9.4, 0], [16, 0]]]
    const course = declared(legs)
    expectTracks(course, legs)
    expect(corridorNames(compute(course).route.leftSegments)).toContain('1NM-after-TP 1→TP 2')
    expect(legsOf(undeclared(course)).waypoints[1].trackToNext).not.toEqual(legs[1].map(at))
  })
  it('can be too short for a gate at all, and that is said once', () => {
    const { route, warnings } = compute(declared([[[0, 0], [8, 0]], [[8, 0], [8.1, 0]], [[8.1, 0], [16, 0]]]))
    expect(warnings).toEqual([{ key: 'legTooShort', from: 'TP 1', to: 'TP 2', gate: 1 }])
    expect(corridorNames(route.leftSegments)).toHaveLength(2)
    expect(featuresOf(route.gates)).toHaveLength(2)
  })
  it('may share a stretch', () => {
    // TP 1 lies at the end of a valley: 6 NM in, and the same way back before it turns north.
    const legs: XY[][] = [[[0, 0], [2, 0], [8, 0]], [[8, 0], [2, 0], [2, 9]], [[2, 9], [12, 9]]]
    const course = declared(legs)
    expectTracks(course, legs)
    expect(corridorNames(compute(course).route.leftSegments)).toHaveLength(3)
  })
  it('are a track to build from although none of them would be one for the guess', () => {
    const course = declared([[[0, 0], [0.2, 0]], [[0.2, 0], [0.4, 0]]])
    expect(buildContinuousTrack(undeclared(course))).toEqual([])
    expect(buildContinuousTrack(course)).toEqual([[0, 0], [0.2, 0], [0.4, 0]].map(p => at(p as XY)))
    expect(compute(course).declaration).toBe('used')
  })
  it('decide where a course crosses itself, also through one point twice', () => {
    // TP 1 and TP 3 are the same place; the lines are stored in the opposite order.
    const legs: XY[][] = [[[0, 0], [8, 0]], [[8, 0], [12, 4]], [[12, 4], [8, 0]], [[8, 0], [8, -9]], [[8, -9], [4, 6]]]
    const { features } = declared(legs) as FeatureCollection
    const course: GeoJSON = { type: 'FeatureCollection', features: [...features].reverse() }
    // The points have to keep their order only as far as their names say it.
    expect(compute(course).declaration).toBe('used')
    expectTracks(course, legs)
    // Beside the last leg, 2 NM before it crosses the first one, and 1 NM after the crossing.
    const { match } = legsOf(course)
    const beside = (id: string, p: XY) => ({ id, lng: at(p)[0], lat: at(p)[1] })
    expect(match([beside('before', [6.15, -2]), beside('after', [5.35, 1])])).toMatchObject({ before: { startName: 'TP 4' }, after: { startName: 'TP 4' } })
  })
  it('give the photos beside a crossing to the leg that may hold them, like drawn ones', () => {
    const legs = ROUTE.slice(1).map((to, i): XY[] => [ROUTE[i], to])
    const course = crossing(legs.map((points, i) => leg(i, points, { scenic: i === 3 })))
    const { match, coveredLegs } = buildCourse(course)
    expect(coveredLegs.has(`${NAMES[3]}→${NAMES[4]}`)).toBe(false)
    expect(match([{ id: 'p', lng: at([2.05, 0.02])[0], lat: at([2.05, 0.02])[1] }]).p?.startName).toBe('TP 3')
  })
})

describe('a scenic leg', () => {
  const legs: XY[][] = [[[0, 0], [8, 0]], [[8, 0], [8, 6]], [[8, 6], [16, 6]]]
  it('has its gate but no corridor, and no warning about it', () => {
    const { route, warnings } = compute(declared(legs, [1]))
    expect(corridorNames(route.leftSegments)).toEqual(['5NM-after-SP→TP 1', '1NM-after-TP 2→FP'])
    expect(corridorNames(route.rightSegments)).toEqual(corridorNames(route.leftSegments))
    expect(featuresOf(route.gates)).toHaveLength(3)
    const [, gate] = featuresOf(route.gates).map(coordinatesOf)
    expect(calculateDistance([(gate[0][0] + gate[1][0]) / 2, (gate[0][1] + gate[1][1]) / 2], at([8, 1]))).toBeLessThan(5)
    expect(warnings).toEqual([])
  })
  it('still takes the photos beside it', () => {
    const { match } = legsOf(declared(legs, [1]))
    expect(match([{ id: 'p', lng: at([8.05, 3])[0], lat: at([8.05, 3])[1] }]).p?.startName).toBe('TP 1')
  })
  it('too short for a gate says only that', () => {
    const { warnings } = compute(declared([[[0, 0], [8, 0]], [[8, 0], [8.1, 0]], [[8.1, 0], [16, 0]]], [1]))
    expect(warnings).toEqual([{ key: 'noGate', from: 'TP 1', gate: 1 }])
  })
  it('is read from the text of a KML', () => {
    const course = file(...waypointsOf(legs), ...legs.map((points, i) => leg(` ${i} `, points, { scenic: i === 1 ? 'true' : 'false' })))
    expect(corridorNames(compute(course).route.leftSegments)).toHaveLength(2)
  })
})

describe('a leg along a river', () => {
  const water = river([8, 0], 6)
  const legs: XY[][] = [[[0, 0], [8, 0]], water, [[14, 0], [22, 0]]]
  /** Photos up to 200 m beside the river, behind its gate. */
  const beside = water.flatMap(([x, y], i) => (x < 9.5 || x > 13.8 ? [] : [-0.1, 0, 0.1].map((aside, k) =>
    ({ id: `${i} ${k}`, lng: at([x, y])[0], lat: at([x, y + aside])[1] }))))
  it.each([['scenic', [1]], ['with a corridor', []]])('keeps every photo when it is %s', (_name, scenic) => {
    const course = declared(legs, scenic)
    expectTracks(course, legs)
    const matches = legsOf(course).match(beside)
    expect(beside.length).toBeGreaterThan(100)
    expect(beside.filter(({ id }) => matches[id]?.startName !== 'TP 1')).toEqual([])
  })
  it('has a corridor from its gate to its end, never further from the river than its width', () => {
    const { route } = compute(declared(legs))
    for (const side of [route.leftSegments, route.rightSegments]) {
      const border = coordinatesOf(featuresOf(side)[1])
      const nearest = (c: [number, number]) => Math.min(...water.map(p => calculateDistance(c, at(p))))
      expect(border.length).toBeGreaterThan(300)
      expect(Math.max(...border.map(nearest))).toBeLessThan(301)
      expect(calculateDistance(border.at(-1)!, at(water.at(-1)!))).toBeCloseTo(300, 0)
    }
  })
  it('measures its gate along the river, not across the bends', () => {
    const { route } = compute(declared(legs))
    const [left, right] = coordinatesOf(featuresOf(route.gates)[1])
    const middle: [number, number] = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2]
    let alongM = 0
    let nearest = { distanceM: Infinity, alongM: 0 }
    water.map(at).forEach((place, i, all) => {
      if (i > 0) alongM += calculateDistance(all[i - 1], place)
      const distanceM = calculateDistance(place, middle)
      if (distanceM < nearest.distanceM) nearest = { distanceM, alongM }
    })
    expect(Math.abs(nearest.alongM - 1852)).toBeLessThan(40)
  })
})

describe('the waypoints of a declared course', () => {
  const legs: XY[][] = [[[0, 0], [8, 0]], [[8, 0], [8, 6]], [[8, 6], [16, 6]]]
  /** A gate line across the first leg, `x` NM from SP. */
  const gateAt = (x: number) => line([x, -0.5], [x, 0], [x, 0.5])
  it('are the ends of the legs, whatever gate line is near', () => {
    const course = file(...featuresOf(declared(legs)), gateAt(7.84)) // 300 m before TP 1
    const { route, warnings } = compute(course)
    expect(featuresOf(route.exactPoints).map(f => (f.geometry as Point).coordinates)).toEqual([[0, 0], [8, 0], [8, 6], [16, 6]].map(p => at(p as XY)))
    expect(warnings).toEqual([]) // not `noGateLine` either
    const guessed = featuresOf(compute(undeclared(course)).route.exactPoints)[1].geometry as Point
    expect(calculateDistance(guessed.coordinates as [number, number], at([8, 0]))).toBeGreaterThan(250)
  })
  it('start and end the tracks exactly, also in a file with rounded coordinates', () => {
    const rounded = declared(legs) as FeatureCollection
    const course: GeoJSON = { ...rounded, features: rounded.features.map(f => (f.geometry.type === 'LineString'
      ? { ...f, geometry: { ...f.geometry, coordinates: f.geometry.coordinates.map(([lng, lat]) => [Number(lng.toFixed(5)), Number(lat.toFixed(5)), 0]) } } : f)) }
    expect(compute(course).declaration).toBe('used')
    const { waypoints } = legsOf(course)
    waypoints.slice(1).forEach((to, i) => {
      expect(waypoints[i].trackToNext?.[0]).toEqual(waypoints[i].coord)
      expect(waypoints[i].trackToNext?.at(-1)).toEqual(to.coord)
    })
  })
  it('have their gates by the rules of the discipline', () => {
    const { route } = compute(declared(legs), PRECISION)
    expect(corridorNames(route.leftSegments)).toEqual(['0.5NM-after-SP→TP 1', '0.5NM-after-TP 1→TP 2', '0.5NM-after-TP 2→FP'])
    // On the right the corridor of precision ends at the track itself.
    expect(calculateDistance(coordinatesOf(featuresOf(route.rightSegments)[0]).at(-1)!, at([8, 0]))).toBeLessThan(0.01)
    expect(calculateDistance(coordinatesOf(featuresOf(route.leftSegments)[0]).at(-1)!, at([8, 0]))).toBeCloseTo(100, 0)
  })
  it('are stored as places without an altitude, so that nothing turns into null', () => {
    const { route } = compute(declared(legs))
    expect(JSON.parse(JSON.stringify(route))).toEqual(route)
  })
  it('still say which points of the file are no part of the course, and which number is missing', () => {
    const { warnings, route } = compute(file(waypoint('SP', [0, 0]), waypoint('TP 1', [8, 0]), waypoint('OT 2', [8, 3]), waypoint('TP 3', [8, 6]), waypoint('FP', [16, 6]),
      ...legs.map((points, i) => leg(i, points))))
    expect(warnings).toEqual([{ key: 'skippedPoint', from: 'TP 1', to: 'TP 3' }, { key: 'unrecognised', count: 1, names: '"OT 2"' }])
    expect(corridorNames(route.leftSegments)).toHaveLength(3)
  })
  it('are not enough without a turning point', () => {
    const { route, warnings, declaration } = compute(declared([[[0, 0], [8, 0]]]))
    expect([declaration, route.leftSegments, warnings]).toEqual(['used', null, [{ key: 'noPoints' }]])
  })
})

describe('a corridor', () => {
  it('has no spike where the line repeats a vertex or the gate falls on one', () => {
    const [clean, repeated] = [[[8, 0], [9, 0], [10, 0], [14, 0]], [[8, 0], [9, 0], [10, 0], [10, 0], [10.0001, 0.0001], [14, 0]]] as XY[][]
    const borderOf = (middle: XY[]) => coordinatesOf(featuresOf(compute(declared([[[0, 0], [8, 0]], middle, [[14, 0], [22, 0]]])).route.leftSegments)[1])
    for (const middle of [clean, repeated]) {
      const lats = borderOf(middle).map(([, lat]) => (lat - 50) * 111_195)
      expect(Math.max(...lats) - Math.min(...lats)).toBeLessThan(5)
      expect(Math.min(...borderOf(middle).slice(1).map((c, i) => calculateDistance(borderOf(middle)[i], c)))).toBeGreaterThan(1)
    }
  })
})

describe('a declaration that does not fit the points', () => {
  const legs: XY[][] = [[[0, 0], [8, 0]], [[8, 0], [8, 6]], [[8, 6], [16, 6]]]
  const points = waypointsOf(legs)
  const all = legs.map((p, i) => leg(i, p))
  const moved = (p: XY) => [points[0], waypoint('TP 1', p), ...points.slice(2)]
  const NM_PER_M = 1 / 1852
  const area: Feature = { type: 'Feature', properties: { airqLeg: '0' }, geometry: { type: 'Polygon', coordinates: [[at([1, 1]), at([2, 1]), at([2, 2]), at([1, 1])]] } }
  it.each<[string, Feature[]]>([
    ['a leg is missing', [...points, all[0], all[2]]],
    ['a leg is there twice', [...points, ...all, all[1]]],
    ['a number is not one', [...points, all[0], all[1], leg('x', legs[2])]],
    ['two legs changed their numbers', [...points, all[0], leg(2, legs[1]), leg(1, legs[2])]],
    ['a leg begins elsewhere', [...points, all[0], leg(1, [[8.1, 0], [8, 6]]), all[2]]],
    ['a leg ends elsewhere', [...points, all[0], leg(1, [[8, 0], [8, 5.9]]), all[2]]],
    ['a leg is drawn backwards', [...points, all[0], leg(1, [...legs[1]].reverse()), all[2]]],
    ['a point was moved 2 m away', [...moved([8, 2 * NM_PER_M]), ...all]],
    ['a point was added', [...points, waypoint('TP 3', [12, 6]), ...all]],
    ['the start has another name', [waypoint('Start', [0, 0]), ...points.slice(1), ...all]],
    ['a leg is something else than a line', [...points, area, all[1], all[2]]],
    ['only something else than a line declares anything', [...points, area, ...legs.map(p => line(...p))]],
  ])('is not used when %s', (_name, features) => {
    const course = file(...features)
    const { declaration, warnings, route } = compute(course)
    expect(declaration).toBe('wrong')
    expect(warnings[0]).toEqual({ key: 'wrongLegs' })
    // Everything else is exactly what the same file gives without the declaration.
    const guessed = compute(undeclared(course))
    expect(guessed.declaration).toBe('none')
    expect(warnings.slice(1)).toEqual(guessed.warnings)
    expect({ ...route, geojson: null }).toEqual({ ...guessed.route, geojson: null })
    expect(buildCourseMatcher(route, RALLY).waypoints).toEqual(buildCourseMatcher(guessed.route, RALLY).waypoints)
  })
  it('is not used when a place in a line cannot be read, and the check of the track finds it', () => {
    const course = file(...points, all[0], { ...all[1], geometry: { type: 'LineString', coordinates: [at([8, 0]), [NaN, 50], at([8, 6])] } }, all[2])
    expect(readDeclaration(course).state).toBe('wrong')
    expect(buildContinuousTrack(course).some(([lng]) => Number.isNaN(lng))).toBe(true)
    // As with any other damaged file; the import refuses it before.
    expect(() => compute(course)).toThrow()
  })
  it('is still used when a point is off by less than a metre', () => {
    expect(compute(file(...moved([8, 0.9 * NM_PER_M]), ...all)).declaration).toBe('used')
  })
  it('gives no tracks to waypoints of an older version, which lie elsewhere', () => {
    const course = file(...points, ...all)
    const places = ([[0, 0], [8, 0], [8, 6], [16, 6]] as XY[]).map(p => ({ coord: at(p) }))
    expect(declaredTracks(course, places)).toEqual(legs.map(p => p.map(at)))
    expect(declaredTracks(course, places.map((p, i) => (i === 1 ? { coord: at([7.9, 0]) } : p)))).toBeNull()
    expect(declaredTracks(course, places.slice(1))).toBeNull()
  })
})

describe('the credits of a course', () => {
  const [OSM, OTHER] = ['© OpenStreetMap contributors', '© Someone']
  const legs = [leg(0, [[0, 0], [8, 0]], { source: OSM }), leg(1, [[8, 0], [8, 6]]), leg(2, [[8, 6], [16, 6]], { source: OSM }), leg(3, [[16, 6], [16, 0]], { source: OTHER })]
  it('are each there once, also when the declaration does not count', () => {
    expect(creditsOf(file(...legs))).toEqual([OSM, OTHER])
  })
  it('are none for a file without any, and for no course', () => {
    expect([creditsOf(file(line([0, 0], [8, 0]))), creditsOf(null), creditsOf(undefined)]).toEqual([[], [], []])
  })
  it('survive the computation, which stores the course as it is', () => {
    expect(creditsOf(compute(file(...legs, line([0, 0], [8, 0]), waypoint('SP', [0, 0]), waypoint('FP', [16, 0]))).route.geojson)).toEqual([OSM, OTHER])
  })
})

// Found by a review on 2026-12-31: such a course came through the check of a project file, and
// the page ended when its map was opened, because the credits are read while it is drawn.
it('a stored course with a damaged place in a leg keeps its points and credits', () => {
  const legs: XY[][] = [[[0, 0], [8, 0]], [[8, 0], [8, 6]], [[8, 6], [16, 6]]]
  const course = file(...waypointsOf(legs), ...legs.map((points, i) => leg(i, points, { source: 'credit' })))
  const { route } = compute(course)
  const damaged = structuredClone(route.geojson) as FeatureCollection
  coordinatesOf(damaged.features.find(f => f.geometry.type === 'LineString')!).splice(1, 0, null as unknown as [number, number])
  expect(creditsOf(damaged)).toEqual(['credit'])
  expect(readDeclaration(damaged)).toEqual({ state: 'wrong' })
  const complaint = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(buildCourseMatcher({ ...route, geojson: damaged }, RALLY).waypoints.map(w => w.name)).toEqual(['SP', 'TP 1', 'TP 2', 'FP'])
  complaint.mockRestore()
})
