// What a course of ultralights and the photos and signs on it break in the rules of LAA ČR,
// for the map with an applied course. Advice only: nothing here ever stops a save or a print.

import type { UlClass } from '@airq/shared-discipline'
import { laaObjectBreaches, type CourseMatcher, type GroundMarker, type LaaObjectBreach, type PhotoMarker } from '@airq/shared-route-core'
import { laaCourseBreaches, type CourseDrawing, type LaaCourseBreach, type LngLat } from '@airq/shared-route-network'

/** Everything found, the course first: it is what the author changes last. */
export interface LaaChecks {
  readonly course: readonly LaaCourseBreach[]
  readonly objects: readonly LaaObjectBreach[]
}

/** The line of every leg: its drawn track, or straight between its two points. */
export const legLines = ({ waypoints }: Pick<CourseMatcher, 'waypoints'>): LngLat[][] =>
  waypoints.slice(0, -1).map((from, i) => [...(from.trackToNext ?? [from.coord, waypoints[i + 1].coord])])

/**
 * Whether leg `i` goes along a road, a railway or a river, where circling is not judged
 * (art. 2.10.3(h)). Only a course drawn here says so; a file says nothing, and then a loop in
 * a leg is reported.
 */
const followsFeature = (drawing: CourseDrawing | null | undefined, legs: number, i: number): boolean => {
  const along = drawing && drawing.legs.length === legs ? drawing.legs[i].along : 'own'
  return along !== 'straight' && along !== 'own'
}

/** What the course itself breaks: its legs, their number and length, and where it is flown twice. */
export const courseChecks = (course: Pick<CourseMatcher, 'waypoints'>, drawing: CourseDrawing | null | undefined, ulClass: UlClass): LaaCourseBreach[] => {
  const lines = legLines(course)
  return laaCourseBreaches(lines.map((points, i) => ({ points, followsFeature: followsFeature(drawing, lines.length, i) })), ulClass)
}

/**
 * The checks of a competition of ultralights of one class. `drawing` is what the course was
 * drawn from, when it was drawn here. Without a course the objects are still checked for what
 * needs none (letters Z and N, their number).
 */
export const laaChecks = ({ course, drawing, photos, signs, ulClass }: {
  course: CourseMatcher; drawing?: CourseDrawing | null; photos: readonly PhotoMarker[]; signs: readonly GroundMarker[]; ulClass: UlClass
}): LaaChecks => ({ course: courseChecks(course, drawing, ulClass), objects: laaObjectBreaches({ course, photos, signs, ulClass }) })
