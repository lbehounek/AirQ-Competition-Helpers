import { useCallback, useEffect, useRef, useState } from 'react'
import { renamePatch, type DisciplineConfig } from '@airq/shared-route-core'
import type { Discipline } from '@airq/shared-discipline'
import type { CourseDrawing } from '@airq/shared-route-network'
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage'
import {
  reverseRenames, type CommitRouteOutcome, type CorridorSessionStore, type PhotoRenames, type RouteSnapshot,
} from '../hooks/useCorridorSessionOPFS'
import { useSerialQueue } from '../hooks/useSerialQueue'
import { readSheetTitles } from '../session/editorTitles'
import { drawingOfCourse } from '../hooks/drawingFields'
import { outsidePlaces, type OutsidePlace } from '../outsideCorridor/outsidePlaces'
import { draftBeside, drawingOfFile } from './currentCourse'
import { courseQuestion, isSameQuestion, needsAnswer, type CourseAnswer, type CourseCandidate, type CourseQuestion } from './courseQuestion'

/**
 * How a change ended. `cancelled`: the user did not agree, or something newer took the
 * question away. `none`: there was nothing to change.
 */
export type CourseChangeOutcome = CommitRouteOutcome | 'cancelled' | 'none'

/** The last change and everything needed to take it back. */
export interface CourseUndo {
  /** `draft`: only an unfinished drawing was replaced. `back`: the last change was itself a way back. */
  kind: 'course' | 'draft' | 'back'
  snapshot: RouteSnapshot
  renames: PhotoRenames
  /** The start of set 2 and the draft as the change wrote them: whatever else is there is the user's. */
  split: string | null
  draft: CourseDrawing | null
  /** The photos and signs that the change has left outside the corridor. */
  outside: readonly OutsidePlace[]
}

/** The question the user has read, with what he said to it. */
interface Agreed { question: CourseQuestion; answer: CourseAnswer }
/** What one pass in the queue came to. */
type Step = { outcome: CourseChangeOutcome } | { ask: CourseQuestion }

/**
 * The one way the course of a competition changes, whether by a file, by a drawing, or back.
 *
 * Everything that reads and writes runs in a queue, but **the question to the user does not**:
 * another tab taking the competition over waits for the queue, and its screen would cover the
 * question, so the save would never come. Leaving the page does wait for the answer. The question is therefore put together in the queue,
 * asked outside it, and put together again before the course is stored. When it would say
 * something else than what the user has agreed with, it is asked again.
 */
