// Drawing a course for ultralights by the rules of LAA (2027-01-02): kilometres and km/h alone,
// the Czech names of the points, and what the course breaks. The same things are checked in a
// rally, where nothing may change.

import { act, cleanup, fireEvent, renderHook, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Discipline } from '@airq/shared-discipline'
import { METRES_PER_NM, type CourseDrawing } from '@airq/shared-route-network'
import { breachesOf } from '../courseCheck'
import { speedKey, speedOf } from '../legNumbers'
import { stepText } from '../stepText'
import { textsFor } from '../texts'
import { useRemembered } from '../useRemembered'
import { tell } from '../wording'
import { clickMap, fakeMap, hoverMap, resetFakeMap } from './support/fakeMap'
import { button, openDrawing, row, rows, said, through } from './support/screen'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(cleanup)

const LAA = { kind: 'laa' } as const
/** 11.12 km to the north, 7.15 km to the east, and a leg back over the first one. */
const TWICE: CourseDrawing = { ...through([[15, 50], [15, 50.1], [15.1, 50.1], [14.95, 50.05]]), rules: LAA }
/** The first leg has 1.11 km. */
const SHORT: CourseDrawing = { ...through([[15, 50], [15, 50.01], [15.05, 50.11]]), rules: LAA }
const ul = { discipline: 'ul', ulClass: 'B' } as const
const plain = (text: string | null) => text!.replace(/\u00A0/g, ' ')

describe('the texts of a discipline', () => {
  const cz = textsFor('cz', false, 'ul'), rally = textsFor('cz', false), english = textsFor('en', false, 'ul')

  it('give ultralights kilometres to two places and no miles', () => {
    expect([cz.length(7416), cz.km(7416), cz.addedKm(-7416), english.length(7416)].map(plain)).toEqual(['7,42 km', '7,42 km', '−7,42 km', '7.42 km'])
    expect(cz.lengths(7416)).toHaveLength(1)
  })

  it('give the others what they always had', () => {
    expect([rally.length(7416), rally.km(7416), rally.addedKm(7416)]).toEqual(['7,4\u00A0km · 4,0\u00A0NM', '7,4\u00A0km', '+7,4\u00A0km'])
    expect(textsFor('en', false, 'precision').length(7416)).toBe('7.4\u00A0km · 4.0\u00A0NM')
    expect(rally.t('list.total', { length: rally.length(7416) })).toBe('Celkem 7,4\u00A0km · 4,0\u00A0NM')
  })

  it('call the points as the discipline does, in Czech only', () => {
    expect([cz, english, rally].map(({ pointName }) => ['SP', 'TP 4', 'FP'].map(pointName))).toEqual([['VBT', 'OB 4', 'KBT'], ['SP', 'TP 4', 'FP'], ['SP', 'TP 4', 'FP']])
    expect(cz.t('open.missing')).toMatch(/VBT, KBT/)
    expect(rally.t('open.missing')).toMatch(/SP, FP/)
  })

  it('translate the points of a step, but never the name of a variant', () => {
    expect(stepText({ what: 'move', params: { name: 'TP 2' } }, cz)).toContain('OB 2')
    expect(stepText({ what: 'variantDelete', params: { name: 'SP' } }, cz)).not.toContain('VBT')
  })
})

describe('what a course breaks, in words', () => {
  const names = ['VBT', 'OB 1', 'OB 2', 'OB 3', 'OB 4', 'OB 5'], cz = textsFor('cz', false, 'ul'), rally = textsFor('cz', false)
  const twice = { rule: 'flownTwice', article: '2.10.3(c)', legs: [0, 4], at: [15, 50], apartM: 322, alongFeatures: false } as const

  it('is as it always was by the FAI rules', () => {
    expect(tell({ rule: 'legMinNm', at: 0, value: 1.52, limit: 2.5 } as never, names, rally)).toBe('Krátký úsek: 1,5 NM, nejméně 2,5')
    expect(tell({ rule: 'totalMaxNm', value: 130.04, limit: 120 } as never, names, rally)).toBe('Dlouhá trať: 130,0 NM, nejvýš 120')
  })

  it('has lengths in kilometres for ultralights, own limits as well', () => {
    expect(plain(tell({ rule: 'legMin', article: '2.8.7(f)(4)', at: 0, valueM: 4620, limitM: 5000 }, names, cz))).toBe('Krátký úsek: 4,62 km, nejméně 5 km')
    expect(plain(tell({ rule: 'legMinNm', at: 0, value: 4620 / METRES_PER_NM, limit: 5000 / METRES_PER_NM } as never, names, cz))).toBe('Krátký úsek: 4,62 km, nejméně 5 km')
    expect(tell({ rule: 'otherPointsMax', article: '2.8.7(f)(1)', value: 9, limit: 8 }, names, cz)).toBe('Moc otočných bodů: 9, mimo VBT a KBT nejvýš 8')
  })

  it('names both legs that come near each other', () => {
    expect(plain(tell(twice, names, cz))).toBe('Úsek VBT → OB 1 se blíží úseku OB 4 → OB 5 na 320 m, mají být od sebe aspoň 500 m')
    expect(tell({ ...twice, apartM: 9 }, names, cz)).toMatch(/^Úsek VBT → OB 1 kříží úsek OB 4 → OB 5/)
    expect(tell({ ...twice, legs: [2, 2], apartM: null }, names, cz)).toMatch(/^Úsek OB 2 → OB 3 se vrací k sobě/)
    expect(tell({ ...twice, alongFeatures: true }, names, cz)).toMatch(/Pro dva úseky podél silnic nebo řek to pravidla neříkají jasně\.$/)
  })

  // "5,00 km, nejméně 5 km" would be read as a fault of the app.
  it('leaves out a length that reads the same as its own limit', () => {
    const of = (latitude: number) => ({ ...through([[15, 50], [15, 50 + latitude]]), rules: { kind: 'own', limits: { legMinNm: 5000 / METRES_PER_NM } } }) as unknown as CourseDrawing
    /** 4.997 km and 4.9 km. */
    const same = of(0.04494), shorter = of(0.04407)
    expect([same, shorter].map((drawing) => breachesOf(drawing, ul)!.length)).toEqual([0, 1])
    expect(breachesOf(same, { discipline: 'rally', ulClass: 'B' })).toHaveLength(1)
  })
})

