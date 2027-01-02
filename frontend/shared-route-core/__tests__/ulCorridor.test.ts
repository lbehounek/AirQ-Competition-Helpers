// Ultralight flying by the rules of LAA ČR: where photos may lie, the numbers of the answer
// sheet and the words for the points. Each test names the article it is about.
import { describe, expect, it } from 'vitest'
import type { Feature, FeatureCollection, LineString } from 'geojson'
import { LAA } from '@airq/shared-route-network'
import { calculateDistance, computeRoute, buildCourseMatcher, corridorConfig, distancesIn, filedWaypointIndex, isBesideLeg, type ComputedRoute, type CourseWarning } from '../src'
import { declared } from './support/declaredCourses'
import { fixture, readCourseFile } from './support/courseMatcher'

const UL = corridorConfig('ul', false)
const KM = 1000 / 111_194.93 // degrees of latitude in a kilometre
type Place = [number, number]
const north = (km: number, east = 0): Place => [15 + (east * KM) / Math.cos((50 * Math.PI) / 180), 50 + km * KM]

/** A course as a file has it: one line and the named points. `names` as their author wrote them. */
const file = (line: readonly Place[], points: ReadonlyArray<readonly [string, Place]>): FeatureCollection => ({
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [...line] } },
    ...points.map(([name, coordinates]): Feature => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates } })),
  ],
})
const LINE = [north(0), north(10), north(20), north(30)]
const COURSE = file(LINE, [['SP', north(0)], ['TP 1', north(10)], ['TP 2', north(20)], ['FP', north(30)]])

const compute = (course: FeatureCollection, rules = UL) => computeRoute(course, rules)
const sides = (route: ComputedRoute) => (route.leftSegments as FeatureCollection<LineString>).features
/** Kilometres north of the first point where the corridor with this name begins. */
const startKm = (route: ComputedRoute, name: string) =>
  (sides(route).find(({ properties }) => properties?.segment === name)!.geometry.coordinates[0][1] - 50) / KM
const keys = (warnings: readonly CourseWarning[]) => warnings.map(({ key }) => key)

describe('where photos may lie (LAA art. 2.8.7(a), (b))', () => {
  it('200 m to both sides, from 2 km after a turning point, in the numbers the checks use', () => {
    expect(UL).toMatchObject({ unit: 'km', tpAfter: LAA.afterPointM / 1000, leftDistanceM: LAA.besideMaxM, rightDistanceM: LAA.besideMaxM })
    const { route } = compute(COURSE)
    expect(sides(route).map(({ properties }) => properties?.segment)).toEqual(['0km-after-SP→TP 1', '2km-after-TP 1→TP 2', '2km-after-TP 2→FP'])
    expect(startKm(route, '2km-after-TP 1→TP 2')).toBeCloseTo(12, 2)
    const [left, right] = [route.leftSegments, route.rightSegments].map((side) => (side as FeatureCollection<LineString>).features[1].geometry.coordinates[0] as Place)
    expect(calculateDistance(left, right)).toBeCloseTo(400, 0)
  })

  it('right behind the start: the first corridor and its gate begin in the start itself (owner, 2027-01-02)', () => {
    const { route, warnings } = compute(COURSE)
    expect(startKm(route, '0km-after-SP→TP 1')).toBeCloseTo(0, 5)
    const gate = (route.gates as FeatureCollection<LineString>).features[0].geometry.coordinates as Place[]
    expect(gate.map(([, lat]) => (lat - 50) / KM).every((km) => Math.abs(km) < 0.001)).toBe(true)
    expect(calculateDistance(gate[0], gate[1])).toBeCloseTo(400, 0)
    expect(keys(warnings)).not.toContain('gateMoved')
  })

  it('in the start also when the line of the file begins before it and has no vertex there', () => {
    // The vertex nearest to SP is 2 km before it; measured from there, the corridor would
    // take in a place where nobody may look for photos (art. 2.10.2(a)).
    const early = file([north(-2), north(10), north(20), north(30)], [['SP', north(0)], ['TP 1', north(10)], ['TP 2', north(20)], ['FP', north(30)]])
    expect(startKm(compute(early).route, '0km-after-SP→TP 1')).toBeCloseTo(0, 3)
  })

  it('a first leg shorter than any gate still has its corridor, and nothing says it was moved', () => {
    const short = file([north(0), north(0.15), north(10)], [['SP', north(0)], ['TP 1', north(0.15)], ['FP', north(10)]])
    const { route, warnings } = compute(short)
    expect(sides(route).map(({ properties }) => properties?.segment)).toContain('0km-after-SP→TP 1')
    expect(keys(warnings).filter((key) => ['gateMoved', 'legTooShort', 'noGate'].includes(key))).toEqual([])
  })

  it('a leg of 1.9 km after a turning point has its gate moved, said in km', () => {
    const short = file([north(0), north(10), north(11.9), north(20)], [['SP', north(0)], ['TP 1', north(10)], ['TP 2', north(11.9)], ['FP', north(20)]])
    expect(compute(short).warnings).toContainEqual({ key: 'gateMoved', from: 'TP 1', to: 'TP 2', gate: 2, leg: '1.90', moved: '1.70', unit: 'km' })
  })

  it('the files of real courses get a corridor from the start, and nothing else moves', () => {
    for (const name of ['RED.kml', 'MZB_2026_RED.kml', 'RF_RED.kml']) {
      const { route } = compute(readCourseFile(fixture(name)) as FeatureCollection)
      const first = sides(route).find(({ properties }) => String(properties?.segment).startsWith('0km-after-SP'))
      const start = (route.exactPoints as FeatureCollection).features.find(({ properties }) => properties?.name === 'SP')!
      if (!first) continue // its first leg is dashed
      expect(calculateDistance(first.geometry.coordinates[0] as Place, (start.geometry as { coordinates: number[] }).coordinates as Place), name).toBeCloseTo(200, 0)
    }
  })

  it('a course drawn in the app begins in its start, too, whatever the first vertices of its leg', () => {
    // The first place twice: a piece of no length has no direction, and the gate stood across it.
    const drawn = compute(declared([[[0, 0], [0, 0], [6, 0]], [[6, 0], [6, 6]], [[6, 6], [0.5, 6]]]) as FeatureCollection)
    expect(keys(drawn.warnings)).toEqual([])
    const [gate] = (drawn.route.gates as FeatureCollection<LineString>).features.map(({ geometry }) => geometry.coordinates as Place[])
    // The leg goes to the east, so its gate runs from north to south through the start.
    const start = (drawn.route.exactPoints as FeatureCollection).features[0].geometry as { type: string; coordinates: number[] }
    expect(gate.every(([lng]) => Math.abs(lng - start.coordinates[0]) < 1e-5)).toBe(true)
    expect(calculateDistance(sides(drawn.route)[0].geometry.coordinates[0] as Place, start.coordinates as Place)).toBeCloseTo(200, 0)
    expect(sides(drawn.route).map(({ properties }) => properties?.segment)).toEqual(['0km-after-SP→TP 1', '2km-after-TP 1→TP 2', '2km-after-TP 2→FP'])
  })

  it('a photo in the start and right behind it is beside the first leg, one before the start is not', () => {
    const { waypoints } = buildCourseMatcher(compute(COURSE).route, UL)
    const beside = [north(0), north(0.01), north(1, 0.19), north(1, 0.21), north(-0.1)].map((at) => isBesideLeg(at, waypoints, 0))
    expect(beside).toEqual([true, true, true, false, false])
  })

  it('the names of the corridors say their legs, with 0 km as well', () => {
    const { route } = compute(COURSE)
    expect(buildCourseMatcher(route, UL).coveredLegs).toEqual(new Set(['SP→TP 1', 'TP 1→TP 2', 'TP 2→FP']))
  })
})

