// 2027-01-01: a leg along a road began up to 4 km from it, over the fields. Now a way begins
// and ends only on a line, and this is what puts the points there.

import { describe, expect, it } from 'vitest'
import { distanceM, type CourseDrawing, type DrawnLeg, type Layer, type LngLat, type NearLine } from '@airq/shared-route-network'
import type { LegNear } from '../legSearcher'
import { endsOff, jumpsOf, linesAt, moveFor, moveOnto } from '../ontoLine'
import { through } from './support/screen'
import { A, B, C, D } from './support/smallNetwork'

/** A line so many metres north of a place. */
const line = (along: Layer, place: LngLat, metres: number): NearLine => ({ along, distanceM: metres, at: [place[0], place[1] + metres / 111_195] })
const near = (from: [Layer, number][], to: [Layer, number][], [a, b]: [LngLat, LngLat] = [A, B]): LegNear => {
  const sorted = (place: LngLat, all: [Layer, number][]) => all.map(([along, metres]) => line(along, place, metres)).sort((one, other) => one.distanceM - other.distanceM)
  return { from: sorted(a, from), to: sorted(b, to) }
}
const course = through([A, B, C, D])
const alongs = (of: LegNear, offered: DrawnLeg['along'][] = ['straight'], drawing: CourseDrawing = course, leg = 0) => linesAt(drawing, leg, of, offered).moves.map(({ along }) => along)

describe('the ends of a leg that are off the lines of a kind', () => {
  it('are those farther than 25 m, and those with no such line near', () => {
    expect(endsOff(near([['road', 24.9]], [['road', 25.1]]), 'road')).toEqual(['to'])
    expect(endsOff(near([['rail', 3]], [['road', 3]]), 'road')).toEqual(['from'])
    expect(endsOff(near([['road', 0]], [['road', 25]]), 'road')).toEqual([])
  })
  it('of a combination may lie on different things, only not on a lane', () => {
    expect(endsOff(near([['rail', 3]], [['road', 3]]), 'mix')).toEqual([])
    expect(endsOff(near([['lane', 3], ['road', 300]], [['road', 3]]), 'mix')).toEqual(['from'])
  })
})

