// A course that says itself which line is which leg: one drawn in the application, or
// exported from it. Nothing about its lines is guessed. The guess (segments.ts,
// legTracks.ts) drops a short leg as a decoration, takes one of three vertices for a gate,
// lets two legs share only 50 m of a line, and pulls a waypoint to the nearest gate line: a point
// put in 300 m after another ended in the place of that other one.

import type { Feature, GeoJSON, LineString, Point, Position } from 'geojson'
import { lineString, point } from '@turf/helpers'
import { toMetres } from '@airq/shared-discipline'
import { declaredCourse, LEG_PROPERTY } from '@airq/shared-route-network'
import { unitOfWarning, type CourseWarning } from './courseWarnings'
import {
  buildGateAtPoint, buildPreciseSlice, clampedGateOffset, clampWarning, corridorName, findNamedPoints,
  generateLeftRightCorridor, pointAtDistanceAlongTrack, skippedPointWarnings, unrecognisedWarnings,
  type buildPreciseCorridorsAndGates, type DisciplineConfig,
} from './preciseCorridor'
import { buildContinuousTrack, calculateDistance, type LonLatAlt } from './segments'

type LonLat = [number, number]

/**
 * What became of the declaration of a course:
 * - `none`  it has none, like every file made elsewhere; the legs were guessed from the lines
 * - `used`  every leg goes along the line declared for it
 * - `wrong` it does not fit the points, and the legs were guessed after all. That happens
 *           when an exported file was edited elsewhere. A drawing must never end so.
 */
export type Declaration = 'none' | 'used' | 'wrong'

/** A course by its declaration. Leg `i` goes from waypoint `i` to waypoint `i + 1`, exactly from one to the other. */
export type DeclaredCourse = {
  waypoints: { name: string; coord: LonLat }[]
  legs: { line: LonLat[]; scenic: boolean }[]
}

/**
 * How far the ends of a declared leg may lie from the points of the course. The
 * application writes them equal; this leaves room for a file that rounds its coordinates.
 */
const MAX_END_OFFSET_M = 1

/** Vertices of a corridor closer than this are one: their bearing would be mere rounding. */
const SAME_POINT_M = 1

/** A place without its altitude, which a KML adds and a drawn course does not have. */
const lonLat = ([lng, lat]: Readonly<LonLatAlt | Position>): LonLat => [lng, lat]
const isNear = (a: Readonly<LonLatAlt>, b: Readonly<LonLatAlt>) => calculateDistance(lonLat(a), lonLat(b)) <= MAX_END_OFFSET_M

/** Whether anything in the course claims to be a leg, also what cannot be one (an area, several lines in one). */
const declaresAnything = (course: GeoJSON): boolean =>
  (course.type === 'FeatureCollection' ? course.features : course.type === 'Feature' ? [course] : [])
    .some(({ properties }) => properties?.[LEG_PROPERTY.order] !== undefined)

/**
 * The course by its declaration, or why there is none. It counts only as a whole: every
 * leg between two neighbouring points exactly once, with its ends in those points. One leg
 * off would otherwise move the photos of others without a word.
 *
 * The places of the waypoints are the ends of the legs, not the gates near them. Their
 * names and order are those of the points, read like in any other file.
 */
export function readDeclaration(course: GeoJSON): { state: 'none' | 'wrong' } | { state: 'used'; declared: DeclaredCourse } {
  if (!declaresAnything(course)) return { state: 'none' }
  const { sp, tps, fp } = findNamedPoints(course)
  if (!sp) return { state: 'wrong' }
  const points = [{ name: 'SP', coord: sp }, ...tps, ...(fp ? [{ name: 'FP', coord: fp }] : [])]
  const legs = declaredCourse(course, points.length - 1)
  const fits = legs?.every(({ line }, i) => line.length > 1
    && line.every(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat))
    && isNear(line[0], points[i].coord) && isNear(line[line.length - 1], points[i + 1].coord))
  if (!legs || !fits) return { state: 'wrong' }

  const waypoints = points.map(({ name }, i) => {
    const place = i < legs.length ? legs[i].line[0] : legs[i - 1].line[legs[i - 1].line.length - 1]
    return { name, coord: lonLat(place) }
  })
  return {
    state: 'used',
    declared: {
      waypoints,
      // Both ends exactly in the waypoints, so that neighbouring legs meet also in a rounded file.
      legs: legs.map(({ line, scenic }, i) =>
        ({ scenic, line: [waypoints[i].coord, ...line.slice(1, -1).map(place => lonLat(place)), waypoints[i + 1].coord] })),
    },
  }
}

/**
 * The declared track of every leg between `waypoints`, or null when the course declares
 * none that fits them. They are compared once more, because the stored waypoints can come
 * from an older version of the application, which knew nothing of declared legs.
 */
