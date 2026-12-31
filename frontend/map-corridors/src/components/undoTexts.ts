import type { CourseUndo } from '../routeImport/useCourseChange'

/** The words of `CourseUndoNotice` for each kind. */
export const UNDO_TEXTS = {
  course: { text: 'course.undo.course', action: 'course.undo.takeCourse' },
  draft: { text: 'course.undo.draft', action: 'course.undo.takeDraft' },
  back: { text: 'course.undo.back', action: 'course.undo.takeBack' },
} as const satisfies Record<CourseUndo['kind'], { text: string; action: string }>
