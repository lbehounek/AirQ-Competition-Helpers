import type { GeoJSON } from 'geojson'
import type { LngLat } from '../network.ts'
import { courseChecksum } from './checksum.ts'
import { declaredCourse } from './declaredLegs.ts'
import { lineThrough } from './line.ts'
import type { CourseDrawing, DrawnLeg } from './types.ts'

/**
 * A course as shared-route-core computed it. Only the fields used here, so that this package
 * does not need that one: `waypoints` are those of `buildCourseMatcher`, `warnings` those of
 * `computeRoute`.
 */
export interface ComputedCourse {
  readonly geojson: GeoJSON
  readonly waypoints: ReadonlyArray<{ readonly name: string; readonly coord: LngLat; readonly trackToNext?: readonly LngLat[] }>
  readonly warnings: ReadonlyArray<{ readonly key: string; readonly from?: string; readonly to?: string }>
}

/** Warnings about a leg that was drawn without being drawn through: it has no corridor today. */
const DRAWN_AS_SCENIC: ReadonlySet<string> = new Set(['dashed', 'interrupted'])

/**
 * A drawing of a course from a file, or null when the file has no start and no second point
 * to draw between. The points keep their names as written.
 *
 * - A leg with a track of its own is `own`. It is scenic when it was drawn as such, or when
 *   the course declares it (declaredLegs.ts). One that only has no corridor because it is
 *   too short is not scenic, or it would stay without one after it was made longer.
 * - A leg without a track is `lost`: the straight line there is a guess of the computation,
 *   and the user has to say what is meant.
 *
 * The same course gives the same ids every time, and another course never the same ones. So a
 * draft can be compared with the course it came from, although only the draft was stored.
 */
export function drawingFromCourse({ geojson, waypoints, warnings }: ComputedCourse): CourseDrawing | null {
  if (waypoints.length < 2 || waypoints[0].name !== 'SP') return null
  const course = courseChecksum(geojson)
  const declared = declaredCourse(geojson, waypoints.length - 1)
  const legs = waypoints.slice(1).map((to, i): DrawnLeg => {
    const from = waypoints[i], track = from.trackToNext, own = declared?.[i]
    if (!track) return { along: 'own', state: 'lost', scenic: false, line: [placeOf(from), placeOf(to)] }
    const scenic = own ? own.scenic
      : warnings.some((warning) => DRAWN_AS_SCENIC.has(warning.key) && warning.from === from.name && warning.to === to.name)
    return { along: 'own', state: 'done', scenic, line: lineThrough(placeOf(from), track, placeOf(to)), ...(own?.source && { source: own.source }) }
  })
  return {
    version: 1,
    course,
    points: waypoints.map((waypoint, i) => ({ id: idOf(course, i), at: placeOf(waypoint), name: waypoint.name })),
    legs,
    rules: null,
    dataVersion: null,
  }
}

/** The id of point `i` of a course that was read; `course` is its checksum. */
const idOf = (course: string | null, i: number) => `${course}-${i}`

/**
 * Whether the course of a drawing was read from a file, and the drawing made of it afterwards:
 * its points have the ids `drawingFromCourse` gives those of this very course. A course made
 * from a drawing has another checksum than whatever that drawing began with. The legs cannot
 * tell: a KML the application has written declares them as well.
 */
export const isReadFromCourse = ({ course, points }: CourseDrawing): boolean => points.every(({ id }, i) => id === idOf(course, i))

const placeOf = ({ coord: [lng, lat] }: { readonly coord: LngLat }): LngLat => [lng, lat]