export function useCourseChange({
  discipline, config, storage, competitionDir, commitRoute, getRouteSnapshot, getLiveSession,
}: Pick<CorridorSessionStore, 'commitRoute' | 'getRouteSnapshot' | 'getLiveSession'> & {
  discipline: Discipline
  config: DisciplineConfig
  storage: SafeReadStorage | null
  competitionDir: DirectoryHandle | null
}) {
  const enqueue = useSerialQueue()
  const [question, setQuestion] = useState<CourseQuestion | null>(null)
  const [undo, setUndo] = useState<CourseUndo | null>(null)
  /** Lets the change that waits for an answer go on. */
  const answering = useRef<((answer: CourseAnswer | null) => void) | null>(null)
  /** Goes up with whatever takes the question away; a change begun before must not ask any more. */
  const turn = useRef(0)
  /** The changes that have not ended, those waiting for an answer included. */
  const running = useRef(new Set<Promise<CourseChangeOutcome>>())

  const answer = useCallback((given: CourseAnswer | null) => {
    setQuestion(null)
    const go = answering.current
    answering.current = null
    go?.(given)
  }, [])

  /** Close an open question, and keep a change that is still being prepared from asking one. */
  const closeQuestion = useCallback(() => {
    turn.current += 1
    answer(null)
  }, [answer])
  // The page is going away with the question open: let the change end, it holds an import.
  useEffect(() => closeQuestion, [closeQuestion])

  /** One pass in the queue: store the course, or say what has to be agreed with first. */
  const attempt = useCallback(async (
    prepare: () => Promise<CourseCandidate | null>, agreed: Agreed | null, back: CourseUndo | null,
  ): Promise<Step> => {
    const candidate = await prepare()
    if (!candidate) return { outcome: 'none' }
    const sheetTitles = storage && competitionDir ? await readSheetTitles(storage, competitionDir) : []
    const snapshot = await getRouteSnapshot()
    // Read last: photos may be added or renamed during the waits above.
    const session = getLiveSession()
    if (!snapshot || !session) return { outcome: 'rejected' }
    const now = courseQuestion({
      candidate, session, discipline, config, sheetTitles, hasOriginalKml: snapshot.originalKml !== null || snapshot.originalKmlLost,
    })
    if (needsAnswer(now) && !(agreed && isSameQuestion(now, agreed.question))) return { ask: now }

    const { changes } = now
    const split = back ? { from: back.split, to: back.snapshot.setBreakWaypointName } : {
      from: session.setBreakWaypointName ?? null,
      // A name that says no point of the old course is dropped. Nobody sees it, but the new
      // course may have a point of that name, and set 2 would start there by itself.
      to: changes?.setBreak ?? (changes?.lostSetBreak ? agreed?.answer.split : null) ?? null,
    }
    const draft = {
      from: session.drawingDraft ?? null,
      // A file takes the place of the draft; going back brings the old one. A drawing is used up,
      // but steps made after it are a draft of the course that it becomes now.
      to: back ? back.snapshot.draft
        : candidate.drawing ? drawingOfCourse(draftBeside(session.drawingDraft, candidate.drawing), candidate.route.geojson) : null,
    }
    let renamed: PhotoRenames = {}
    const outcome = await commitRoute(candidate.route, candidate.originalKml, {
      drawing: candidate.source === 'file' ? drawingOfFile(candidate.route, session.drawing?.rules, config) : candidate.drawing,
      draft, split,
      renames: back ? reverseRenames(back.renames) : changes && agreed?.answer.renames ? renamePatch(changes.photoNames) : {},
      onRenamed: (applied) => { renamed = applied },
    })
    if (outcome === 'rejected') return { outcome }
    const kind = back && back.kind !== 'back' ? 'back' : snapshot.route.geojson ? 'course' : 'draft'
    // Drawing the first course replaces nothing but its own draft.
    const isNothingLost = !snapshot.route.geojson && (candidate.source === 'drawing' || !snapshot.draft)
    // Not read from the session: writing takes a while, and the user may have gone on meanwhile.
    setUndo(isNothingLost ? null : {
      kind, snapshot, renames: renamed, split: split.to, draft: draft.to,
      outside: outsidePlaces(changes?.outside ?? [], session.markers, session.groundMarkers),
    })
    return { outcome }
  }, [storage, competitionDir, getRouteSnapshot, getLiveSession, commitRoute, discipline, config])

  /** A whole change: passes in the queue, with the questions between them. */
  const go = useCallback(async (
    prepare: () => Promise<CourseCandidate | null>, back: CourseUndo | null,
  ): Promise<CourseChangeOutcome> => {
    closeQuestion()
    const mine = turn.current
    let agreed: Agreed | null = null
    for (;;) {
      const known: Agreed | null = agreed
      const step: Step = await enqueue(() => attempt(prepare, known, back))
      if ('outcome' in step) return step.outcome
      if (turn.current !== mine) return 'cancelled'
      const given = await new Promise<CourseAnswer | null>((resolve) => {
        answering.current = resolve
        setQuestion(step.ask)
      })
      if (!given) return 'cancelled'
      agreed = { question: step.ask, answer: given }
    }
  }, [closeQuestion, enqueue, attempt])

  /** `go`, remembered until it ends: between two passes the queue is empty and says nothing of it. */
  const run = useCallback((prepare: () => Promise<CourseCandidate | null>, back: CourseUndo | null): Promise<CourseChangeOutcome> => {
    const change = go(prepare, back), forget = () => { running.current.delete(change) }
    running.current.add(change)
    change.then(forget, forget)
    return change
  }, [go])

  /**
   * Put another course in the place of the current one, asking first when the user would
   * lose or should know something. `prepare` runs in the queue, and again after each answer;
   * null means that nothing has changed. What it throws rejects this promise.
   */
  const changeCourse = useCallback((prepare: () => Promise<CourseCandidate | null>) => run(prepare, null), [run])

  /** Back to the course, the drawings, the split and the photo names from before the last change. */
  const takeBack = useCallback(async (): Promise<CourseChangeOutcome> => {
    if (!undo) return 'none'
    const { route, originalKml, drawing } = undo.snapshot
    return run(async () => ({ source: 'undo', route, originalKml, drawing, knownDraft: undo.draft }), undo)
  }, [run, undo])

  const isChangingCourse = useCallback(() => running.current.size > 0, [])
  /**
   * Resolves once no change is running, those begun meanwhile included. With `wait` a question
   * stays open for the user, and the change ends by his answer. With `close` it is taken away:
   * its course is not stored, and the drawing it came from is saved as a draft.
   */
  const whenCourseChanged = useCallback(async (questions: 'wait' | 'close'): Promise<void> => {
    while (running.current.size > 0) {
      if (questions === 'close') {
        closeQuestion()
        // Not the changes themselves: a new one could ask meanwhile, and wait for ever.
        await enqueue(async () => {})
      } else await Promise.allSettled(running.current)
    }
  }, [closeQuestion, enqueue])

  return {
    changeCourse, whenCourseChanged, isChangingCourse,
    question, answerQuestion: answer,
    undo, takeBack, dismissUndo: useCallback(() => setUndo(null), []),
  }
}
