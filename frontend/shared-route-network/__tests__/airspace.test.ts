import { describe, expect, it } from 'vitest'
import { areasOnTheWay, isInside, type Airspace, type LngLat } from '../src/index.ts'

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