describe('the drawing of a course for ultralights', () => {
  it('has kilometres and the Czech names in the list, and the map its scale in kilometres', () => {
    openDrawing({ ...ul, initial: TWICE })
    expect(rows().filter((text) => text.includes('→')).map((text) => text.slice(0, 11))).toEqual(['VBT → OB 1', 'OB 1 → OB 2', 'OB 2 → KBT'].map((name) => expect.stringContaining(name.slice(0, 10))))
    expect(row('VBT → OB 1')).toHaveTextContent(/11,1\d km/)
    expect(screen.getByText(/^Celkem/)).toHaveTextContent(/^Celkem \d+,\d\d km$/)
    expect(document.body).not.toHaveTextContent(/\bNM\b|\bTP \d|\bSP\b|\bFP\b/)
    expect(fakeMap.scale).toEqual({ unit: 'metric' })
  })

  it('and a rally has nautical miles everywhere it had them', () => {
    openDrawing({ initial: { ...TWICE, rules: null } })
    expect(row('SP → TP 1')).toHaveTextContent(/11,1 km6,0 NM/)
    expect(screen.getByText(/^Celkem/)).toHaveTextContent(/^Celkem \d+,\d km · \d+,\d NM$/)
    expect(fakeMap.scale).toEqual({ unit: 'nautical' })
    expect(document.body).not.toHaveTextContent(/VBT|OB \d|KBT/)
  })

  it('shows a mouse the length of the next leg in kilometres', async () => {
    openDrawing({ ...ul, initial: { ...TWICE, rules: null } })
    await hoverMap([15.2, 50.2])
    expect(screen.getByTestId('next-leg')).toHaveTextContent(/^\d+,\d\d km$/)
  })

  it('says the Czech name of an added point', () => {
    openDrawing(ul)
    clickMap([15, 50])
    expect(said()).toContain('VBT')
  })

  it('takes the speed in km/h and never one remembered in knots', () => {
    localStorage.setItem('airq.drawing.speedKt', '70')
    openDrawing({ ...ul, initial: TWICE })
    const speed = screen.getByRole('textbox', { name: 'Rychlost' })
    expect(speed).toHaveValue('')
    fireEvent.change(speed, { target: { value: '40' } })
    expect(screen.getByText('50 až 300 km/h')).toBeInTheDocument()
    fireEvent.change(speed, { target: { value: '100' } })
    // 11.12 km at 100 km/h.
    expect(row('VBT → OB 1')).toHaveTextContent(/6:4\d/)
    expect(localStorage.getItem('airq.drawing.speedKt')).toBe('70')
  })
})

describe('a speed in the browser', () => {
  it('is read again when the unit changes under an open drawing', () => {
    localStorage.setItem('airq.drawing.speedKt', '70')
    const { result, rerender } = renderHook(({ discipline }: { discipline: Discipline }) => useRemembered(speedKey(discipline), (stored) => speedOf(stored, discipline)), { initialProps: { discipline: 'rally' } })
    expect(result.current[0]).toBe(70)
    rerender({ discipline: 'ul' })
    expect(result.current[0]).toBeNull()
    act(() => result.current[1](110))
    rerender({ discipline: 'rally' })
    expect(result.current[0]).toBe(70)
    expect(localStorage.getItem('airq.drawing.speedKmh')).toBe('110')
  })
})

describe('the rules of LAA in the list', () => {
  const list = () => within(screen.getByRole('list'))

  it('say at the leg what is short for class B, with the article, and nothing for class A', () => {
    openDrawing({ ...ul, initial: SHORT })
    const line = list().getByText(/^Krátký úsek: 1,11.km, nejméně 5.km/)
    expect(line).toHaveTextContent(/čl\. 2\.8\.7\(f\)\(4\)$/)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    cleanup()
    openDrawing({ discipline: 'ul', ulClass: 'A', initial: SHORT })
    expect(screen.queryByText(/^Krátký úsek/)).toBeNull()
    expect(screen.getByText('Trať odpovídá pravidlům LAA ČR, třída A.')).toBeInTheDocument()
  })

  it('say at both legs that they come near each other, in either class, and lead to the place', () => {
    for (const ulClass of ['A', 'B'] as const) {
      openDrawing({ discipline: 'ul', ulClass, initial: TWICE })
      expect(list().getAllByText(/^Úsek VBT → OB 1 kříží úsek OB 2 → KBT/)).toHaveLength(2)
      fireEvent.click(list().getAllByRole('button', { name: /^Ukázat místo: Úsek VBT → OB 1/ })[0])
      // The place is in view already, and the plus of the selected leg marks it.
      expect(screen.getAllByTestId('marker').map((marker) => marker.dataset.at)).toContainEqual(expect.stringMatching(/^15\.000 50\.06\d$/))
      expect(row('OB 2 → KBT')).toHaveAttribute('aria-expanded', 'true')
      cleanup()
    }
  })

  it('never stop the course from being used', () => {
    const { onApply } = openDrawing({ ...ul, initial: SHORT })
    fireEvent.click(button(/^Použít/))
    expect(onApply).toHaveBeenCalledTimes(1)
  })
})
