// The choice of rules for ultralights (2027-01-02): what the window offers in which discipline,
// and own limits, which are typed in kilometres and stored in nautical miles.

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DISCIPLINES, type Discipline, type UlClass } from '@airq/shared-discipline'
import { FAI_RULES, limitsOf, METRES_PER_NM, ownRulesFrom, type ChosenRules } from '@airq/shared-route-network'
import { CompetitionKindContext } from '../../contexts/competitionKind'
import { I18nProvider } from '../../contexts/I18nContext'
import { RulesDialog } from '../RulesDialog'
import { rulesName, setOf } from '../wording'
import cs from '../locales/cs.json'

const t = ((key: string) => (cs as Record<string, string>)[key]) as never

describe('the rules a course is checked against', () => {
  it('have a name for each choice', () => {
    expect([null, { kind: 'laa' }, { kind: 'fai', discipline: 'rally' }, { kind: 'own', limits: FAI_RULES.rally }].map((rules) => [setOf(rules as never), rulesName(rules as never, t)]))
      .toEqual([['off', 'vypnuto'], ['laa', 'UL (LAA ČR)'], ['rally', 'Rally'], ['own', 'Vlastní']])
  })

  it('of LAA have no limits of the FAI kind, they are checked by themselves', () => {
    expect(limitsOf({ kind: 'laa' })).toBeNull()
  })

  it('somebody starts with for own ones: those of the discipline, for ultralights class B (art. 2.8.7(f))', () => {
    expect(DISCIPLINES.filter((discipline) => discipline !== 'ul').map(ownRulesFrom)).toEqual([FAI_RULES.precision, FAI_RULES.rally])
    const { legMinNm, legMaxNm, totalMaxNm, ...rest } = ownRulesFrom('ul')
    expect([legMinNm, legMaxNm, totalMaxNm].map((miles) => miles! * METRES_PER_NM)).toEqual([5000, 30_000, 125_000].map((metres) => expect.closeTo(metres, 6)))
    expect(rest).toEqual({ legsMin: null, legsMax: 9, totalMinNm: null, turnMax: null, straightOnly: false })
  })
})

describe('the window with the rules', () => {
  afterEach(cleanup)
  /** Open the window of a discipline; `closed` closes it and gives what was chosen. */
  function open(discipline: Discipline, rules: ChosenRules | null = null, ulClass: UlClass = 'B') {
    const onClose = vi.fn<(rules: ChosenRules | null) => void>()
    render(<I18nProvider><CompetitionKindContext value={{ discipline, ulClass }}><RulesDialog rules={rules} discipline={discipline} onClose={onClose} /></CompetitionKindContext></I18nProvider>)
    return { closed: () => { fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }); return onClose.mock.lastCall![0] } }
  }
  const offered = () => screen.getAllByRole('button').filter((one) => one.hasAttribute('aria-pressed')).map((one) => one.textContent)
  const limit = (name: string) => screen.getByRole('spinbutton', { name })
  const type = (name: string, value: string) => fireEvent.change(limit(name), { target: { value } })
  const choose = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  it('offers the rules of the discipline, and the chosen ones whatever they are', () => {
    open('ul')
    expect(offered()).toEqual(['Nehlídat', 'UL (LAA ČR)', 'Vlastní'])
    cleanup()
    open('rally')
    expect(offered()).toEqual(['Nehlídat', 'Rally', 'Přesné létání', 'Vlastní'])
    cleanup()
    // Drawn while the competition was of another discipline.
    open('ul', { kind: 'fai', discipline: 'rally' })
    expect(screen.getByRole('button', { name: 'Rally' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('says in kilometres what is checked for each class', () => {
    const { closed } = open('ul')
    choose('UL (LAA ČR)')
    expect(screen.getByRole('dialog')).toHaveTextContent(/třída B, C: úsek 5\skm až 30\skm, celá trať nejvýš 125\skm, mimo VBT a KBT nejvýš 8 otočných bodů/)
    expect(closed()).toEqual({ kind: 'laa' })
    cleanup()
    open('ul', { kind: 'laa' }, 'A')
    expect(screen.getByRole('dialog')).toHaveTextContent(/třída A: délky ani počet bodů omezené nejsou/)
  })

  it('shows and takes own lengths in kilometres, stores nautical miles, and 5 km come back as 5', () => {
    const { closed } = open('ul')
    choose('Vlastní')
    expect(screen.getByText('Délka úseku (km)')).toBeVisible()
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/NM|FAI/)
    expect([limit('Délka úseku (km), nejméně'), limit('Délka úseku (km), nejvýš'), limit('Celá trať (km), nejvýš')].map((one) => (one as HTMLInputElement).value)).toEqual(['5', '30', '125'])
    type('Délka úseku (km), nejméně', '7.25')
    type('Délka úseku (km), nejvýš', '')
    const stored = closed() as Extract<ChosenRules, { kind: 'own' }>
    expect(stored.limits.legMinNm! * METRES_PER_NM).toBeCloseTo(7250, 6)
    expect(stored.limits.legMaxNm).toBeNull()
    cleanup()
    const again = open('ul', stored)
    expect(limit('Délka úseku (km), nejméně')).toHaveValue(7.25)
    type('Délka úseku (km), nejméně', '5')
    expect(limit('Délka úseku (km), nejméně')).toHaveValue(5)
    expect((again.closed() as typeof stored).limits.legMinNm).toBe(5000 / METRES_PER_NM)
  })

  it('keeps nautical miles as they are typed in the other disciplines', () => {
    const { closed } = open('rally')
    choose('Vlastní')
    expect(screen.getByText('Délka úseku (NM)')).toBeVisible()
    expect(screen.getByText('Celá trať (NM)')).toBeVisible()
    type('Délka úseku (NM), nejméně', '2.345')
    expect(closed()).toMatchObject({ kind: 'own', limits: { legMinNm: 2.345 } })
  })
})
