import { useCallback, useEffect, useMemo } from 'react'
import { retrySearches, type CourseDrawing } from '@airq/shared-route-network'
import type { CourseVariant, CourseVariants } from '@airq/shared-project-file/variants'
import type { CourseVariantsStore, VariantsState } from '../../hooks/useCourseVariants'
import { variantOnScreen, type VariantOnScreen } from '../../variants/onScreen'
import {
  addVariant, deleteVariant, duplicateVariant, overwriteVariant, renameVariant, suggestedVariantName, withOpen, type VariantsEdit,
} from '../../variants/variantEdits'
import type { Beside, DrawingStore, StepKind, StepName } from '../drawingStore'
import type { ToastMessage } from '../Toast'
import { useTexts, type TextKey } from '../texts'
import { useVariantTexts } from './useVariantTexts'

/** A step that changes something beside the drawing, and maybe the drawing as well. False when it was not made. */
export type MakeStep = (change: (now: CourseDrawing) => CourseDrawing, name: StepName, beside: Beside) => boolean

const CLOSED: VariantsState = { status: 'closed' }

/**
 * Everything the screen does with variants. Each change is one step of the history of the
 * drawing, so the one "Zpět" takes back a move of a point as well as a deleted variant; the
 * step keeps all the variants from before it and after it.
 *
 * `say` shows a message. It is called only after the variant is stored: "Uloženo" must be true.
 * When it cannot be stored, the alert of the app over the whole page says why.
 */
export function useVariantActions({ store, history, drawing, makeStep, say }: {
  store: CourseVariantsStore | undefined
  history: DrawingStore
  drawing: CourseDrawing
  makeStep: MakeStep
  say: (message: ToastMessage) => void
}) {
  const { t } = useTexts(), words = useVariantTexts()
  const state = store?.state ?? CLOSED, all = state.status === 'ready' ? state.variants : null
  const on: VariantOnScreen | null = useMemo(() => all && variantOnScreen(all, drawing), [all, drawing])

  // The screen can come to another variant than the open one without opening it: the used
  // course is A, and B was open. Then A is the open one, before the first edit would make it
  // look like an edited B, and saving would write it over B.
  const isOther = all !== null && on !== null && on.variant.id !== all.open
  useEffect(() => {
    if (store && all && on && isOther) void store.restore(withOpen(all, on.variant.id))
  }, [store, all, on, isOther])

  /** One change of the variants as a step. Gives the variant it was about, or null and says why not. */
  const change = useCallback((edit: (before: CourseVariants) => VariantsEdit, what: StepKind, done: TextKey): CourseVariant | null => {
    const before = store?.getVariants()
    if (!store || !before) { say({ kind: 'info', text: words.refused('not-ready') }); return null }
    const result = store.change(edit)
    if (!result.ok) { say({ kind: 'info', text: words.refused(result.reason) }); return null }
    const { name } = result.variant
    if (result.variants !== before) makeStep((now) => now, { what, params: { name } }, { variants: { before, after: result.variants } })
    void result.stored.then((isStored) => { if (isStored) say({ kind: 'saved', text: t(done, { name }), offer: 'undo' }) })
    return result.variant
  }, [store, makeStep, say, t, words])

  /** Put a variant on the screen, as one step. */
  const show = useCallback((id: string, what: 'variantOpen' | 'variantRevert'): CourseVariant | null => {
    const before = store?.getVariants(), variant = before?.variants.find((one) => one.id === id)
    if (!store || !before || !variant) return null
    const after = withOpen(before, id), { name } = variant
    // The searches that were not finished when it was saved go on, and it belongs to the course that is there now.
    const isShown = makeStep((now) => retrySearches({ ...variant.drawing, course: now.course }), { what, params: { name } }, { variants: { before, after } })
    if (!isShown) return null
    void store.restore(after)
    say({ kind: 'info', text: t(what === 'variantOpen' ? 'variant.opened' : 'variant.reverted', { name }), offer: 'undo' })
    return variant
  }, [store, makeStep, say, t])

  return {
    state, all, on,
    suggested: suggestedVariantName(all ?? { variants: [], open: null }, words.suggested),
    /** Save the screen into the variant on it. */
    saveInto: (): boolean => on !== null && change((before) => overwriteVariant(before, on.variant.id, history.get().present), 'variantSave', 'variant.saved') !== null,
    /** Save the screen, or another drawing, as one more variant. */
    saveNew: (name: string, of: CourseDrawing = history.get().present): CourseVariant | null =>
      change((before) => {
        const added = addVariant(before, of, { name, fallback: suggestedVariantName(before, words.suggested) })
        // A course that is not on the screen does not become the open variant.
        return added.ok && of !== history.get().present ? { ...added, variants: withOpen(added.variants, before.open) } : added
      }, 'variantNew', 'variant.created'),
    open: (id: string) => show(id, 'variantOpen'),
    revert: () => on && show(on.variant.id, 'variantRevert'),
    rename: (id: string, name: string) => change((before) => renameVariant(before, id, name), 'variantRename', 'variant.renamed'),
    copy: (id: string) => change((before) => duplicateVariant(before, id, words.copyWord), 'variantCopy', 'variant.copied'),
    remove: (id: string) => change((before) => deleteVariant(before, id), 'variantDelete', 'variant.deleted'),
  }
}
