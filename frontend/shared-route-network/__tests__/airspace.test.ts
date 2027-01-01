import { describe, expect, it } from 'vitest'
import { areasOnTheWay, isInside, leaves, type Airspace, type LngLat } from '../src/index.ts'

const area = (name: string, ...ring: LngLat[]): Airspace => ({ name, kind: 'P', from: 'GND', to: '1000 ft', ground: true, ring: [...ring, ring[0]] })
const square = area('square', [1, 1], [3, 1], [3, 3], [1, 3])
/** Open to the north: a line through the gap meets it, one in the gap does not. */
const horseshoe = area('horseshoe', [5, 1], [9, 1], [9, 5], [8, 5], [8, 2], [6, 2], [6, 5], [5, 5])
const met = (...line: LngLat[]) => areasOnTheWay(line, [square, horseshoe]).map(({ name }) => name)

describe('areas on the way', () => {
  it.each<[string, LngLat[], string[]]>([
    ['goes through', [[0, 2], [4, 2]], ['square']],
    ['goes through two', [[0, 1.5], [10, 1.5]], ['square', 'horseshoe']],
    ['starts inside', [[2, 2], [2, 9]], ['square']],
    ['ends inside', [[2, 9], [2, 2]], ['square']],
    ['never leaves it', [[1.5, 1.5], [2.5, 2.5]], ['square']],
    ['cuts only a corner', [[0.5, 1.6], [1.6, 0.5]], ['square']],
    ['passes by its corner', [[0.5, 1.4], [1.4, 0.5]], []],
    ['stays in the gap of a bent one', [[7, 9], [7, 3]], []],
    ['goes around by a bend', [[0, 2], [0, 4], [4, 4], [4, 2]], []],
    ['touches its side', [[0, 0], [1, 2], [0, 4]], ['square']],
  ])('a line that %s', (_name, line, names) => { expect(met(...line)).toEqual(names) })
  it('are none for an empty line', () => { expect(areasOnTheWay([], [square])).toEqual([]) })
  it('know a place inside from one beside', () => {
    expect([isInside([7, 1.5], horseshoe.ring), isInside([7, 3], horseshoe.ring), isInside([5.5, 4], horseshoe.ring), isInside([99, 3], horseshoe.ring)]).toEqual([true, false, true, false])
  })
})

// 2027-01-01: a course across the border looked free of airspace, because the data end there.
describe('a line leaves the ring', () => {
  const beyond = (...line: LngLat[]) => leaves(line, horseshoe.ring)
  it.each<[string, LngLat[], boolean]>([
    ['all the way inside', [[5.5, 4], [5.5, 1.5], [8.5, 1.5], [8.5, 4]], false],
    ['only with its middle, both ends inside', [[5.5, 4], [8.5, 4]], true],
    ['with its end', [[7, 1.5], [7, 0]], true],
    ['with its start', [[7, 0], [7, 1.5]], true],
    ['all the way outside', [[20, 20], [21, 21]], true],
    ['by touching it', [[5.5, 4], [5, 3], [5.5, 2]], true],
    ['as a single place inside', [[5.5, 4]], false],
    ['as no line at all', [], false],
  ])('%s', (_name, line, expected) => { expect(beyond(...line)).toBe(expected) })
})
