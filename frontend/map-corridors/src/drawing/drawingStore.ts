import type { CourseDrawing } from '@airq/shared-route-network'
import type { CourseVariants } from '@airq/shared-project-file/variants'
import type { MapSheet } from '../mapSheet/types'

/** So many steps can be taken back. Each holds a whole drawing, but they share what did not change. */
const MAX_STEPS = 100

/**
 * What a step did, without words: the language can change before it is read (`stepText`
 * says it). `params` are names of points and variants, and what a leg goes along.
 */
export interface StepName { readonly what: StepKind; readonly params?: Readonly<Record<string, string>> }
export type StepKind =
  | 'add' | 'insert' | 'move' | 'delete' | 'way' | 'onto' | 'ontoBoth' | 'scenic' | 'corridor' | 'straight' | 'suggestion' | 'rules'
  /** The drawing was changed while it was closed: thrown away on the photo map, or the course taken back. */
  | 'elsewhere'
  | 'variantSave' | 'variantNew' | 'variantOpen' | 'variantRevert' | 'variantRename' | 'variantCopy' | 'variantDelete'
  | 'sheetLay' | 'sheetMove' | 'sheetChange' | 'sheetRemove'

/** The variants around a step that changed them, too. Whoever takes the step back stores the others again. */
export interface VariantsStep { readonly before: CourseVariants; readonly after: CourseVariants }

/** The map sheet around a step that changed it; null is no sheet. */
export interface SheetStep { readonly before: MapSheet | null; readonly after: MapSheet | null }

/**
 * What a step changed beside the drawing. It is stored apart, because the variants and the map
 * sheet belong to the competition; only the order of the steps is one, so that Ctrl+Z takes
 * back whatever was done last.
 */
export interface Beside { readonly variants?: VariantsStep; readonly sheet?: SheetStep }

/** One step: its name, and the drawing on the other side of it. */
export interface Step extends Beside { readonly drawing: CourseDrawing; readonly name: StepName }

/**
 * The drawing on screen, the steps before it (the oldest first, each with the drawing from
 * before it) and those taken back (the next first, each with the drawing it leads to).
 */
export interface DrawingHistory {
  readonly past: readonly Step[]
  readonly present: CourseDrawing
  readonly future: readonly Step[]
}

/** A drawing with its history. Not React state, because the search has to read the newest drawing at once. */
export interface DrawingStore {
  get: () => DrawingHistory
  subscribe: (listener: () => void) => () => void
  /** A step of the user. False when the edit changed nothing and nothing beside it either, and then there is no step. */
  edit: (change: (drawing: CourseDrawing) => CourseDrawing, name: StepName, beside?: Beside) => boolean
  /**
   * A change that is no step: the answer to a search, or another try of one. It is made in
   * the whole history, so that going back shows the way that was there and not a new search.
   */
  settle: (change: (drawing: CourseDrawing) => CourseDrawing) => void
  /** Take a step back or make it again. Gives that step, or null when there is none. */
  undo: () => Step | null
  redo: () => Step | null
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
  const set = (next: DrawingHistory) => {
    history = next
    listeners.forEach((listener) => listener())
  }
  return {
    get: () => history,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    edit: (change, name, beside) => {
      if (isHeld) return false
      const { past, present } = history, next = change(present)
      if (next === present && !beside) return false
      set({ past: [...past, { ...beside, drawing: present, name }].slice(-MAX_STEPS), present: next, future: [] })
      return true
    },
    settle: (change) => {
      const all = (steps: readonly Step[]) => steps.map((step) => { const drawing = change(step.drawing); return drawing === step.drawing ? step : { ...step, drawing } })
      const next = { past: all(history.past), present: change(history.present), future: all(history.future) }
      const isSame = next.present === history.present
        && next.past.every((step, i) => step === history.past[i]) && next.future.every((step, i) => step === history.future[i])
      if (!isSame) set(next)
    },
    undo: () => {
      const { past, present, future } = history, step = past.at(-1)
      if (isHeld || !step) return null
      set({ past: past.slice(0, -1), present: step.drawing, future: [{ ...step, drawing: present }, ...future] })
      return step
    },
    redo: () => {
      const { past, present, future: [step, ...rest] } = history
      if (isHeld || !step) return null
      set({ past: [...past, { ...step, drawing: present }], present: step.drawing, future: rest })
      return step
    },
    hold: (next) => { isHeld = next },
  }
}
