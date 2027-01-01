import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { NO_VARIANTS, NOTHING_LOST, type CourseVariants } from '@airq/shared-project-file/variants'
import type { VariantRefusal, VariantsEdit } from '../variants/variantEdits'
import { createVariantsFile, type VariantsFile, type VariantsRead, type VariantsSaveProblem } from '../variants/variantsFile'
import type { CorridorSessionStore, SaveStatus } from './useCorridorSessionOPFS'

/**
 * What the screen can show. Only with `ready` can anything be changed.
 * - `closed`       no stored competition is open, or this browser keeps nothing
 * - `loading`      the file is being read
 * - `ready`        `lost` names the variants that were damaged and left out
 * - `damaged`      offer `startOver`, which keeps a copy of the file
 * - `newer`        a later version of the app wrote the file; nothing can be done here
 * - `unavailable`  the storage did not answer; offer `retry`
 */
export type VariantsState = { readonly status: 'closed' | 'loading' } | VariantsRead

/** What `change` gives: the edit, and a promise whether it got stored. */
export type VariantsChange =
  | (Extract<VariantsEdit, { ok: true }> & { readonly stored: Promise<boolean> })
  | { readonly ok: false; readonly reason: VariantRefusal | 'not-ready' }

/** The variants of the open competition, for the screen that draws the course. */
export interface CourseVariantsStore {
  readonly state: VariantsState
  /** The variants at the time of the call, for code that goes on after an await; null unless `ready`. */
  getVariants: () => CourseVariants | null
  /**
   * Make one of the changes of `variants/variantEdits.ts` and store it:
   * `change((before) => renameVariant(before, id, name))`. The result is valid at once. For
   * Undo keep `getVariants()` from before it and give it to `restore`.
   */
  change: (edit: (before: CourseVariants) => VariantsEdit) => VariantsChange
  /** Store variants as they were earlier (Undo, Redo) or with another one open (`withOpen`). Resolves whether they got stored. */
  restore: (variants: CourseVariants) => Promise<boolean>
  /** Read the file again, after `unavailable`. */
  retry: () => void
  /** After `damaged`, when the user agrees: begin with no variants. The file is copied before anything is written. */
  startOver: () => void
  readonly saveStatus: SaveStatus
  /** Why the latest write failed. Stays until one succeeds, also while it is being tried again. */
  readonly saveProblem: VariantsSaveProblem | null
  /** Store what is still owed; for "save again" and before the page is left. */
  flushVariants: () => Promise<boolean>
  flushVariantsOnUnload: () => void
  hasUnsavedVariants: () => boolean
}

const CLOSED: VariantsState = { status: 'closed' }
const LOADING: VariantsState = { status: 'loading' }

/**
 * The variants of the course in the open competition, from `corridors/variants.json`.
 *
 * It follows the session: the folder is known only once the session is loaded, and null when
 * the competition was closed or deleted, so nothing is written into a deleted one. Another tab
 * cannot write at the same time, because one tab holds the competition and the storage itself
 * refuses writes of the others (`shared-storage/src/competitionTab.ts`).
 */
export function useCourseVariants({ storage, competitionDir, closeIfDeleted }:
  Pick<CorridorSessionStore, 'storage' | 'competitionDir' | 'closeIfDeleted'>,
): CourseVariantsStore {
  const [state, setState] = useState<VariantsState>(CLOSED)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [saveProblem, setSaveProblem] = useState<VariantsSaveProblem | null>(null)
  const [attempt, setAttempt] = useState(0)
  const fileRef = useRef<VariantsFile | null>(null)
  // The state at the time of a call. Two changes in a row must both count, and React may not
  // have rendered between them.
  const stateRef = useRef<VariantsState>(CLOSED)
  const writingRef = useRef(0)

  const show = useCallback((next: VariantsState) => {
    stateRef.current = next
    setState(next)
  }, [])

  useEffect(() => {
    let isCurrent = true
    /** Read the file of this competition; the one before may no longer be written through the hook. */
    const load = async () => {
      fileRef.current = null
      writingRef.current = 0
      setSaveStatus('idle')
      setSaveProblem(null)
      if (!storage || !competitionDir) {
        show(CLOSED)
        return
      }
      show(LOADING)
      try {
        // Not created here: the session has done it, and a deleted competition must not get it back.
        const file = createVariantsFile(storage, await storage.getDirectoryHandle(competitionDir, 'corridors'))
        const read = await file.read()
        if (!isCurrent) return
        fileRef.current = file
        show(read)
      } catch (error) {
        console.error('The variants of the course could not be loaded', error)
        if (isCurrent) show({ status: 'unavailable' })
      }
    }
    void load()
    return () => { isCurrent = false }
  }, [storage, competitionDir, attempt, show])

  /** Wait for a write and report it, unless another competition is open by then. */
  const reported = useCallback(async (file: VariantsFile, write: Promise<VariantsSaveProblem | null>): Promise<boolean> => {
    writingRef.current += 1
    setSaveStatus('saving')
    const problem = await write
    if (fileRef.current === file) {
      writingRef.current -= 1
      setSaveProblem(problem)
      if (writingRef.current === 0) setSaveStatus(problem ? 'failed' : 'saved')
    }
    // Perhaps because the competition was deleted in another tab; then the map closes.
    if (problem) await closeIfDeleted()
    return problem === null
  }, [closeIfDeleted])

  const getVariants = useCallback(
    (): CourseVariants | null => (stateRef.current.status === 'ready' ? stateRef.current.variants : null), [])

  const restore = useCallback(async (variants: CourseVariants): Promise<boolean> => {
    const file = fileRef.current
    const current = stateRef.current
    if (!file || current.status !== 'ready') return false
    // Nothing changed: what is on the device is the same, or on its way.
    if (variants === current.variants) return !file.hasUnsaved() || reported(file, file.flush())
    show({ ...current, variants })
    return reported(file, file.write(variants))
  }, [reported, show])

  const change = useCallback((edit: (before: CourseVariants) => VariantsEdit): VariantsChange => {
    const before = getVariants()
    if (!before) return { ok: false, reason: 'not-ready' }
    const result = edit(before)
    return result.ok ? { ...result, stored: restore(result.variants) } : result
  }, [getVariants, restore])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  const startOver = useCallback(() => {
    if (stateRef.current.status === 'damaged') show({ status: 'ready', variants: NO_VARIANTS, lost: NOTHING_LOST })
  }, [show])

  const hasUnsavedVariants = useCallback(() => fileRef.current?.hasUnsaved() ?? false, [])

  const flushVariants = useCallback(async (): Promise<boolean> => {
    const file = fileRef.current
    return file?.hasUnsaved() ? reported(file, file.flush()) : true
  }, [reported])

  const flushVariantsOnUnload = useCallback(() => fileRef.current?.writeOnUnload(), [])

  return useMemo(() => ({
    state, getVariants, change, restore, retry, startOver, saveStatus, saveProblem,
    flushVariants, flushVariantsOnUnload, hasUnsavedVariants,
  }), [
    state, getVariants, change, restore, retry, startOver, saveStatus, saveProblem,
    flushVariants, flushVariantsOnUnload, hasUnsavedVariants,
  ])
}

