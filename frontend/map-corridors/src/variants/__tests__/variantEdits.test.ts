/** The changes of the variants: names, limits, which one is open, and that going back is possible. */
import { describe, expect, it } from 'vitest'
import { appendPoint, EMPTY_DRAWING, movePoint, type CourseDrawing } from '@airq/shared-route-network'
import {
  MAX_VARIANT_NAME, MAX_VARIANTS, MAX_VARIANTS_BYTES, NO_VARIANTS, readStoredVariants, storedVariants, type CourseVariants,
} from '@airq/shared-project-file/variants'
import {
  addVariant, deleteVariant, duplicateVariant, overwriteVariant, renameVariant, suggestedVariantName, withOpen, type VariantsEdit,
} from '../variantEdits'

const NOW = new Date('2027-01-01T10:00:00.000Z')
const LATER = new Date('2027-01-01T11:00:00.000Z')
const DRAWING = [[14, 50], [14.1, 50.1]].reduce<CourseDrawing>(
  (made, [lng, lat], i) => appendPoint(made, { id: `p${i}`, at: [lng, lat] }), EMPTY_DRAWING)
const OTHER = movePoint(DRAWING, 'p1', [14.2, 50.2])
/** A drawing of about `bytes`, made large by a recorded leg. */
const large = (bytes: number): CourseDrawing => ({
  ...DRAWING,
  legs: [{ ...DRAWING.legs[0], line: [DRAWING.points[0].at, DRAWING.points[1].at, ...Array.from({ length: Math.ceil(bytes / 24) }, () => [14.1234567, 50.1234567] as const), DRAWING.points[1].at] }],
})

/** The result of an edit that has to work. */
function done(edit: VariantsEdit) {
  if (!edit.ok) throw new Error(`refused: ${edit.reason}`)
  return edit
}
const add = (before: CourseVariants, name: string, drawing = DRAWING) =>
  done(addVariant(before, drawing, { name, fallback: 'Varianta A', now: NOW })).variants
const names = ({ variants }: CourseVariants) => variants.map(({ name }) => name)
const AB = add(add(NO_VARIANTS, 'A'), 'B', OTHER)
const [a, b] = AB.variants

describe('a new variant', () => {
  it('comes last, is the open one, and belongs to no course', () => {
    const { variants, variant } = done(addVariant(AB, { ...DRAWING, course: 'abc' }, { name: 'C', fallback: 'X', now: LATER }))
    expect(names(variants)).toEqual(['A', 'B', 'C'])
    expect(variants.open).toBe(variant.id)
    expect(variant).toEqual({ id: expect.stringMatching(/^v-/), name: 'C', savedAt: LATER.toISOString(), drawing: { ...DRAWING, course: null } })
    expect(new Set(variants.variants.map(({ id }) => id)).size).toBe(3)
  })

  it('has a clean name of its own', () => {
    const made = ['  A\n po   silnici ', 'a PO silnici', '', 'x'.repeat(200)].reduce((all, name) => add(all, name), NO_VARIANTS)
    expect(names(made)).toEqual(['A po silnici', 'a PO silnici (2)', 'Varianta A', 'x'.repeat(MAX_VARIANT_NAME)])
  })

  it('is offered the next free letter', () => {
    const label = (letter: string) => `Varianta ${letter}`
    expect(suggestedVariantName(NO_VARIANTS, label)).toBe('Varianta A')
    expect(suggestedVariantName(add(add(NO_VARIANTS, 'varianta a'), 'Varianta C'), label)).toBe('Varianta B')
  })

  it(`is refused above ${MAX_VARIANTS}, and above the size of all together`, () => {
    const full = Array.from({ length: MAX_VARIANTS }).reduce<CourseVariants>((all) => add(all, 'A'), NO_VARIANTS)
    expect(addVariant(full, DRAWING, { name: 'A', fallback: 'A' })).toEqual({ ok: false, reason: 'too-many' })
    expect(duplicateVariant(full, full.variants[0].id, 'kopie')).toEqual({ ok: false, reason: 'too-many' })

    const half = add(NO_VARIANTS, 'A', large(MAX_VARIANTS_BYTES * 0.55))
    expect(addVariant(half, large(MAX_VARIANTS_BYTES * 0.55), { name: 'B', fallback: 'B' })).toEqual({ ok: false, reason: 'too-large' })
    expect(duplicateVariant(half, half.variants[0].id, 'kopie')).toEqual({ ok: false, reason: 'too-large' })
    const small = add(half, 'B')
    expect(overwriteVariant(small, small.variants[1].id, large(MAX_VARIANTS_BYTES * 0.55))).toEqual({ ok: false, reason: 'too-large' })
  })

  it('is refused when it could not be opened again', () => {
    const broken = { ...DRAWING, points: [{ id: 'p0', at: [Number.NaN, 50] }] } as unknown as CourseDrawing
    expect(addVariant(AB, broken, { name: 'C', fallback: 'C' })).toEqual({ ok: false, reason: 'unusable' })
    expect(overwriteVariant(AB, a.id, broken)).toEqual({ ok: false, reason: 'unusable' })
  })
})

