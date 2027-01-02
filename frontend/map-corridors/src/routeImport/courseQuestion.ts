// What the user has to agree with before the course changes. Pure, so that the question can
// be put together again when he answers, and compared with the one he has read.

import {
  compareCourses, hasCourseChanges, listRouteTpOptions, buildCourseMatcher,
  type ComputedRoute, type CourseChanges, type DisciplineConfig,
} from '@airq/shared-route-core'
import { traitsOf, type Discipline } from '@airq/shared-discipline'
import { isReadFromCourse, type CourseDrawing } from '@airq/shared-route-network'
import type { CorridorsSession } from '../hooks/useCorridorSessionOPFS'
import { drawingOfSession, storedCourse } from './currentCourse'

/** A course ready to take the place of the current one. */
export interface CourseCandidate {
  /** `undo` = back to the course from before the last change. */
  source: 'drawing' | 'file' | 'undo'
  route: ComputedRoute
  /** What it was drawn from; null for a file. */
  drawing: CourseDrawing | null
  originalKml: string | null
  /** Lines of the replaced file that will not be in the new course, see `drawingToGeojson`. */
  leftOutLines?: number
  /** Going back: the draft the change itself left, which is no work of the user since then. */
  knownDraft?: CourseDrawing | null
}

export interface CourseQuestion {
  source: CourseCandidate['source']
  /** Whether there is a course now, or only an unfinished drawing of the first one. */
  hasCourse: boolean
  /** Work in the app that the new course would take the place of. */
  replaces: { drawing: boolean; draft: boolean }
  /** The first change of a course from a KML: what of the file is lost; null when nothing is. */
  fileLoss: { lines: number } | null
  /** Null when there is no course with legs to compare with, and when going back. */
  changes: CourseChanges | null
  /** `changes.otherSet` when the photos get the offered names as well. */
  otherSetIfRenamed: CourseChanges['otherSet']
  /** Where set 2 can start in the new course; filled only when it has to be chosen again. */
  splitChoices: string[]
}

/** What the user decided in the question. */
export interface CourseAnswer {
  /** Give the photos the offered names. */
  renames: boolean
  /** The new start of set 2 when the old one is gone; null for none. */
  split: string | null
}

/** Everything the user should know before `candidate` takes the place of the course of `session`. */
export function courseQuestion({ candidate, session, hasOriginalKml, discipline, config, sheetTitles }: {
  candidate: CourseCandidate
  session: CorridorsSession
  /** The current course has a KML of its own, which the export uses. */
  hasOriginalKml: boolean
  discipline: Discipline
  config: DisciplineConfig
  sheetTitles: readonly string[]
}): CourseQuestion {
  const { source, route, drawing, leftOutLines = 0 } = candidate
  const hasCourse = Boolean(session.geojson)
  const question: CourseQuestion = {
    source, hasCourse,
    replaces: {
      // The course of a file has a drawing as well once rules were set for it. It was not drawn.
      drawing: source === 'file' && Boolean(session.drawing && !isReadFromCourse(session.drawing)),
      // Applying a draft is what it was made for.
      draft: source !== 'drawing' && Boolean(session.drawingDraft) && session.drawingDraft !== candidate.knownDraft,
    },
    fileLoss: source === 'drawing' && (hasOriginalKml || leftOutLines > 0) ? { lines: leftOutLines } : null,
    changes: null,
    otherSetIfRenamed: [],
    splitChoices: [],
  }
  // Going back: the user knows that course, and has just asked for it.
  if (!hasCourse || source === 'undo') return question
  // A line without a start or turning points has no legs, so no photo can come to another one.
  if (buildCourseMatcher(storedCourse(session), config).waypoints.length < 2) return question
  const compare = (renamePhotos: boolean) => compareCourses({
    before: { route: storedCourse(session), drawing: drawingOfSession(session, config) },
    after: { route, drawing },
    rules: config,
    photos: session.markers,
    noGpsPhotos: session.noGpsPhotos,
    signs: session.groundMarkers,
    // Also under precision, where it is not used: the name has to go along with its point, or it
    // would mean another one once the competition is a rally again.
    setBreak: session.setBreakWaypointName,
    sheetTitles,
    renamePhotos,
  })
  const compared = compare(false)
  const { answerSheet, sheets } = traitsOf(discipline)
  // Precision flying has no answer sheet and only one set, so nobody has seen those distances
  // nor a start of set 2, and there is nothing to ask about them.
  const changes = {
    ...compared,
    ...(answerSheet ? {} : { distances: [] }),
    ...(sheets === 2 ? {} : { otherSet: [], lostSetBreak: null }),
  }
  return {
    ...question,
    changes,
    otherSetIfRenamed: changes.photoNames.length > 0 && sheets === 2 ? compare(true).otherSet : changes.otherSet,
    splitChoices: changes.lostSetBreak === null ? []
      : listRouteTpOptions(buildCourseMatcher(route, config).waypoints).map(({ name }) => name),
  }
}

/** Whether the course may change only after the user has agreed. */
export const needsAnswer = ({ replaces, fileLoss, changes }: CourseQuestion): boolean =>
  replaces.drawing || replaces.draft || fileLoss !== null || (changes !== null && hasCourseChanges(changes))

/** Whether two questions tell the user the same, so that an answer to one holds for the other. */
export const isSameQuestion = (a: CourseQuestion, b: CourseQuestion): boolean => JSON.stringify(a) === JSON.stringify(b)
