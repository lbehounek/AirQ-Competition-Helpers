// What "Vést podél mapy" would change, said before it does (2026-12-31).

import { describe, expect, it } from 'vitest'
import { chooseWay, distanceM, measureLeg, movePoint, type LegOption, type LngLat } from '@airq/shared-route-network'
import { changeBy, suggestedWays, withSuggestion } from '../suggestion'
import { through } from './support/screen'
import { A, B, C, D } from './support/smallNetwork'

const course = through([A, B, C, D])
const way = (from: LngLat, to: LngLat, along: LegOption['along'], bend?: LngLat): LegOption => ({ ...measureLeg(bend ? [from, bend, to] : [from, to]), along }) as LegOption
const bend: LngLat = [B[0] + 0.05, B[1] + 0.05]
const found = [
  { options: [way(A, B, 'straight')], dataVersion: 'v' },
  { options: [way(B, C, 'straight'), way(B, C, 'road', bend)], dataVersion: 'v' },
  undefined,
]
const ways = suggestedWays(course, found, [null, null, 'straight'])

describe('a suggestion', () => {
  it('says how many legs it changes, by how much, and which lose their corridor', () => {
    const change = changeBy(course, ways)!
    // The first leg would stay straight, which is no change, and the third is not to be touched.
    expect(change.legs).toHaveLength(1)
    expect(change.legs[0]).toMatchObject({ along: 'road', scenic: true })
    expect(change.scenic).toBe(1)
    expect(change.addedM).toBeCloseTo(distanceM([B, bend, C]) - distanceM([B, C]), 3)
    expect(withSuggestion(course, ways).legs[1].line).toEqual([B, bend, C])
  })

  it('is about the course as it is now', () => {
    expect(changeBy(movePoint(course, 'p1', [B[0] + 0.01, B[1]]), ways)).toBeNull()
    expect(changeBy(chooseWay(course, 1, way(B, C, 'straight')), ways)).toBeNull()
    expect(changeBy(movePoint(course, 'p3', [D[0] + 0.01, D[1]]), ways)?.legs).toHaveLength(1)
    expect(changeBy(withSuggestion(course, ways), ways)).toBeNull()
  })

  // Found by a review on 2027-01-01: "Návrh změní 1 úsek", and the leg would have lost its road.
  it('makes no leg straight that goes along something', () => {
    const old = through([A, B, C, D], { 0: { along: 'road', scenic: true, line: [A, D, B] } })
    expect(suggestedWays(old, found, [null, null, 'straight']).map(({ from }) => from.id)).toEqual(['p1'])
  })
})
