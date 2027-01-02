import { buildCourseMatcher, computeRoute, type DisciplineConfig, type StoredCourse } from '@airq/shared-route-core'
import { courseChecksum, drawingFromCourse, EMPTY_DRAWING, isKept, isSameCourse, type CourseDrawing } from '@airq/shared-route-network'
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

/**
 * What is stored with a course from a file: nothing, unless rules for checking the course were
 * set. They say how the competition is flown, not where, so another file must not switch the
 * check off without a word (2026-12-31).
 */
export function drawingOfFile(route: Stored, rules: CourseDrawing['rules'] | undefined, config: DisciplineConfig): CourseDrawing | null {
  const drawing = rules ? drawingOfSession(route, config) : null
  return drawing && rules ? { ...drawing, rules } : null
}

/** A new drawing beside a course from which nothing can be taken over. */
export const newDrawingBeside = (geojson: CorridorsSession['geojson']): CourseDrawing =>
  (geojson ? { ...EMPTY_DRAWING, course: courseChecksum(geojson) } : EMPTY_DRAWING)

/**
 * Whether two drawings are the same work: they give the same course and are checked against the
 * same rules. Which legs the user has chosen himself does not count: that alone is nothing
 * unfinished, so it must not make a draft. For storing there is `isSameDrawing`.
 */
export const isSameWork = (a: CourseDrawing, b: CourseDrawing): boolean =>
  isSameCourse(a, b) && JSON.stringify(a.rules) === JSON.stringify(b.rules)

/**
 * Whether two drawings are the same in everything worth storing: the work, and the legs a
 * suggestion has to leave alone also the next time. Those of a file it leaves alone anyway,
 * so choosing one of them again is nothing to store.
 */
export const isSameDrawing = (a: CourseDrawing, b: CourseDrawing): boolean =>
  isSameWork(a, b) && a.legs.every((leg, i) => isKept(leg) === isKept(b.legs[i]))

/**
 * Whether the stored drawing of the course says another variant than `drawing`, or none. The
 * course of a file has no stored drawing and gets none for this: a variant of it that was not
 * edited is found by its content (`variantOnScreen`).
 */
export const isOfAnotherVariant = (drawing: CourseDrawing, stored: CourseDrawing | null | undefined): boolean =>
  Boolean(stored) && drawing.variant !== stored?.variant

/**
 * The stored draft when it holds something else than `used`, the drawing that is being made
 * the course; otherwise null. Every step is stored at once, so another draft means that the
 * user has gone on, and his steps must not go away with the drawing he has used.
 */
export const draftBeside = (draft: CourseDrawing | null | undefined, used: CourseDrawing): CourseDrawing | null =>
  (draft && !isSameWork(draft, used) ? draft : null)

/** What the drawing opens with: unfinished work first, then the current course, or nothing. */
export const drawingToOpen = (session: Stored, config: DisciplineConfig): CourseDrawing =>
  session.drawingDraft ?? drawingOfSession(session, config) ?? newDrawingBeside(session.geojson)
