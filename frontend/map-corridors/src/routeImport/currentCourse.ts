import { buildCourseMatcher, computeRoute, type DisciplineConfig, type StoredCourse } from '@airq/shared-route-core'
import { courseChecksum, drawingFromCourse, EMPTY_DRAWING, type CourseDrawing } from '@airq/shared-route-network'
import type { CorridorsSession } from '../hooks/useCorridorSessionOPFS'

type Stored = Pick<CorridorsSession, 'geojson' | 'exactPoints' | 'leftSegments' | 'rightSegments' | 'drawing' | 'drawingDraft'>

/** The course of a session in the form in which it is compared and matched. */
export const storedCourse = ({ geojson, exactPoints, leftSegments, rightSegments }: Stored): StoredCourse =>
  ({ geojson, exactPoints, leftSegments, rightSegments })

/**
 * The drawing of the current course: the stored one, or one made from the course of a file.
 * Null without a course, and for a file without a start or a second point, which cannot be
 * changed point by point.
 */
export function drawingOfSession(session: Stored, config: DisciplineConfig): CourseDrawing | null {
  const { geojson, drawing } = session
  if (drawing || !geojson) return drawing ?? null
  try {
    const { waypoints } = buildCourseMatcher(storedCourse(session), config)
    return drawingFromCourse({ geojson, waypoints, warnings: computeRoute(geojson, config).warnings })
  } catch (err) {
    // A stored course that cannot be computed is still shown, only without corridors.
    console.error('[course] no drawing can be made of the course:', err)
    return null
  }
}

/** A new drawing beside a course from which nothing can be taken over. */
export const newDrawingBeside = (geojson: CorridorsSession['geojson']): CourseDrawing =>
  (geojson ? { ...EMPTY_DRAWING, course: courseChecksum(geojson) } : EMPTY_DRAWING)

/** What the drawing opens with: unfinished work first, then the current course, or nothing. */
export const drawingToOpen = (session: Stored, config: DisciplineConfig): CourseDrawing =>
  session.drawingDraft ?? drawingOfSession(session, config) ?? newDrawingBeside(session.geojson)