describe('a variant that is there', () => {
  it('takes a new drawing, keeps its name and place, and becomes the open one', () => {
    const { variants } = done(overwriteVariant(AB, a.id, OTHER, LATER))
    expect(variants).toEqual({ open: a.id, variants: [{ ...a, drawing: OTHER, savedAt: LATER.toISOString() }, b] })
    // The same drawing again is no change, so no step back and no new time.
    expect(done(overwriteVariant(variants, a.id, { ...OTHER, course: 'abc' }, NOW)).variants).toBe(variants)
  })

  it('gets another name, but not one that is taken', () => {
    expect(names(done(renameVariant(AB, a.id, ' po vodě ')).variants)).toEqual(['po vodě', 'B'])
    expect(names(done(renameVariant(AB, a.id, 'b')).variants)).toEqual(['b (2)', 'B'])
    for (const same of ['', '  ', 'A']) expect(done(renameVariant(AB, a.id, same)).variants).toBe(AB)
    expect(names(done(renameVariant(AB, a.id, 'a')).variants)).toEqual(['a', 'B'])
  })

  it('is copied right behind itself; the open one stays', () => {
    const once = done(duplicateVariant(AB, a.id, 'kopie', LATER))
    expect(names(once.variants)).toEqual(['A', 'A (kopie)', 'B'])
    expect(once.variant).toEqual({ ...a, id: once.variant.id, name: 'A (kopie)', savedAt: LATER.toISOString() })
    expect(once.variant.id).not.toBe(a.id)
    expect(once.variants.open).toBe(b.id)
    const twice = done(duplicateVariant(once.variants, once.variant.id, 'kopie'))
    expect(names(done(duplicateVariant(twice.variants, a.id, 'kopie')).variants)).toEqual(['A', 'A (kopie) (3)', 'A (kopie)', 'A (kopie) (2)', 'B'])
  })

  it('has a whole word in the brackets also when its name is the longest possible', () => {
    const long = add(NO_VARIANTS, 'x'.repeat(MAX_VARIANT_NAME))
    const name = done(duplicateVariant(long, long.variants[0].id, 'kopie')).variant.name
    expect(name).toBe(`${'x'.repeat(MAX_VARIANT_NAME - 8)} (kopie)`)
  })

  it('is deleted; then no variant is open if it was that one', () => {
    expect(done(deleteVariant(AB, b.id)).variants).toEqual({ open: null, variants: [a] })
    expect(done(deleteVariant(AB, a.id))).toMatchObject({ variant: a, variants: { open: b.id, variants: [b] } })
  })

  it('is refused by every change when it is gone', () => {
    const gone = { ok: false, reason: 'missing' }
    expect([
      overwriteVariant(AB, 'x', DRAWING), renameVariant(AB, 'x', 'C'), duplicateVariant(AB, 'x', 'kopie'), deleteVariant(AB, 'x'),
    ]).toEqual([gone, gone, gone, gone])
  })
})

it('another one is open only when it exists', () => {
  expect(withOpen(AB, a.id)).toEqual({ ...AB, open: a.id })
  expect(withOpen(AB, 'x').open).toBeNull()
  expect(withOpen(AB, b.id)).toBe(AB)
})

it('no change touches what was before, so going back is putting it back', () => {
  const before = structuredClone(AB)
  const steps = [
    addVariant(AB, DRAWING, { name: 'C', fallback: 'C' }), overwriteVariant(AB, a.id, OTHER), renameVariant(AB, a.id, 'C'),
    duplicateVariant(AB, a.id, 'kopie'), deleteVariant(AB, a.id),
  ]
  expect(steps.every(({ ok }) => ok)).toBe(true)
  expect(AB).toEqual(before)
})

it('what the changes make is read back from the file unchanged', () => {
  const all = [done(duplicateVariant(AB, a.id, 'kopie')).variants, done(overwriteVariant(AB, a.id, OTHER)).variants]
  for (const variants of all) {
    expect(readStoredVariants(JSON.parse(JSON.stringify(storedVariants(variants))))).toMatchObject({ status: 'ok', content: variants, problems: [] })
  }
})
