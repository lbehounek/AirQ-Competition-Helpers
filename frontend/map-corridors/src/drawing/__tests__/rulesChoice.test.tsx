// The choice of rules for ultralights (2027-01-02). The window does not offer them yet; what is
// stored in a drawing already has to be read and named.

import { describe, expect, it } from 'vitest'
import { DISCIPLINES } from '@airq/shared-discipline'
import { FAI_RULES, limitsOf, METRES_PER_NM, ownRulesFrom } from '@airq/shared-route-network'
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