describe('the steps that put a leg onto lines', () => {
  it('are there only for what both ends lie on or can be moved to', () => {
    expect(alongs(near([['road', 120], ['water', 300], ['rail', 5]], [['road', 40], ['rail', 90], ['power', 10]]))).toEqual(['rail', 'road'])
  })
  it('begin with the shortest, and a lane comes after the road although it is nearer', () => {
    expect(alongs(near([['lane', 30], ['road', 400], ['water', 200], ['power', 900]], [['lane', 30], ['road', 10], ['water', 100], ['power', 10]]))).toEqual(['water', 'road', 'lane', 'power'])
    expect(alongs(near([['lane', 30]], [['lane', 30]]))).toEqual(['lane'])
  })
  // Seen on a picture of the screen on 2027-01-01: the river, 40 m away, stood before the road, and took the road of the leg before.
  it('have those that take the way of a neighbouring leg at the end, and the lane still after the road', () => {
    const drawing = through([A, B, C, D], { 0: { along: 'road' } })
    const of = near([['water', 40], ['road', 3], ['lane', 30]], [['water', 100], ['road', 500], ['lane', 30]], [B, C])
    expect(alongs(of, ['straight'], drawing, 1)).toEqual(['road', 'lane', 'water'])
  })
  it('do not repeat what is offered, and what is on the line and still not offered is told apart', () => {
    const lines = linesAt(course, 0, near([['road', 3], ['rail', 3], ['water', 100]], [['road', 3], ['rail', 3], ['water', 3]]), ['straight', 'road'])
    expect([lines.moves.map(({ along }) => along), lines.noWay, lines.nothingAt]).toEqual([['water'], ['rail'], []])
    expect(linesAt(course, 0, near([['road', 3]], []), ['straight']).nothingAt).toEqual(['to'])
  })
  it('do not put both points to one place', () => {
    const close = through([A, [A[0], A[1] + 0.001], C]), at: LngLat = [A[0] + 0.001, A[1]]
    const same = { along: 'road', distanceM: 90, at } as const
    expect(moveFor(close, 0, { from: [same], to: [same] }, 'road')).toBeNull()
  })
  it('send the point of a combination to a road, a railway or a power line, for its water may be a stream', () => {
    const move = moveFor(course, 0, near([['lane', 30], ['water', 40], ['rail', 90], ['road', 200]], [['road', 3]]), 'mix')!
    expect(move.points.map(({ name, onto }) => [name, onto])).toEqual([['SP', 'rail']])
  })

  it('move only the points that are off, and the leg waits for its way as one the user chose', () => {
    const move = moveFor(course, 1, near([['road', 120]], [['road', 20]], [B, C]), 'road')!
    expect(move.points).toMatchObject([{ id: 'p1', name: 'TP 1', from: B, onto: 'road', distanceM: 120 }])
    const made = moveOnto(course, move)
    expect(made.points.map(({ at }) => at)).toEqual([A, move.points[0].at, C, D])
    expect(made.legs[1]).toEqual({ along: 'road', state: 'searching', scenic: true, chosen: true, line: [move.points[0].at, C] })
    expect(made.legs[0]).toMatchObject({ along: 'straight', line: [A, move.points[0].at] })
    expect(made.legs[2]).toBe(course.legs[2])
  })
  it('keep the corridor the user gave to a leg that went along the same thing already', () => {
    const old = through([A, B, C], { 0: { along: 'road', scenic: false, line: [A, D, B] } }), move = moveFor(old, 0, near([['road', 120]], [['road', 3]]), 'road')!
    expect(moveOnto(old, move).legs[0]).toMatchObject({ along: 'road', state: 'searching', scenic: false })
  })
  it('change nothing once the leg is gone', () => {
    const move = moveFor(course, 0, near([['road', 120]], [['road', 3]]), 'road')!, other = through([C, D])
    expect(moveOnto({ ...other, points: other.points.map((point, i) => ({ ...point, id: `x${i}` })) }, move)).toMatchObject({ points: [{ at: C }, { at: D }] })
  })

  describe('say what a neighbouring leg loses', () => {
    const loses = (leg: Partial<DrawnLeg>, onto: Layer = 'road') => {
      const drawing = through([A, B, C, D], { 0: leg })
      return moveFor(drawing, 1, near([[onto, 120]], [[onto, 3]], [B, C]), onto)!.loses
    }
    it.each<[string, Partial<DrawnLeg>, unknown[]]>([
      ['along a river', { along: 'water', scenic: true }, [{ from: 'SP', to: 'TP 1', along: 'water' }]],
      ['from the file', { along: 'own', line: [A, D, B] }, [{ from: 'SP', to: 'TP 1', along: 'own' }]],
      ['from the file, but straight', { along: 'own' }, []],
      ['straight', {}, []],
      ['along the same road', { along: 'road' }, []],
      ['along a combination, which takes roads', { along: 'mix' }, []],
      ['lost already', { along: 'water', state: 'lost' } as Partial<DrawnLeg>, []],
    ])('%s', (_name, leg, lost) => { expect(loses(leg)).toEqual(lost) })
    it('only when the point they share moves', () => {
      const drawing = through([A, B, C, D], { 0: { along: 'water' } })
      expect(moveFor(drawing, 1, near([['road', 3]], [['road', 120]], [B, C]), 'road')!.loses).toEqual([])
    })
  })
})

describe('a leg an older version began away from its line', () => {
  const START: LngLat = [A[0], A[1] + 0.0075], END: LngLat = [B[0], B[1] + 0.03]
  const leg = (along: DrawnLeg['along'], ...line: [LngLat, LngLat, ...LngLat[]]) => through([A, B, C], { 0: { along, line } as Partial<DrawnLeg> }).legs[0]
  it('says how far it goes straight at each end', () => {
    const jumps = jumpsOf(leg('road', A, START, END, B), near([['road', 430]], []))!
    expect(jumps.from).toBeCloseTo(distanceM([A, START]), 3)
    expect(jumps.to).toBeCloseTo(distanceM([END, B]), 3)
  })
  it('is no such leg when its points lie on the line, however long its first piece is', () => {
    expect(jumpsOf(leg('power', A, START, END, B), near([['power', 10]], [['power', 0]]))).toBeNull()
  })
  it('is no such leg when its line begins nearer than any line is now: the data have changed', () => {
    expect(jumpsOf(leg('road', A, START, B), near([['road', 980]], [['road', 3]]))).toBeNull()
  })
  it.each(['straight', 'own'] as const)('is never one that is %s', (along) => {
    expect(jumpsOf(leg(along, A, START, END, B), near([], []))).toBeNull()
  })
})
