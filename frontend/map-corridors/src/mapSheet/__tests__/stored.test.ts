import { describe, expect, it } from 'vitest'
import { readSheet } from '../stored'
import { SLANY_SHEET } from './support/slany'

describe('a stored sheet', () => {
  it('is read as it was stored', () => expect(readSheet(JSON.parse(JSON.stringify(SLANY_SHEET)))).toEqual(SLANY_SHEET))

  it.each([
    ['nothing', undefined], ['null', null], ['a text', 'a4'], ['a list', [14, 50]],
    ['no place', { ...SLANY_SHEET, lng: undefined }], ['a place that is no number', { ...SLANY_SHEET, lat: '50' }],
    ['a place off the Earth', { ...SLANY_SHEET, lng: 190 }], ['the pole', { ...SLANY_SHEET, lat: 89 }], ['not a number at all', { ...SLANY_SHEET, lat: Number.NaN }],
    ['a paper of a later version', { ...SLANY_SHEET, paper: 'letter' }], ['an unknown turn', { ...SLANY_SHEET, orientation: 'diagonal' }],
    ['no scale', { ...SLANY_SHEET, scale: 0 }], ['a broken scale', { ...SLANY_SHEET, scale: 200000.5 }], ['a scale of a globe', { ...SLANY_SHEET, scale: 50_000_000 }],
  ])('is none for %s', (_, value) => expect(readSheet(value)).toBeNull())

  it('keeps a scale that is not on offer here, and only what it knows', () => {
    expect(readSheet({ ...SLANY_SHEET, scale: 500_000, rotation: 12 })).toEqual({ ...SLANY_SHEET, scale: 500_000 })
  })

  it('puts a nonsense band right and keeps the sheet', () => {
    expect(readSheet({ ...SLANY_SHEET, marginNm: -3 })?.marginNm).toBe(0)
    expect(readSheet({ ...SLANY_SHEET, marginNm: 99 })?.marginNm).toBe(10)
    expect(readSheet({ ...SLANY_SHEET, marginNm: 'wide' })?.marginNm).toBe(0)
  })
})
