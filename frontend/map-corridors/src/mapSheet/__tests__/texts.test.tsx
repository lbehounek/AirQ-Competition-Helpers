import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../../contexts/I18nContext'
import { drawingOverlays } from '../print/drawingOnSheet'
import cs from '../locales/cs.json'
import en from '../locales/en.json'
import { PrintChoice } from '../PrintChoice'
import { sheetTextsFor } from '../texts'
import { DISCIPLINE_CONFIGS } from '@airq/shared-route-core'
import { through } from '../../drawing/__tests__/support/screen'
import { SLANY_COURSE, SLANY_SHEET } from './support/slany'

afterEach(cleanup)

describe('the texts of the sheet', () => {
  it('are the same ones in both languages, with the same things to fill in', () => {
    expect(Object.keys(en)).toEqual(Object.keys(cs))
    const blanks = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((found) => found[1]).sort()
    for (const key of Object.keys(cs) as (keyof typeof cs)[]) expect(blanks(en[key]), key).toEqual(blanks(cs[key]))
  })

  it('address the Czech user formally', () => {
    // "Tiskni", "zkus", "posuň": the familiar forms this app never uses.
    expect(Object.values(cs).join(' ')).not.toMatch(/\b(tiskni|zkus|posuň|táhni|zavři|nakresli)\b/i)
  })

  it('name a sheet by its paper, scale and what it covers', () => {
    const texts = sheetTextsFor('cz')
    expect(texts.labelOf(SLANY_SHEET)).toBe('A4 · 1 : 200\u00A0000 · 57 × 40 km')
    expect(texts.labelOf({ ...SLANY_SHEET, paper: 'a3', orientation: 'portrait', scale: 50_000 })).toBe('A3 · 1 : 50\u00A0000 · 14 × 21 km')
  })

  it('list names as a sentence does, one or several', () => {
    const cz = sheetTextsFor('cz'), english = sheetTextsFor('en')
    expect(cz.counted('found.outside', ['TP 3'])).toBe('TP 3 leží mimo list.')
    expect(cz.counted('found.outside', ['TP 2', 'TP 3', 'FP'])).toBe('Mimo list leží TP 2, TP 3 a FP.')
    expect(english.counted('found.margin', ['SP', 'TP 1'])).toBe('SP and TP 1 are in the margin of the sheet.')
    expect(cz.decimal(2.5)).toBe('2,5')
    expect(english.decimal(2.5)).toBe('2.5')
  })
})

describe('what the print of the photo map asks when there is a sheet', () => {
  it('offers the sheet first and the whole course second, and can be left', () => {
    const onChoose = vi.fn(), onClose = vi.fn()
    localStorage.setItem('app-locale', 'cz')
    render(<I18nProvider><PrintChoice sheet={SLANY_SHEET} onChoose={onChoose} onClose={onClose} /></I18nProvider>)
    expect(screen.getByRole('dialog', { name: 'Co chcete vytisknout?' })).toBeVisible()
    const sheet = screen.getByRole('button', { name: /^List mapy A4 · 1 : 200.000 · 57 × 40 km/ })
    expect(sheet).toHaveFocus()
    fireEvent.click(sheet)
    expect(onChoose).toHaveBeenLastCalledWith('sheet')
    fireEvent.click(screen.getByRole('button', { name: /^Celou trať na A4/ }))
    expect(onChoose).toHaveBeenLastCalledWith('course')
    fireEvent.click(screen.getByRole('button', { name: 'Zrušit' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('a drawing on the printed sheet', () => {
  const drawing = through(SLANY_COURSE.map(({ at }) => at))

  it('is its legs and its points with their names', () => {
    const { overlays, courseCredit, points } = drawingOverlays(drawing, null)
    // The names go onto the page beside the points, not above them where the map library writes.
    expect(overlays[1].layout).toEqual({ 'text-field': '' })
    expect(points.map(({ name }) => name)).toEqual(['SP', 'TP 1', 'TP 2', 'TP 3', 'TP 4', 'TP 5', 'TP 6', 'TP 7', 'TP 8', 'FP'])
    // The first and the last point have one leg, the others two.
    expect(points.map(({ towards }) => towards.length)).toEqual([1, 2, 2, 2, 2, 2, 2, 2, 2, 1])
    expect(overlays.map(({ id }) => id)).toEqual(['uploaded-geojson', 'exact-points'])
    expect(overlays[1].data.features.map(({ properties }) => properties!.name)).toEqual(['SP', 'TP 1', 'TP 2', 'TP 3', 'TP 4', 'TP 5', 'TP 6', 'TP 7', 'TP 8', 'FP'])
    expect(overlays[0].data.features).toHaveLength(9)
    // Straight legs are drawn from nobody's data.
    expect(courseCredit).toBeUndefined()
  })

  it('has its corridors under the course when they are asked for', () => {
    const { overlays } = drawingOverlays(drawing, DISCIPLINE_CONFIGS.rally)
    expect(overlays.map(({ id }) => id)).toEqual(['sheet-corridors', 'uploaded-geojson', 'exact-points'])
    expect(overlays[0].data.features.length).toBeGreaterThan(9)
  })

  it('credits OpenStreetMap for a leg along a road', () => {
    const along = through(SLANY_COURSE.map(({ at }) => at), { 0: { along: 'road' } })
    expect(drawingOverlays(along, null).courseCredit).toContain('OpenStreetMap')
  })
})
