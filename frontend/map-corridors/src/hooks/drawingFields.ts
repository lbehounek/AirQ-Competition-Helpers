import type { GeoJSON } from 'geojson'
import { courseChecksum, type CourseDrawing } from '@airq/shared-route-network'
import { isDrawingOf, readDrawing } from '@airq/shared-project-file/drawing'
import type { CorridorsSession } from './useCorridorSessionOPFS'

/**
 * The drawing of a course inside the stored session. A competition nobody draws in has
 * neither field, so its file stays exactly what it was before drawing existed.
 */
export type DrawingFields = Pick<CorridorsSession, 'drawing' | 'drawingDraft'>

/**
 * `session` with exactly these drawings. One that is null or left out leaves no field
 * behind, so taking back the first drawing also gives back the session from before it.
 */
export function withDrawings<T extends DrawingFields>(session: T, { drawing, drawingDraft }: DrawingFields): T {
  const next = { ...session }
  delete next.drawing
  delete next.drawingDraft
  return { ...next, ...(drawing ? { drawing } : {}), ...(drawingDraft ? { drawingDraft } : {}) }
}

/** One stored drawing, or null. A damaged one is dropped with a log, which says where the damage is and nothing of the course. */
function restoreDrawing(value: unknown, field: keyof DrawingFields): CourseDrawing | null {
  if (value === undefined || value === null) return null
  const { drawing, problem } = readDrawing(value, field)
  if (problem !== null) console.warn(`[session] Ignoring an unusable drawing of the course (${problem})`)
  return drawing
}

/**
 * The usable drawings of a stored session record. Nothing else of the session depends on
 * them, so the course and the photos open the same with a damaged one.
 *
 * A `drawing` that belongs to another course is ignored: an older version of the app on the
 * same folder replaces the course and keeps the fields it does not know. A draft in the same
 * situation stays, because it is work of the user; see `isDraftOutdated`.
 */
export function restoreDrawings(record: Record<string, unknown>): DrawingFields {
  const drawing = restoreDrawing(record.drawing, 'drawing')
  const isForeign = drawing !== null && !isDrawingOf(drawing, record.geojson)
  if (isForeign) console.warn('[session] Ignoring a drawing that belongs to another course')
  return { drawing: isForeign ? null : drawing, drawingDraft: restoreDrawing(record.drawingDraft, 'drawingDraft') }
}

/**
 * Whether the course has changed since a draft was begun, so that applying the draft would
 * undo that change. `begunWith` is its `course`: null for a draft begun without any course.
 * One begun beside a course must have its checksum, also when it takes over nothing of it.
 */
export const isDraftOutdated = (begunWith: string | null, geojson: GeoJSON | null | undefined): boolean =>
  begunWith !== (geojson ? courseChecksum(geojson) : null)

/** A drawing in which nothing was done yet. Storing it would make the competition look worked on. */
export const isBlankDrawing = ({ points, rules, course }: CourseDrawing): boolean =>
  points.length === 0 && rules === null && course === null

/** `drawing` as the one that `geojson` was computed from; null without a course. */
export const drawingOfCourse = (drawing: CourseDrawing | null | undefined, geojson: GeoJSON | null): CourseDrawing | null =>
  (drawing && geojson ? { ...drawing, course: courseChecksum(geojson) } : null)
