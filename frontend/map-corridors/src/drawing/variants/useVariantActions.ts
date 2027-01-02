import { useCallback, useEffect, useMemo } from 'react'
import { retrySearches, type CourseDrawing } from '@airq/shared-route-network'
import type { CourseVariant, CourseVariants } from '@airq/shared-project-file/variants'
import type { CourseVariantsStore, VariantsState } from '../../hooks/useCourseVariants'
import { withFoundWays } from '../../variants/foundWays'
import { ofVariant, variantOnScreen, type VariantOnScreen } from '../../variants/onScreen'
import {
  addVariant, deleteVariant, duplicateVariant, overwriteVariant, renameVariant, suggestedVariantName, withOpen, type VariantsEdit,
} from '../../variants/variantEdits'
import type { Beside, DrawingStore, StepKind, StepName } from '../drawingStore'
import type { ToastMessage } from '../Toast'
import { useTexts, type TextKey } from '../texts'
import { useVariantTexts } from './useVariantTexts'

/** A step that changes something beside the drawing, and maybe the drawing as well. False when it was not made. */
export type MakeStep = (change: (now: CourseDrawing) => CourseDrawing, name: StepName, beside: Beside) => boolean

/** The variant a change was about, and a promise whether it got to the disk. */
export interface Changed { readonly variant: CourseVariant; readonly stored: Promise<boolean> }

const CLOSED: VariantsState = { status: 'closed' }

/** How the variants are on the disk: written, being written, or a write has failed and nothing newer was stored. */
export type Writing = 'stored' | 'saving' | 'failed'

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
  const writing: Writing = store?.saveStatus === 'saving' ? 'saving' : store?.saveProblem ? 'failed' : 'stored'

  // A variant saved while a way was being searched gets that way as soon as the screen has it.
  // No step: nobody did anything, and going back over the save must still take back the save.
  useEffect(() => {
    if (!store || !all) return
    const filled = withFoundWays(all, drawing)
    if (filled !== all) void store.restore(filled)
  }, [store, all, drawing])

  /** One change of the variants as a step. Gives the variant it was about and whether it gets stored, or null and says why not. */
  const change = useCallback((edit: (before: CourseVariants) => VariantsEdit, what: StepKind, done: TextKey, becomesIt = false): Changed | null => {
    const before = store?.getVariants()
    if (!store || !before) { say({ kind: 'info', text: words.refused('not-ready') }); return null }
    const result = store.change(edit)
    if (!result.ok) { say({ kind: 'info', text: words.refused(result.reason) }); return null }
    const { variant, variants, stored } = result, name: StepName = { what, params: { name: variant.name } }
    const isStep = variants !== before && makeStep((now) => (becomesIt ? ofVariant(now, variant.id) : now), name, { variants: { before, after: variants } })
    void stored.then((isStored) => {
      // A slow disk: meanwhile the user may have gone on, or taken the step back. "Zpět" in the
      // message takes back the last step, so it is offered only while that is this one (2027-01-02).
      const { past } = history.get(), isTakenBack = isStep && !past.some((step) => step.name === name)
      if (isStored && !isTakenBack) say({ kind: 'saved', text: t(done, { name: variant.name }), ...(isStep && past.at(-1)?.name === name && { offer: 'undo' as const }) })
    })
    return { variant, stored }
  }, [store, history, makeStep, say, t, words])

  /** Put a variant on the screen, as one step. */
  const show = useCallback((id: string, what: 'variantOpen' | 'variantRevert'): CourseVariant | null => {
    const before = store?.getVariants(), variant = before?.variants.find((one) => one.id === id)
    if (!store || !before || !variant) return null
    const after = withOpen(before, id), { name } = variant
    // The searches that were not finished when it was saved go on, and it belongs to the course that is there now.
    const isShown = makeStep((now) => ofVariant(retrySearches({ ...variant.drawing, course: now.course }), id), { what, params: { name } }, { variants: { before, after } })
    if (!isShown) return null
    void store.restore(after)
    say({ kind: 'info', text: t(what === 'variantOpen' ? 'variant.opened' : 'variant.reverted', { name }), offer: 'undo' })
    return variant
  }, [store, makeStep, say, t])

  return {
    state, all, on, writing,
    suggested: suggestedVariantName(all ?? { variants: [], open: null }, words.suggested),
    /** Save the screen into the variant on it. */
    saveInto: (): Changed | null => on && change((before) => overwriteVariant(before, on.variant.id, history.get().present), 'variantSave', 'variant.saved', true),
    /** Save the screen, or another drawing, as one more variant. */
    saveNew: (name: string, of: CourseDrawing = history.get().present): Changed | null => {
      const isScreen = of === history.get().present
      return change((before) => {
        const added = addVariant(before, of, { name, fallback: suggestedVariantName(before, words.suggested) })
        // A course that is not on the screen does not become the open variant.
        return added.ok && !isScreen ? { ...added, variants: withOpen(added.variants, before.open) } : added
      }, 'variantNew', 'variant.created', isScreen)
    },
    /** Write once more what did not get to the disk, or wait for what is on its way there. Whether all is stored then. */
    writeAgain: async (): Promise<boolean> => (await store?.flushVariants()) ?? false,
    open: (id: string) => show(id, 'variantOpen'),
    revert: () => on && show(on.variant.id, 'variantRevert'),
    rename: (id: string, name: string) => change((before) => renameVariant(before, id, name), 'variantRename', 'variant.renamed'),
    copy: (id: string) => change((before) => duplicateVariant(before, id, words.copyWord), 'variantCopy', 'variant.copied'),
    remove: (id: string) => change((before) => deleteVariant(before, id), 'variantDelete', 'variant.deleted'),
  }
}
