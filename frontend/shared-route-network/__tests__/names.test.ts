import { describe, expect, it } from 'vitest'
import { insertPoint, isCoursePointName, movePoint, nameMap, pointNames, removePoint, type LngLat } from '../src/index.ts'
import { drawn, named } from './support/drawings.ts'

const at: LngLat = [15.4, 49.61]
const FILE = ['SP', 'CP 1 A', 'CP 1 B', 'CP 2', 'CP 5', 'FP']
const inserted = (names: string[], index: number) => pointNames(insertPoint(named(...names), index, { id: 'new', at }))
const removed = (names: string[], index: number) => pointNames(removePoint(named(...names), `f${index}`))

describe('names', () => {
  it('of a drawn course follow from the order', () => {
    expect([0, 1, 2, 4].map((count) => pointNames(drawn(count)))).toEqual([[], ['SP'], ['SP', 'FP'], ['SP', 'TP 1', 'TP 2', 'FP']])
    expect(pointNames(removePoint(drawn(5), 'b'))).toEqual(['SP', 'TP 1', 'TP 2', 'FP'])
    expect(insertPoint(drawn(4), 1, { id: 'new', at }).points.some((point) => 'name' in point)).toBe(false)
  })
  it('of a file stay as written when a point moves', () => {
    expect(pointNames(movePoint(named(...FILE), 'f2', at))).toEqual(FILE)
  })
  it.each([
    [1, ['SP', 'CP 1', 'CP 2 A', 'CP 2 B', 'CP 3', 'CP 6', 'FP']],
    [2, ['SP', 'CP 1 A', 'CP 2', 'CP 2 B', 'CP 3', 'CP 6', 'FP']],
    [4, ['SP', 'CP 1 A', 'CP 1 B', 'CP 2', 'CP 3', 'CP 6', 'FP']],
    [5, ['SP', 'CP 1 A', 'CP 1 B', 'CP 2', 'CP 5', 'CP 6', 'FP']],
    [0, ['SP', 'CP 1', 'CP 2 A', 'CP 2 B', 'CP 3', 'CP 6', 'FP']],
    [6, ['SP', 'CP 1 A', 'CP 1 B', 'CP 2', 'CP 5', 'CP 6', 'FP']],
  ])('an insertion at %i shifts only the later numbers', (index, names) => { expect(inserted(FILE, index)).toEqual(names) })
  it.each([
    [0, ['SP', 'CP 1 B', 'CP 2', 'CP 5', 'FP']], // CP 1 A is the start now, and CP 1 B still holds the 1
    [1, ['SP', 'CP 1 B', 'CP 2', 'CP 5', 'FP']],
    [2, ['SP', 'CP 1 A', 'CP 2', 'CP 5', 'FP']],
    [3, ['SP', 'CP 1 A', 'CP 1 B', 'CP 4', 'FP']],
    [4, ['SP', 'CP 1 A', 'CP 1 B', 'CP 2', 'FP']],
    [5, ['SP', 'CP 1 A', 'CP 1 B', 'CP 2', 'FP']],
  ])('a removal at %i closes only its own number', (index, names) => { expect(removed(FILE, index)).toEqual(names) })
  it('close no number that another point still holds', () => {
    expect(removed(['SP', 'CP 3', 'CP 5 A', 'CP 5 B', 'CP 6', 'FP'], 2)).toEqual(['SP', 'CP 3', 'CP 5 B', 'CP 6', 'FP'])
  })
  it('keep the way the file writes them', () => {
    expect(inserted(['SP', 'TP08', 'TP09 (les)', 'FP'], 2)).toEqual(['SP', 'TP08', 'TP09', 'TP10 (les)', 'FP'])
    expect(inserted(['SP', 'tp-8', 'tp-9', 'FP'], 1)).toEqual(['SP', 'tp-8', 'tp-9', 'tp-10', 'FP'])
    expect(removed(['SP', 'TP 8', 'TP 9', 'TP 10', 'FP'], 1)).toEqual(['SP', 'TP 8', 'TP 9', 'FP'])
    expect(inserted(['SP', 'FP'], 1)).toEqual(['SP', 'TP 1', 'FP'])
  })
  it('of a file end without a finish when it has none', () => {
    expect(inserted(['SP', 'TP 1', 'TP 2'], 3)).toEqual(['SP', 'TP 1', 'TP 2', 'TP 3'])
    expect(removed(['SP', 'TP 1', 'TP 2'], 2)).toEqual(['SP', 'TP 1'])
    expect(inserted(['SP'], 1)).toEqual(['SP', 'FP'])
  })
  it('never make a point number 0', () => {
    expect(removed(['SP', 'CP 1', 'CP 1 B', 'FP'], 1)).toEqual(['SP', 'CP 1 B', 'FP'])
  })
  it('tell the points of a course from others', () => {
    const names = ['SP', 'FP', 'TP1', 'cp_15', 'TP-3', 'TP 6 (scenic)', 'CP 1 A', 'SC 01', 'OT 4', 'TP 4a', 'Tperice', 'SP2', 'TP', '']
    expect(names.filter(isCoursePointName)).toEqual(names.slice(0, 7))
  })
})

describe('the map of names', () => {
  it('follows the points, not the names', () => {
    const before = named('SP', 'TP 4', 'TP 5', 'TP 6', 'FP')
    const now = removePoint(insertPoint(before, 2, { id: 'new', at }), 'f3')
    expect(nameMap(before, now)).toEqual({
      renamed: [{ id: 'f2', from: 'TP 5', to: 'TP 6' }],
      added: [{ id: 'new', name: 'TP 5' }],
      removed: [{ id: 'f3', name: 'TP 6' }],
    })
    expect(nameMap(before, movePoint(before, 'f1', at))).toEqual({ renamed: [], added: [], removed: [] })
  })
  it('sees derived names change, too', () => {
    expect(nameMap(drawn(3), removePoint(drawn(3), 'a')).renamed).toEqual([{ id: 'b', from: 'TP 1', to: 'SP' }])
  })
})
