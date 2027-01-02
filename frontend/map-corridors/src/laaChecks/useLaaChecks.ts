import { useMemo } from 'react'
import type { Discipline, UlClass } from '@airq/shared-discipline'
import { laaObjectBreaches, type CourseMatcher, type GroundMarker, type PhotoMarker } from '@airq/shared-route-core'
import type { CourseDrawing } from '@airq/shared-route-network'
import type { DisciplineWords } from '../contexts/DisciplineContext'
import { courseChecks, legLines } from './checks'
import { checkLines, type CheckLine } from './lines'

type Translate = (key: string, params?: Record<string, string | number>) => string

/**
 * The lines of the check against the rules of LAA ČR for the competition on the map; null for
 * a competition of another discipline, and while there is neither a course nor anything on
 * the map, when there is nothing to check.
 *
 * In two steps on purpose: looking for legs that come near each other walks the whole course,
 * and must not run again because a photo was moved or the language changed.
 */
export function useLaaChecks({ discipline, ulClass, course, drawing, photos, signs, t, words }: {
  discipline: Discipline; ulClass: UlClass; course: CourseMatcher; drawing: CourseDrawing | null | undefined
  photos: readonly PhotoMarker[]; signs: readonly GroundMarker[]; t: Translate; words: DisciplineWords
}): CheckLine[] | null {
  const isChecked = discipline === 'ul' && (course.waypoints.length > 1 || photos.length + signs.length > 0)
  const legs = useMemo(() => legLines(course), [course])
  const ofCourse = useMemo(
    () => (isChecked ? courseChecks(course, drawing, ulClass) : null),
    [isChecked, course, drawing, ulClass],
  )
  const ofObjects = useMemo(
    () => (isChecked ? laaObjectBreaches({ course, photos, signs, ulClass }) : null),
    [isChecked, course, photos, signs, ulClass],
  )
  return useMemo(
    () => (ofCourse && ofObjects ? checkLines({ course: ofCourse, objects: ofObjects }, { t, words, waypoints: course.waypoints, legs, photos, signs }) : null),
    [ofCourse, ofObjects, t, words, course, legs, photos, signs],
  )
}
