// The map sheet of a competition of ultralights (2027-01-02): the margin in kilometres over the
// same stored nautical miles, the Czech names of the points, and one scale bar on the page.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../../contexts/I18nContext'
import { resetFakeMap } from '../../drawing/__tests__/support/fakeMap'
import { openDrawing, through } from '../../drawing/__tests__/support/screen'
import { marginShown, marginStored, marginUnitOf, maxMarginShown } from '../marginUnit'
import { PrintChoice } from '../PrintChoice'
import { pageFor, type PageWords } from '../print/drawPage'
import { drawingOverlays } from '../print/drawingOnSheet'
import { planPage } from '../print/pagePlan'
import { pageWords } from '../print/useSheetPrint'
import { sheetTextsFor } from '../texts'
import type { MapSheet } from '../types'
import { SLANY_COURSE, SLANY_SHEET } from './support/slany'

vi.mock('../../mapEngine', async () => (await import('../../drawing/__tests__/support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(cleanup)

const slany = () => through(SLANY_COURSE.map(({ at }) => at))
const km = marginUnitOf('ul'), nm = marginUnitOf('rally')

describe('the unit of the margin', () => {
  it('is the kilometre for ultralights, and the nautical mile as before for the others', () => {
    expect(km).toMatchObject({ name: 'km', step: 1, marks: [0, 5, 10, 15] })
    expect(marginUnitOf('precision')).toBe(nm)
    expect(nm).toMatchObject({ name: 'NM', step: 0.5, marks: [0, 2, 4, 6, 8, 10] })
    expect([maxMarginShown(km), maxMarginShown(nm)]).toEqual([18, 10])
  })

  it('comes back from the stored miles as it was chosen', () => {
    for (let chosen = 0; chosen <= 18; chosen += 1) expect(marginShown(marginStored(chosen, km), km)).toBe(chosen)
    for (let chosen = 0; chosen <= 10; chosen += 0.5) expect(marginStored(chosen, nm)).toBe(chosen)
    expect(marginStored(5, km)).toBeCloseTo(5 / 1.852, 12)
  })

  it('is named with the margin', () => {
    expect(['ul', 'rally', 'precision'].map((discipline) => sheetTextsFor('cz', discipline as 'ul').margin(2))).toEqual(['3,7\u00A0km', '2\u00A0NM', '2\u00A0NM'])
  })
})

describe('the sheet in the drawing of a course for ultralights', () => {
  const open = (props: Parameters<typeof openDrawing>[0] = {}) => {
    const onSheet = vi.fn<(sheet: MapSheet | null) => unknown>()
    openDrawing({ discipline: 'ul', onSheet, ...props })
    fireEvent.click(screen.getByTestId('map-sheet-tool'))
    return { onSheet, panel: within(screen.getByTestId('map-sheet-panel')) }
  }

  it('of 2 NM is shown as 3,7 km and is not written again', async () => {
    const { onSheet, panel } = open({ sheet: SLANY_SHEET, initial: slany() })
    expect(panel.getByText('Volný okraj u hrany: 3,7 km')).toBeVisible()
    expect(panel.getByRole('slider')).toHaveAttribute('aria-valuetext', '3.7 km')
    expect(screen.getByTestId('map-sheet-panel')).not.toHaveTextContent('NM')
    expect(onSheet).not.toHaveBeenCalled()
    fireEvent.change(panel.getByRole('slider'), { target: { value: 5 } })
    await waitFor(() => expect(onSheet).toHaveBeenCalledTimes(1))
    expect(onSheet.mock.lastCall![0]).toEqual({ ...SLANY_SHEET, marginNm: expect.closeTo(5 / 1.852, 9) })
    expect(panel.getByText('Volný okraj u hrany: 5 km')).toBeVisible()
  })

  it('begins with the scale of the maps of LAA and whole kilometres', async () => {
    const { onSheet, panel } = open({ initial: slany() })
    await waitFor(() => expect(onSheet).toHaveBeenCalled())
    expect(onSheet.mock.lastCall![0]).toMatchObject({ scale: 200_000, paper: 'a4', marginNm: expect.closeTo(4 / 1.852, 9) })
    expect(panel.getByText(/^Pravidla LAA počítají s mapou 1 : 200.000\.$/)).toBeVisible()
  })

  it('says nothing of LAA in a rally', () => {
    const { panel } = open({ discipline: 'rally', sheet: SLANY_SHEET })
    expect(panel.queryByText(/LAA/)).toBeNull()
    expect(panel.getByText('Volný okraj u hrany: 2 NM')).toBeVisible()
  })

  it('names the points off the sheet as the discipline does', () => {
    open({ sheet: { ...SLANY_SHEET, lng: 14.3 }, initial: slany() })
    expect(screen.getByTestId('map-sheet-findings')).toHaveTextContent(/OB 3/)
    expect(screen.getByTestId('map-sheet-findings')).not.toHaveTextContent(/TP/)
  })
})

describe('the printed page', () => {
  /** Everything written on the page, and the height of the white card with the scale in millimetres. */
  function written(words: PageWords) {
    const texts: string[] = [], rects: number[][] = []
    const known: Record<string, unknown> = { fillText: (text: string) => texts.push(text), measureText: () => ({ width: 100 }), fillRect: (...rect: number[]) => rects.push(rect) }
    const ctx = new Proxy(known, { get: (target, key: string) => target[key] ?? (() => {}) }) as unknown as CanvasRenderingContext2D
    const plan = planPage(SLANY_SHEET)
    pageFor(plan, SLANY_SHEET.scale, words).finish!(ctx, 'credits')
    // The four white edges come first, then the card.
    return { texts, cardMm: rects[4][3] / plan.perMm }
  }
  const wordsOf = (discipline: 'ul' | 'rally' | 'precision') => pageWords(sheetTextsFor('cz', discipline), SLANY_SHEET, null)

  it('has one bar in kilometres for ultralights, and both with the same card as before for the others', () => {
    const ul = written(wordsOf('ul'))
    expect(ul.texts.filter((text) => /\u00A0(km|NM)$/.test(text))).toEqual([expect.stringMatching(/^\d+\u00A0km$/)])
    expect(ul.cardMm).toBeCloseTo(11.7, 6)
    for (const words of [wordsOf('rally'), wordsOf('precision'), { scale: '1 : 200 000', caption: '' }]) {
      const { texts, cardMm } = written(words)
      expect(texts.filter((text) => /\u00A0(km|NM)$/.test(text))).toEqual([expect.stringMatching(/km$/), expect.stringMatching(/NM$/)])
      expect(cardMm).toBeCloseTo(17.5, 6)
    }
  })

  it('has the names of the points in the language of the app', () => {
    const named = (locale: 'cz' | 'en', discipline: 'ul' | 'rally') => {
      const { points, overlays } = drawingOverlays(slany(), null, sheetTextsFor(locale, discipline).pointName)
      expect(overlays[1].data.features.map(({ properties }) => properties!.name)).toEqual(points.map(({ name }) => name))
      return [points[0].name, points[4].name, points.at(-1)!.name]
    }
    expect(named('cz', 'ul')).toEqual(['VBT', 'OB 4', 'KBT'])
    expect(named('en', 'ul')).toEqual(['SP', 'TP 4', 'FP'])
    expect(named('cz', 'rally')).toEqual(['SP', 'TP 4', 'FP'])
  })

  it('is described with the bars it will have', () => {
    const ask = (discipline?: 'ul') => render(<I18nProvider><PrintChoice sheet={SLANY_SHEET} discipline={discipline} onChoose={() => {}} onClose={() => {}} /></I18nProvider>)
    ask()
    expect(screen.getByText('Přesně výřez listu ve skutečném měřítku, s měřítkem v km a NM. Soubor PDF.')).toBeInTheDocument()
    cleanup()
    ask('ul')
    expect(screen.getByText('Přesně výřez listu ve skutečném měřítku, s měřítkem v km. Soubor PDF.')).toBeInTheDocument()
  })
})
