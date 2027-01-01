import type { DrawingStore } from '../drawing/drawingStore'
import { isSameSheet } from './stored'
import type { MapSheet } from './types'

/** Whose step it was: one in the course, or one with the sheet. */
type Owner = 'drawing' | 'sheet'

/** The sheet now, those before it (the oldest first) and those taken back (the next first). */
export interface SheetHistory {
  readonly past: readonly (MapSheet | null)[]
  readonly present: MapSheet | null
  readonly future: readonly (MapSheet | null)[]
}

/**
 * The sheet with its steps, in one line with the steps of the drawing: Ctrl+Z takes back
 * whatever was done last, the move of a point or the move of the sheet. The sheet is not
 * inside the drawing, because it belongs to the competition and the drawing to one course.
 */
export interface SheetSteps {
  get: () => SheetHistory
  subscribe: (listener: () => void) => () => void
  /** A step of the user with the sheet; null takes the sheet away. False when it changes nothing. */
  change: (next: MapSheet | null) => boolean
  /** The user has just made a step in the drawing. */
  drawingStepped: () => void
  /** One step back or forth, of whichever it was. False when there is none, or the drawing is held. */
  undo: () => boolean
  redo: () => boolean
  /** Whether there is a step to take back, or to make again. Read while rendering: both stores make the screen render. */
  canUndo: () => boolean
  canRedo: () => boolean
}

/** The steps of the sheet that begins as `initial`, in one line with those of `drawing`. */
export function createSheetSteps(initial: MapSheet | null, drawing: Pick<DrawingStore, 'get' | 'undo' | 'redo'>): SheetSteps {
  let history: SheetHistory = { past: [], present: initial, future: [] }
  /** The order of all steps, the oldest first, and of those taken back, the next first. */
  const done: Owner[] = []
  let undone: Owner[] = []
  const listeners = new Set<() => void>()
  const set = (next: SheetHistory): true => {
    history = next
    listeners.forEach((listener) => listener())
    return true
  }
  const back = () => {
    const { past, present, future } = history
    return past.length > 0 && set({ past: past.slice(0, -1), present: past.at(-1)!, future: [present, ...future] })
  }
  const forth = () => {
    const { past, present, future: [next, ...rest] } = history
    return history.future.length > 0 && set({ past: [...past, present], present: next, future: rest })
  }
  /**
   * Take the newest step from `from` and do it, then note it in `to`. The drawing keeps only
   * its last hundred steps, so an older one in the line may be gone; it is skipped. A drawing
   * that refuses although it has steps is held (drawingStore.ts), and then nothing happens.
   */
  const step = (direction: 'undo' | 'redo'): boolean => {
    const from = direction === 'undo' ? done : undone
    const take = () => (direction === 'undo' ? from.pop() : from.shift())
    const note = (owner: Owner) => (direction === 'undo' ? undone.unshift(owner) : done.push(owner))
    for (let owner = take(); owner; owner = take()) {
      const isDone = owner === 'sheet' ? (direction === 'undo' ? back() : forth()) : drawing[direction]()
      if (isDone) { note(owner); return true }
      const left = drawing.get()[direction === 'undo' ? 'past' : 'future'].length
      if (owner === 'drawing' && left > 0) {
        // Held: the step stays where it was.
        if (direction === 'undo') from.push(owner)
        else from.unshift(owner)
        return false
      }
    }
    return false
  }
  return {
    get: () => history,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    change: (next) => {
      if (isSameSheet(next, history.present)) return false
      done.push('sheet')
      undone = []
      return set({ past: [...history.past, history.present], present: next, future: [] })
    },
    drawingStepped: () => {
      done.push('drawing')
      // A new step ends what was taken back, of the sheet as well.
      undone = []
      if (history.future.length) set({ ...history, future: [] })
    },
    undo: () => step('undo'),
    redo: () => step('redo'),
    canUndo: () => (done.includes('sheet') && history.past.length > 0) || (done.includes('drawing') && drawing.get().past.length > 0),
    // A new step of either empties both, so what is in the line can be made again.
    canRedo: () => undone.length > 0,
  }
}
