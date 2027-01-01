// How the airspace is written (2026-12-31): one name for each area on the screen, and the
// days when it does not apply in the language of the app.

import { describe, expect, it } from 'vitest'
import { isInside, type Airspace, type LngLat } from '@airq/shared-route-network'
import { readableName } from '../airspace/inactive'
import { labelPlaces, type View } from '../airspace/labelPlaces'
import { textsFor } from '../texts'

const area = (ring: LngLat[], name = 'LKX') => ({ name, kind: 'TMA', from: 'GND', to: 'FL95', ring }) as unknown as Airspace
const square = (west: number, south: number, side: number): LngLat[] => [[west, south], [west + side, south], [west + side, south + side], [west, south + side], [west, south]]
const nameOf = ({ name }: Airspace) => name
const world: View = [0, 0, 100, 80]

describe('the name of an area on the map', () => {
  it('is in its middle, once', () => {
    expect(labelPlaces([area(square(10, 40, 2))], world, nameOf).map(({ at }) => at)).toEqual([[11, 41]])
  })

  it('stays on the screen, inside the part of the area that is there', () => {
    const [{ at: [lng, lat] }] = labelPlaces([area(square(10, 40, 10))], [18, 30, 40, 42], nameOf)
    expect([lng, lat]).toEqual([19, 41])
    expect(labelPlaces([area(square(10, 40, 10))], [30, 30, 40, 42], nameOf)).toEqual([])
    // The screen is inside the area.
    expect(labelPlaces([area(square(10, 40, 10))], [14, 44, 16, 46], nameOf)[0].at).toEqual([15, 45])
  })

  it('lies inside an area that bends around its centre', () => {
    const horseshoe: LngLat[] = [[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [2, 2], [2, 10], [0, 10], [0, 0]]
    const [{ at }] = labelPlaces([area(horseshoe)], world, nameOf)
    expect(isInside(at, horseshoe)).toBe(true)
    for (const view of [[0, 5, 10, 10], [1, 1, 9, 9], [7, 0, 9, 9]] as const) expect(isInside(labelPlaces([area(horseshoe)], view, nameOf)[0].at, horseshoe)).toBe(true)
  })

  it('is written once for an area of two parts, in the larger one', () => {
    expect(labelPlaces([area(square(10, 40, 1)), area(square(20, 40, 4)), area(square(30, 40, 1), 'other')], world, nameOf).map(({ at }) => at)).toEqual([[22, 42], [30.5, 40.5]])
  })
})

describe('an area that is not active in a part of the year', () => {
  const cs = textsFor('cz', false), en = textsFor('en', false)
  it('says the days as people write them', () => {
    expect(readableName('LKTSA24 LITOVEL (INACTIVE 01 JUL TO 31 AUG)', cs)).toBe('LKTSA24 LITOVEL (neaktivní 1. 7. – 31. 8.)')
    expect(readableName('LKTSA24 LITOVEL (INACTIVE 01 JUL TO 31 AUG)', en)).toBe('LKTSA24 LITOVEL (inactive 1 Jul – 31 Aug)')
    expect(readableName('X (INACTIVE 01 DEC TO 29 FEB)', cs)).toBe('X (neaktivní 1. 12. – 29. 2.)')
  })
  it('is left as it is when that is not certain', () => {
    for (const name of [
      'LKR9', 'X (ACTIVE 01 JUL TO 31 AUG)', 'X (INACTIVE 01 JUL TO 31 JUN)', 'X (INACTIVE 00 JUL TO 31 AUG)', 'X (INACTIVE 01 JUL TO 31 AUG) EAST', 'X (INACTIVE 1 JUL TO 31 AUG)',
      'X (INACTIVE 01 JUL TO 31 AUG, SAT)', 'X (INACTIVE 01 JUX TO 31 AUG)', '(INACTIVE 01 JUL TO 31 AUG)', 'X (INACTIVE 01 JUL)',
    ]) expect(readableName(name, cs)).toBe(name)
  })
})
