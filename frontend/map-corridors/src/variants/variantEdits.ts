// Every change of the variants of a course, as a pure function: the variants before in, those
// after out. So the history of the drawing can hold them, and going back is storing an older
// value again (`store` of hooks/useCourseVariants.ts).
//
// Nothing to do gives back the very same object, like in the edits of a drawing: there is no
// step for Undo and nothing to save.

import type { CourseDrawing } from '@airq/shared-route-network'
import { readDrawing } from '@airq/shared-project-file/drawing'
import {
  copiedVariantName, freeVariantName, MAX_VARIANTS, MAX_VARIANTS_BYTES, variantsBytes, type CourseVariant, type CourseVariants,
} from '@airq/shared-project-file/variants'

/**
 * Why a change is not possible. Each has its text in `variants.refused`.
 * - `too-many`   `MAX_VARIANTS` are there already
 * - `too-large`  all together would be over `MAX_VARIANTS_BYTES`
 * - `unusable`   the drawing could not be opened again, so it must not look saved
 * - `missing`    the variant is not there (any more)
 */
export type VariantRefusal = 'too-many' | 'too-large' | 'unusable' | 'missing'

/** What a change gives: all variants after it and the one it was about, or why there is none. */
export type VariantsEdit =
  | { readonly ok: true; readonly variants: CourseVariants; readonly variant: CourseVariant }
  | { readonly ok: false; readonly reason: VariantRefusal }

const refused = (reason: VariantRefusal): VariantsEdit => ({ ok: false, reason })
const namesOf = (variants: readonly CourseVariant[]) => variants.map(({ name }) => name)

/** An id no variant has. Short, because nobody else has to find it. */
function newId(variants: readonly CourseVariant[]): string {
  const id = `v-${crypto.randomUUID().slice(0, 8)}`
  return variants.some((variant) => variant.id === id) ? newId(variants) : id
}

/** `variants` with `changed` in place of the one with its id. */
const replaced = ({ variants, open }: CourseVariants, changed: CourseVariant): CourseVariants =>
  ({ open, variants: variants.map((variant) => (variant.id === changed.id ? changed : variant)) })

/** The result for `variants`, unless they are over a limit that `before` was not. */
function within(variants: CourseVariants, variant: CourseVariant): VariantsEdit {
  if (variants.variants.length > MAX_VARIANTS) return refused('too-many')
  return variantsBytes(variants) > MAX_VARIANTS_BYTES ? refused('too-large') : { ok: true, variants, variant }
}

/**
 * A drawing as a variant keeps it: it belongs to no course, and to no variant but itself. Null
 * for one that could not be read back. Checked with the same rules as the reading, which drops
 * such a variant.
 */
const asKept = (drawing: CourseDrawing): CourseDrawing | null => readDrawing({ ...drawing, course: null, variant: undefined }, 'variant').drawing

/** The name offered for a new variant, "Varianta A" with the next free letter; `label` makes it of the letter. */
export function suggestedVariantName({ variants }: CourseVariants, label: (letter: string) => string): string {
  const taken = new Set(namesOf(variants).map((name) => name.toLocaleLowerCase()))
  const letters = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))
  return label(letters.find((letter) => !taken.has(label(letter).toLocaleLowerCase())) ?? 'A')
}

/**
 * "Uložit jako novou": `drawing` as one more variant at the end, which is then the open one.
 * `fallback` is the name for an empty `name`; a taken one gets a number.
 */
export function addVariant(
  before: CourseVariants,
  drawing: CourseDrawing,
  { name, fallback, now = new Date() }: { name: string; fallback: string; now?: Date },
): VariantsEdit {
  if (before.variants.length >= MAX_VARIANTS) return refused('too-many')
  const kept = asKept(drawing)
  if (!kept) return refused('unusable')
  const variant: CourseVariant = {
    id: newId(before.variants),
    name: freeVariantName(name, namesOf(before.variants), fallback),
    savedAt: now.toISOString(),
    drawing: kept,
  }
  return within({ open: variant.id, variants: [...before.variants, variant] }, variant)
}

/** "Uložit": `drawing` into the variant `id`, which is then the open one. */
export function overwriteVariant(before: CourseVariants, id: string, drawing: CourseDrawing, now: Date = new Date()): VariantsEdit {
  const old = before.variants.find((variant) => variant.id === id)
  if (!old) return refused('missing')
  const kept = asKept(drawing)
  if (!kept) return refused('unusable')
  // The same content keeps its time: nothing was saved, so there is nothing to take back.
  if (JSON.stringify(kept) === JSON.stringify(old.drawing)) return { ok: true, variants: withOpen(before, id), variant: old }
  const variant = { ...old, drawing: kept, savedAt: now.toISOString() }
  return within({ ...replaced(before, variant), open: id }, variant)
}

/** The variant `id` under another name. An empty one changes nothing, a taken one gets a number. */
export function renameVariant(before: CourseVariants, id: string, name: string): VariantsEdit {
  const old = before.variants.find((variant) => variant.id === id)
  if (!old) return refused('missing')
  const others = before.variants.filter((variant) => variant !== old)
  const variant = { ...old, name: freeVariantName(name, namesOf(others), old.name) }
  return variant.name === old.name ? { ok: true, variants: before, variant: old } : within(replaced(before, variant), variant)
}

/** A copy of the variant `id` right behind it, "A (kopie)". `word` is the one in the brackets. The open one stays. */
export function duplicateVariant(before: CourseVariants, id: string, word: string, now: Date = new Date()): VariantsEdit {
  const original = before.variants.find((candidate) => candidate.id === id)
  if (!original) return refused('missing')
  const variant: CourseVariant = {
    ...original,
    id: newId(before.variants),
    name: copiedVariantName(original.name, namesOf(before.variants), word),
    savedAt: now.toISOString(),
  }
  return within({ ...before, variants: before.variants.flatMap((other) => (other === original ? [original, variant] : [other])) }, variant)
}

/** All variants without `id`. What is on screen stays, it only belongs to no variant then. */
export function deleteVariant(before: CourseVariants, id: string): VariantsEdit {
  const variant = before.variants.find((candidate) => candidate.id === id)
  if (!variant) return refused('missing')
  return { ok: true, variant, variants: { open: before.open === id ? null : before.open, variants: before.variants.filter((other) => other !== variant) } }
}

/** `id` as the variant that was opened last; null for none. An unknown one is none. */
export function withOpen(before: CourseVariants, id: string | null): CourseVariants {
  const open = before.variants.some((variant) => variant.id === id) ? id : null
  return open === before.open ? before : { ...before, open }
}
