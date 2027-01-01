import { describe, expect, it } from 'vitest'
import { suggest, type LegOption } from '../src/index.ts'

const option = (along: LegOption['along'], detour = 1.1, gapM = 0): LegOption => ({ along, points: [], lengthM: 10_000 * detour, detour, gapM })
const straight = option('straight', 1)
const chosen = (...legs: LegOption[][]) => suggest(legs).map((way) => way?.along ?? null)

describe('a suggested course', () => {
  it('follows whatever there is before going straight, water before a road', () => {
    expect(chosen([straight, option('lane', 1.3)])).toEqual(['lane'])
    expect(chosen([straight, option('road'), option('water')])).toEqual(['water'])
    expect(chosen([straight])).toEqual(['straight'])
  })
  it('prefers a short way to a nicer long one', () => {
    expect(chosen([option('water', 2), option('road', 1.05)])).toEqual(['road'])
    expect(chosen([option('water', 1.5), option('road', 1.05)])).toEqual(['water'])
  })
  it('counts the part that follows nothing', () => {
    expect(chosen([option('water', 1.1, 5000), option('road')])).toEqual(['road'])
  })
  it('changes from leg to leg, but not at any price', () => {
    const both = [option('water'), option('rail')]
    expect(chosen(both, both, both)).toEqual(['water', 'rail', 'water'])
    expect(chosen(both, [option('water'), option('lane')])).toEqual(['water', 'water'])
  })
  // 2026-12-31: legs chosen by hand were replaced.
  it('leaves out the legs that are to stay, and does not repeat them beside', () => {
    const both = [option('water'), option('rail')]
    expect(suggest([both, both, both], [null, 'water', null]).map((way) => way?.along ?? null)).toEqual(['rail', null, 'rail'])
    expect(suggest([both, both], ['own', null]).map((way) => way?.along ?? null)).toEqual([null, 'water'])
  })
  it('has nothing for a leg without options and goes on after it', () => {
    expect(chosen([option('water')], [], [option('water'), option('rail')])).toEqual(['water', null, 'water'])
  })
})