describe('the answer sheet of ultralights', () => {
  const { route } = compute(COURSE)
  const { match } = buildCourseMatcher(route, UL)

  it('2.8.7(g)(3), 2.8.2(a): the direct distance from the point before, in km to 0.01', () => {
    const photos = [{ id: 'a', lng: north(3.456)[0], lat: north(3.456)[1] }, { id: 'b', lng: north(17.424)[0], lat: north(17.424)[1] }]
    expect(distancesIn(photos, match(photos), UL.unit)).toEqual({ a: 3.46, b: 7.42 })
  })

  it('a photo right behind the start belongs to the first leg', () => {
    const [lng, lat] = north(0.3)
    expect(match([{ id: 'a', lng, lat }]).a?.startName).toBe('SP')
  })
})

describe('the words of the LAA rules for the points', () => {
  const words = file(LINE, [['VBT', north(0)], ['OB 1', north(10)], ['ob2', north(20)], ['KBT', north(30)]])

  it('a file with VBT, OB 1 and KBT is a course, stored under the names everything reads', () => {
    const { route, warnings } = compute(words)
    expect((route.exactPoints as FeatureCollection).features.map(({ properties }) => properties?.name)).toEqual(['SP', 'TP 1', 'TP2', 'FP'])
    expect(keys(warnings)).not.toContain('unrecognised')
  })

  it('in the other disciplines nothing is translated', () => {
    const { warnings } = compute(words, corridorConfig('rally', false))
    expect(keys(warnings)).toContain('unrecognised')
  })

  it('a photo called ob2.jpg belongs to TP 2, in this discipline only', () => {
    const names = ['SP', 'TP 1', 'TP 2', 'FP']
    expect(['ob2.jpg', 'OB_1.JPG', 'vbt.jpg', 'kbt-most.jpg', 'tp2.jpg', 'obora.jpg'].map((name) => filedWaypointIndex(name, names, true))).toEqual([2, 1, 0, 3, 2, null])
    expect(['ob2.jpg', 'vbt.jpg', 'kbt.jpg'].map((name) => filedWaypointIndex(name, names))).toEqual([null, null, null])
  })
})