export function declaredTracks(course: GeoJSON, waypoints: ReadonlyArray<{ coord: LonLat }>): LonLat[][] | null {
  const read = readDeclaration(course)
  if (read.state !== 'used' || read.declared.waypoints.length !== waypoints.length) return null
  if (!read.declared.waypoints.every(({ coord }, i) => isNear(coord, waypoints[i].coord))) return null
  return read.declared.legs.map(({ line }, i) => [waypoints[i].coord, ...line.slice(1, -1), waypoints[i + 1].coord])
}

/**
 * The lines of a course joined into one track, to see whether there is anything to build
 * from and whether its coordinates are usable. The declared legs where they count: those
 * under 500 m or of three vertices are no track for the guess, and a course of such legs
 * alone would be refused as one without a line.
 */
export function courseTrack(course: GeoJSON): LonLatAlt[] {
  const read = readDeclaration(course)
  return read.state === 'used'
    ? read.declared.legs.flatMap(({ line }, i) => (i === 0 ? line : line.slice(1)))
    : buildContinuousTrack(course)
}

/** A line without the vertices that repeat the one before them; the last one always stays. */
function withoutRepeats(line: readonly LonLatAlt[]): LonLatAlt[] {
  const [first, ...others] = line
  const last = others[others.length - 1]
  const out = [first]
  for (const place of others.slice(0, -1)) {
    if (calculateDistance(out[out.length - 1], place) > SAME_POINT_M && calculateDistance(place, last) > SAME_POINT_M) out.push(place)
  }
  return [...out, last]
}

/** A corridor border as it is stored. */
const border = (side: Feature<LineString>, segment: string): Feature<LineString> =>
  lineString(side.geometry.coordinates.map(place => lonLat(place)), { segment })

/**
 * Everything drawn for a declared course, in the same form as `buildPreciseCorridorsAndGates`
 * gives it for a guessed one. Each leg is built from its own line alone, so a change of one
 * leg cannot change another.
 *
 * A scenic leg has its gate but no corridor, and no warning says so: that is what its
 * author chose. Nor is there any warning about lines and gates, because none was guessed.
 * What stays are the ones about the points and about legs too short for their gate.
 */
export function buildDeclaredCorridors(
  { waypoints, legs }: DeclaredCourse,
  course: GeoJSON,
  { spAfter, tpAfter, unit, leftDistanceM, rightDistanceM }: DisciplineConfig,
): ReturnType<typeof buildPreciseCorridorsAndGates> {
  const { sp, tps, fp, unrecognised } = findNamedPoints(course)
  const labels = [...(sp ? [{ name: 'SP', coord: sp }] : []), ...tps, ...(fp ? [{ name: 'FP', coord: fp }] : [])]
  const named = (role: string) => ({ name, coord }: { name: string; coord: LonLatAlt }): Feature<Point> => point(lonLat(coord), { name, role })
  const built: ReturnType<typeof buildPreciseCorridorsAndGates> = {
    gates: [], leftSegments: [], rightSegments: [],
    points: labels.map(named('waypoint')),
    exactPoints: waypoints.map(named('exact')),
    warnings: skippedPointWarnings(tps),
  }
  // The same as for any other file: a course without a turning point has no corridors.
  const hasTurningPoint = tps.length > 0
  if (!hasTurningPoint) built.warnings.push({ key: 'noPoints' })

  legs.forEach(({ line: declared, scenic }, i) => {
    const [from, to] = [waypoints[i].name, waypoints[i + 1].name]
    const after = i === 0 ? spAfter : tpAfter
    // A corridor that begins in the point itself needs the direction of the very first piece,
    // and two vertices at one place have none. It is never too short for its gate, nor moved.
    const line = after === 0 ? withoutRepeats(declared) : declared
    const offset = after === 0 ? { offsetM: 0, clamped: false, legM: 0 } : clampedGateOffset(line, 0, line.length - 1, toMetres(after, unit))
    const start = offset && pointAtDistanceAlongTrack(line, 0, offset.offsetM)
    if (!offset || !start) {
      const gate = { gate: after, ...unitOfWarning(unit) }
      const warning: CourseWarning = scenic ? { key: 'noGate', from, ...gate } : { key: 'legTooShort', from, to, ...gate }
      built.warnings.push(warning)
      return
    }
    if (offset.clamped) built.warnings.push(clampWarning(from, to, after, unit, offset))
    const gate = buildGateAtPoint(start.point, start.bearing, leftDistanceM, rightDistanceM)
    built.gates.push(lineString(gate.geometry.coordinates.map(place => lonLat(place)), gate.properties))
    if (scenic || !hasTurningPoint) return

    const end = { point: line[line.length - 1], segmentIndex: line.length - 2 }
    const sides = generateLeftRightCorridor(withoutRepeats(buildPreciseSlice(line, start, end)), leftDistanceM, rightDistanceM)
    if (!sides) {
      built.warnings.push({ key: 'notBuilt', from, to })
      return
    }
    const name = corridorName(after, unit, from, to)
    built.leftSegments.push(border(sides.left, name))
    built.rightSegments.push(border(sides.right, name))
  })
  built.warnings.push(...unrecognisedWarnings(unrecognised))
  return built
}
