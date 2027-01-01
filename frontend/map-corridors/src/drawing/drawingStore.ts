import type { CourseDrawing } from '@airq/shared-route-network'

/** So many steps can be taken back. Each is a whole drawing, but they share what did not change. */
const MAX_STEPS = 100

/** The drawing on screen, those before it (the oldest first) and those taken back (the next first). */
export interface DrawingHistory {
  readonly past: readonly CourseDrawing[]
  readonly present: CourseDrawing
  readonly future: readonly CourseDrawing[]
}

/** A drawing with its history. Not React state, because the search has to read the newest drawing at once. */
export interface DrawingStore {
  get: () => DrawingHistory
  subscribe: (listener: () => void) => () => void
  /** A step of the user. False when the edit changed nothing, and then there is no step. */
  edit: (change: (drawing: CourseDrawing) => CourseDrawing) => boolean
  /**
   * A change that is no step: the answer to a search, or another try of one. It is made in
   * the whole history, so that going back shows the way that was there and not a new search.
   */
  settle: (change: (drawing: CourseDrawing) => CourseDrawing) => void
  undo: () => boolean
  redo: () => boolean
  /**
   * While held, `edit`, `undo` and `redo` do nothing: the drawing is being made the course, or
   * stored before the page loads anew, and a step made now would be missing there. Answers to
   * searches still come in, because they are no work of the user.
   */
  hold: (isHeld: boolean) => void
}

/** A store that begins with `initial` and no history. */
export function createDrawingStore(initial: CourseDrawing): DrawingStore {
  let history: DrawingHistory = { past: [], present: initial, future: [] }
  let isHeld = false
  const listeners = new Set<() => void>()
  const set = (next: DrawingHistory): true => {
    history = next
    listeners.forEach((listener) => listener())
    return true
  }
  return {
    get: () => history,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    edit: (change) => {
      if (isHeld) return false
      const { past, present } = history, next = change(present)
      return next !== present && set({ past: [...past, present].slice(-MAX_STEPS), present: next, future: [] })
    },
    settle: (change) => {
      const next = { past: history.past.map(change), present: change(history.present), future: history.future.map(change) }
      const isSame = next.present === history.present
        && next.past.every((drawing, i) => drawing === history.past[i]) && next.future.every((drawing, i) => drawing === history.future[i])
      if (!isSame) set(next)
    },
    undo: () => {
      const { past, present, future } = history, before = past.at(-1)
      return !isHeld && before !== undefined && set({ past: past.slice(0, -1), present: before, future: [present, ...future] })
    },
    redo: () => {
      const { past, present, future: [next, ...rest] } = history
      return !isHeld && next !== undefined && set({ past: [...past, present], present: next, future: rest })
    },
    hold: (next) => { isHeld = next },
  }
}
