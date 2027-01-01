import { describe, expect, it } from 'vitest'
import {
  answerSearch, appendPoint, chooseWay, insertPoint, isKept, isSameCourse, keepAllStraight, keepStraight, movePoint, nearestOnLine, newPointId,
  openSearches, pointNames, removePoint, setScenic, suggestWay, type CourseDrawing, type LngLat,
} from '../src/index.ts'
import { along, bent, contradictions, drawn, named, PLACES } from './support/drawings.ts'

const states = ({ legs }: CourseDrawing) => legs.map((leg) => `${leg.along} ${leg.state}${leg.scenic ? ' scenic' : ''}`)
const NEW = { id: 'new', at: [15.31, 49.93] as LngLat }

describe('a course drawn from nothing', () => {
  it('has no leg before its second point', () => {
    expect([0, 1, 2, 5].map((count) => drawn(count).legs.length)).toEqual([0, 0, 1, 4])
    expect(states(drawn(3))).toEqual(['straight done', 'straight done'])
    expect(drawn(3).legs[1].line).toEqual([PLACES[1], PLACES[2]])
  })
  it('gets different ids for its points', () => {
    expect(new Set(Array.from({ length: 200 }, newPointId)).size).toBe(200)
    expect(newPointId()).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('inserting a point', () => {
  it('cuts a straight leg into two', () => {
    const now = insertPoint(drawn(4), 2, NEW)
    expect(now.points.map(({ id }) => id)).toEqual(['a', 'b', 'new', 'c', 'd'])
    expect(now.legs.map(({ line }) => line)).toEqual([[PLACES[0], PLACES[1]], [PLACES[1], NEW.at], [NEW.at, PLACES[2]], [PLACES[2], PLACES[3]]])
  })
  it('adds a leg at either end and changes no other', () => {
    const before = along(drawn(3), 0, 'water')
    const first = insertPoint(before, 0, NEW), last = insertPoint(before, 3, NEW)
    expect(first.legs[0].line).toEqual([NEW.at, PLACES[0]])
    expect(first.legs.slice(1)).toEqual(before.legs)
    expect(last.legs[2].line).toEqual([PLACES[2], NEW.at])
    expect(last.legs.slice(0, 2)).toEqual(before.legs)
  })
  it('on a followed line keeps the line, beside it searches both halves', () => {
    const river = along(drawn(3), 1, 'water'), line = river.legs[1].line
    const middle: LngLat = [(line[1][0] + line[2][0]) / 2, (line[1][1] + line[2][1]) / 2]
    const on = insertPoint(river, 2, { id: 'new', at: middle })
    expect(states(on)).toEqual(['straight done', 'water done scenic', 'water done scenic'])
    expect(on.legs[1].line).toEqual([line[0], line[1], middle])
    expect(on.legs[2].line).toEqual([middle, line[2], line[3]])
    expect(states(insertPoint(river, 2, NEW))).toEqual(['straight done', 'water searching scenic', 'water searching scenic'])
  })
  // 2027-01-01: the first and the last piece of a line lead from the point to the followed line, in an older
  // drawing up to 4 km across the fields. A point put there got two finished legs "along water" on no water.
  it.each([['first', 0], ['last', 2]])('on the %s piece of a followed line searches both halves', (_name, piece) => {
    const river = along(drawn(3), 1, 'water'), line = river.legs[1].line
    const on: LngLat = [(line[piece][0] + line[piece + 1][0]) / 2, (line[piece][1] + line[piece + 1][1]) / 2]
    const now = insertPoint(river, 2, { id: 'new', at: on })
    expect(states(now)).toEqual(['straight done', 'water searching scenic', 'water searching scenic'])
    expect(now.legs.slice(1).map(({ line: half }) => half)).toEqual([[line[0], on], [on, line[3]]])
  })
  it('on the first piece of the track of a file keeps the track, which nothing could find again', () => {
    const file = along(named('SP', 'TP 1', 'FP'), 0, 'own'), [from, bend] = file.legs[0].line
    const now = insertPoint(file, 1, { id: 'new', at: [(from[0] + bend[0]) / 2, (from[1] + bend[1]) / 2] })
    expect(states(now)).toEqual(['own done', 'own done', 'own done'])
  })
  it('refuses a place outside the order and an id that is there', () => {
    const before = drawn(3)
    for (const now of [insertPoint(before, 4, NEW), insertPoint(before, -1, NEW), insertPoint(before, 1.5, NEW), insertPoint(before, 1, { ...NEW, id: 'c' })]) {
      expect(now).toBe(before)
    }
  })
})

describe('moving a point', () => {
  it.each([['a', [0]], ['c', [1, 2]], ['d', [2]]])('%s changes only the legs that end in it', (id, touched) => {
    const before = [0, 1, 2].reduce((drawing, leg) => along(drawing, leg, 'road'), drawn(4))
    const now = movePoint(before, id, NEW.at)
    expect(now.legs.flatMap((leg, i) => (leg === before.legs[i] ? [] : [i]))).toEqual(touched)
    expect(now.legs.filter(({ state }) => state === 'searching')).toHaveLength(touched.length)
    expect(contradictions(now)).toEqual([])
  })
  it('follows with a straight leg, loses a bent track of a file, and straightens a straight one', () => {
    const file = setScenic(along(named('SP', 'TP 1', 'TP 2', 'FP'), 1, 'own'), 2, true)
    expect(states(movePoint(file, 'f1', NEW.at))).toEqual(['straight done', 'own lost', 'own done scenic'])
    expect(states(movePoint(file, 'f2', NEW.at))).toEqual(['own done', 'own lost', 'straight done scenic'])
  })
  it('forgets that a lost leg had been switched when it is searched again', () => {
    const river = along(drawn(2), 0, 'water')
    const lost: CourseDrawing = { ...river, legs: [{ along: 'water', state: 'lost', scenic: false, line: [PLACES[0], PLACES[1]] }] }
    expect(states(movePoint(lost, 'b', NEW.at))).toEqual(['water searching scenic'])
    expect(states(movePoint(setScenic(river, 0, false), 'b', NEW.at))).toEqual(['water searching'])
  })
  it('to where it is, or of a point that is not there, gives back the same drawing', () => {
    const before = drawn(3)
    expect(movePoint(before, 'b', [...PLACES[1]])).toBe(before)
    expect(movePoint(before, 'zz', NEW.at)).toBe(before)
  })
})

describe('removing a point', () => {
  it('at either end takes its leg along', () => {
    const before = along(along(drawn(4), 0, 'rail'), 2, 'road')
    expect(removePoint(before, 'a').legs).toEqual(before.legs.slice(1))
    expect(removePoint(before, 'd').legs).toEqual(before.legs.slice(0, 2))
  })
  it.each([
    ['two straight legs', 'straight', 'straight', 'straight done'], ['one thing', 'water', 'water', 'water searching scenic'],
    ['two things', 'water', 'road', 'straight done'], ['two bent tracks of a file', 'own', 'own', 'own lost'],
  ] as const)('between %s leaves one leg', (_name, first, second, left) => {
    const now = removePoint(along(along(drawn(4), 0, first), 1, second), 'b')
    expect(states(now)).toEqual([left, 'straight done'])
    expect(now.legs[0].line).toEqual([PLACES[0], PLACES[2]])
  })
  it('leaves a leg without a corridor only when both had none', () => {
    const rivers = along(along(drawn(3), 0, 'water'), 1, 'water')
    expect(states(removePoint(rivers, 'b'))).toEqual(['water searching scenic'])
    for (const leg of [0, 1]) expect(states(removePoint(setScenic(rivers, leg, false), 'b'))).toEqual(['water searching'])
  })
  it('keeps the gap of two straight legs without a corridor, also when one was moved before', () => {
    const file = [1, 2].reduce((drawing, leg) => setScenic(drawing, leg, true), named('SP', 'TP 1', 'TP 2', 'FP'))
    expect(states(removePoint(file, 'f2'))).toEqual(['own done', 'straight done scenic'])
    expect(states(removePoint(movePoint(file, 'f3', NEW.at), 'f2'))).toEqual(['own done', 'straight done scenic'])
  })
  it('never gives the track of one author the credit of another', () => {
    const file = named('SP', 'TP 1', 'FP')
    const flat = insertPoint(file, 1, { id: 'on', at: nearestOnLine(file.legs[0].line, [15.05, 49.8]).at })
    const credited: CourseDrawing = { ...flat, legs: flat.legs.map((leg, i) => (i === 0 && leg.along === 'own' && leg.state === 'done' ? { ...leg, source: 'Archive' } : leg)) }
    expect(states(removePoint(flat, 'on'))[0]).toBe('own done')
    expect(states(removePoint(credited, 'on'))[0]).toBe('straight done')
  })
  it('down to nothing and back works', () => {
    const none = ['b', 'a', 'c'].reduce(removePoint, drawn(3))
    expect([none.points, none.legs]).toEqual([[], []])
    expect(appendPoint(none, NEW).points).toEqual([NEW])
    expect(removePoint(none, 'a')).toBe(none)
  })
})

describe('what a leg goes along', () => {
  it('sets anew whether it is scenic, and only a real change does', () => {
    const river = along(drawn(3), 0, 'water')
    expect(states(river)).toEqual(['water done scenic', 'straight done'])
    const switched = setScenic(river, 0, false)
    expect(along(switched, 0, 'water')).toBe(switched)
    expect(states(along(switched, 0, 'road'))).toEqual(['road done scenic', 'straight done'])
    expect(states(keepStraight(river, 0))).toEqual(['straight done', 'straight done'])
  })
  it('puts the exact points at the ends of a way that misses them', () => {
    const way: LngLat[] = [[15.09611, 50.01559], [15.02, 50.1], [15.02, 50.1], [14.97329, 49.97641]]
    const { line } = chooseWay(drawn(2), 0, { along: 'road', points: way }).legs[0]
    expect(line).toEqual([PLACES[0], way[0], way[1], way[3], PLACES[1]])
    expect(chooseWay(drawn(2), 0, { along: 'road', points: [] }).legs[0].line).toEqual([PLACES[0], PLACES[1]])
  })
  it('remembers the version of the data, and keeps it for a leg that needs none', () => {
    const road = chooseWay(drawn(3), 0, { along: 'road', points: bent(drawn(3), 0) }, '2026-12')
    expect([road.dataVersion, keepStraight(road, 0).dataVersion]).toEqual(['2026-12', '2026-12'])
  })
  it('all open legs can be kept straight at once, and the others stay', () => {
    const before = movePoint(along(along(drawn(4), 0, 'rail'), 2, 'road'), 'd', NEW.at)
    const now = keepAllStraight(before)
    expect(states(now)).toEqual(['rail done scenic', 'straight done', 'straight done'])
    expect(now.legs[0]).toBe(before.legs[0])
    expect(keepAllStraight(now)).toBe(now)
  })
  it('of a leg that is not there changes nothing', () => {
    const before = drawn(2)
    for (const now of [keepStraight(before, 1), setScenic(before, -1, true), setScenic(before, 0, false)]) expect(now).toBe(before)
  })
})

// 2026-12-31: a suggested course replaced legs chosen by hand, although the manual says it does not.
describe('a leg the user decided about', () => {
  const kept = ({ legs }: CourseDrawing) => legs.map(isKept)
  /** Three legs, the second one suggested along a river. */
  const suggested = suggestWay(drawn(4), 1, { along: 'water', points: bent(drawn(4), 1) }, '2026-12')
  it('is one he chose, kept straight or gave a corridor, not one that was drawn or suggested', () => {
    expect(states(suggested)).toEqual(['straight done', 'water done scenic', 'straight done'])
    expect(kept(suggested)).toEqual([false, false, false])
    expect('chosen' in suggested.legs[1]).toBe(false)
    for (const now of [along(drawn(4), 1, 'road'), keepStraight(suggested, 1), setScenic(suggested, 1, false), along(suggested, 1, 'water')]) {
      expect(kept(now)).toEqual([false, true, false])
    }
    expect(kept(keepAllStraight(movePoint(suggested, 'b', NEW.at)))).toEqual([false, true, false])
    expect(kept(named('SP', 'TP 1', 'FP'))).toEqual([true, true])
  })
  it('stays as it is when a course is suggested', () => {
    const chosen = along(drawn(4), 0, 'road'), way = { along: 'water', points: bent(drawn(4), 0) } as const
    expect(suggestWay(chosen, 0, way)).toBe(chosen)
    expect(states(suggestWay(chosen, 1, way))[1]).toBe('water done scenic')
    // Straight by the choice of the user, not only because nobody has looked for anything else.
    expect(suggestWay(keepStraight(chosen, 0), 0, way).legs[0].along).toBe('straight')
  })
  it('is still his after its point moved, the search ended, and a point came and went', () => {
    const moved = movePoint(along(drawn(4), 1, 'water'), 'c', NEW.at)
    expect(kept(moved)).toEqual([false, true, false])
    const [search] = openSearches(moved)
    const found = answerSearch(moved, search, { way: { along: 'water', points: bent(moved, 1), lengthM: 1, detour: 1 }, dataVersion: '2026-12' })
    expect([states(found)[1], ...kept(found)]).toEqual(['water done scenic', false, true, false])
    const cut = insertPoint(found, 2, { id: 'new', at: PLACES[4] })
    expect(kept(cut)).toEqual([false, true, true, false])
    expect(kept(removePoint(cut, 'new'))).toEqual([false, true, false])
    // The straight track of a file becomes a straight leg when it moves, and is his all the same.
    expect(kept(movePoint(named('SP', 'TP 1', 'FP'), 'f0', NEW.at))).toEqual([true, true])
  })
  it('is no longer his when two different ones become one, or when nothing leads there', () => {
    expect(kept(removePoint(along(along(drawn(4), 0, 'water'), 1, 'road'), 'b'))).toEqual([false, false])
    const moved = movePoint(along(drawn(3), 1, 'water'), 'c', NEW.at)
    const lost = answerSearch(moved, openSearches(moved)[0], { way: null, dataVersion: '2026-12' })
    expect([states(lost)[1], ...kept(lost)]).toEqual(['water lost', false, false])
  })
  it('that he chooses once more as it is changes the course in nothing', () => {
    const again = along(suggested, 1, 'water')
    expect(isSameCourse(again, suggested)).toBe(true)
    expect(along(again, 1, 'water')).toBe(again)
  })
  // 2027-01-01: the search finds the half of a cut leg centimetres beside the line it has.
  it('that he chooses once more after it was cut in two changes the course in nothing', () => {
    // On the piece in the middle: the first and the last one are searched anew (cutLeg).
    const [, from, bend, to] = suggested.legs[1].line
    const half: LngLat = [(from[0] + bend[0]) / 2, (from[1] + bend[1]) / 2]
    const cut = insertPoint(suggested, 2, { id: 'new', at: half })
    const again = chooseWay(cut, 2, { along: 'water', points: [half, [half[0] + 5e-7, half[1] + 5e-7], bend, to] })
    expect(isSameCourse(again, cut)).toBe(true)
    expect(kept(again)).toEqual([false, false, true, false])
    // A way 7 m beside it is another one, and so is the same one with a piece flown there and back.
    for (const other of [[half, [bend[0] + 1e-4, bend[1]], to], [half, bend, half, bend, to]] as LngLat[][]) {
      expect(isSameCourse(chooseWay(cut, 2, { along: 'water', points: other }), cut)).toBe(false)
    }
  })
})

// 2026-12-31: going back to the track of the file gave a leg without a corridor one.
it('the track of a file chosen again has the corridor the file gave it', () => {
  const file = setScenic(along(named('SP', 'TP 1', 'TP 2', 'FP'), 1, 'own'), 1, true), filed = file.legs[1]
  const away = keepStraight(file, 1)
  expect(states(away)[1]).toBe('straight done')
  const back = chooseWay(away, 1, { along: 'own', points: filed.line, scenic: filed.scenic })
  expect(states(back)[1]).toBe('own done scenic')
  expect(isSameCourse(back, file)).toBe(true)
})

describe('any edits', () => {
  /** Numbers that look random and are the same in every run. */
  const dice = (seed: number) => { let state = seed; return (sides: number) => { state = (state * 48271) % 2147483647; return state % sides } }
  const starts: [string, () => CourseDrawing][] = [
    ['drawn', () => along(along(drawn(6), 1, 'water'), 3, 'mix')],
    ['from a file', () => along(named('SP', 'CP 1 A', 'CP 1 B', 'CP 2', 'CP 5', 'CP 6 (scenic)', 'FP'), 2, 'own')],
    ['without a finish', () => named('SP', 'TP08', 'TP09')],
  ]
  it.each(starts)('leave a course %s without a contradiction', (_name, start) => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const roll = dice(seed)
      let drawing = start()
      for (let step = 0; step < 40; step += 1) {
        const { points, legs } = drawing, at: LngLat = [14.5 + roll(900) / 1000, 49.5 + roll(700) / 1000]
        const id = points[roll(points.length + 1)]?.id ?? 'nobody', leg = roll(legs.length + 1)
        const line = legs[leg]?.line
        drawing = [
          () => insertPoint(drawing, roll(points.length + 1), { id: `n${step}`, at }),
          () => (line ? insertPoint(drawing, leg + 1, { id: `n${step}`, at: nearestOnLine(line, at).at }) : drawing),
          () => movePoint(drawing, id, at),
          () => removePoint(drawing, id),
          () => (line ? along(drawing, leg, (['straight', 'road', 'water', 'own'] as const)[roll(4)]) : drawing),
          () => setScenic(drawing, leg, roll(2) === 0),
        ][roll(6)]()
        expect(contradictions(drawing)).toEqual([])
      }
    }
  })
  it('an insertion beside a river taken back leaves one leg to search along it', () => {
    const before = setScenic(along(drawn(3), 1, 'water'), 1, false)
    const now = removePoint(insertPoint(before, 2, NEW), 'new')
    expect(now.points).toEqual(before.points)
    expect(now.legs[1]).toEqual({ along: 'water', state: 'searching', scenic: false, chosen: true, line: [PLACES[1], PLACES[2]] })
  })
  it.each(starts)('an insertion taken back gives the same course %s', (_name, start) => {
    const before = start()
    for (let index = 0; index <= before.points.length; index += 1) {
      const line = before.legs[index - 1]?.line
      // On the line of the leg, where nothing has to be searched again: on its middle piece when it has one.
      const [a, b] = line && line.length > 3 ? [line[1], line[2]] : line ?? []
      const at: LngLat = line && index < before.points.length ? nearestOnLine(line, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).at : NEW.at
      const inserted = insertPoint(before, index, { id: 'new', at })
      expect(isSameCourse(inserted, before)).toBe(false)
      const now = removePoint(inserted, 'new')
      expect(pointNames(now)).toEqual(pointNames(before))
      expect(isSameCourse(now, before)).toBe(true)
    }
  })
})
