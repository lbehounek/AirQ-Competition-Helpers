import { buildCourseMatcher, isBesideLeg, matchedLegIndex, type DisciplineConfig } from '@airq/shared-route-core'
import { MIN_POINTS, type CourseDrawing, type DoneLeg } from '@airq/shared-route-network'
import { courseOfDrawing } from '../../routeImport/courseOfDrawing'
import type { PlacedPhoto } from '../courseFeatures'

/**
 * How many of the photos of the track would lie outside the corridor of this drawing, by the
 * same rule as the question before a course is changed (`compareCourses`). Null for a drawing
 * that is no course yet. Photos of turning points do not count: they need not lie in one.
 *
 * A leg without a way counts as the straight line it is drawn as.
 */
export function photosOutside(drawing: CourseDrawing, photos: readonly PlacedPhoto[], config: DisciplineConfig): number | null {
  if (drawing.points.length < MIN_POINTS) return null
  const legs = drawing.legs.map((leg): DoneLeg => (leg.state === 'done' ? leg : { along: 'straight', state: 'done', scenic: true, line: leg.line }))
  const { prepared } = courseOfDrawing({ ...drawing, legs }, null, config)
  if (!prepared.ok) return null
  const { match, waypoints } = buildCourseMatcher(prepared.route, config), matches = match(photos.map(({ id, lng, lat }) => ({ id, lng, lat })))
  return photos.filter(({ id, lng, lat }) => {
    const found = matches[id], leg = found ? matchedLegIndex(found, waypoints) : -1
    return leg < 0 || !isBesideLeg([lng, lat], waypoints, leg)
  }).length
}
