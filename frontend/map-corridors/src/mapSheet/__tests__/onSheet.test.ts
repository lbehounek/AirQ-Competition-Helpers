import { describe, expect, it } from 'vitest'
import { fitAround } from '../fit'
import { fromPage, mapMm } from '../geometry'
import { findingsOn, isClear, zoneOn } from '../onSheet'
import type { MapSheet } from '../types'
import { SLANY_COURSE, SLANY_LEGS, SLANY_SHEET } from './support/slany'

// On an A4 at 1 : 200 000 a band of 2 NM is 3704 m / 200 = 18.52 mm; the map begins 5 mm from the edge of the paper.
const at = fromPage(SLANY_SHEET)

describe('where a place lies on the sheet', () => {
  const zone = zoneOn(SLANY_SHEET)
  it.each([
    ['the middle', 148.5, 105, 'inside'],
    ['just inside the band at the left', 5 + 18.6, 105, 'inside'],
    ['just in the band at the left', 5 + 18.4, 105, 'margin'],
    ['in the band at the bottom', 148.5, 205 - 10, 'margin'],
    ['on the white of the paper', 3, 105, 'outside'],
    ['beyond the paper', 320, 105, 'outside'],
    ['above the map', 148.5, 4.9, 'outside'],
  ] as const)('%s is %s', (_, x, y, expected) => expect(zone(at(x, y))).toBe(expected))

  it('has no band when none is asked for', () => {
    expect(zoneOn({ ...SLANY_SHEET, marginNm: 0 })(at(5.1, 5.1))).toBe('inside')
  })
})

describe('a course on the sheet', () => {
  it('names the points off the map and in the band, and a leg only when its points are fine', () => {
    const points = [
      { id: 'a', name: 'SP', at: at(100, 100) }, { id: 'b', name: 'TP 1', at: at(10, 100) }, { id: 'c', name: 'TP 2', at: at(-20, 50) },
      { id: 'd', name: 'TP 3', at: at(60, 40) }, { id: 'e', name: 'FP', at: at(200, 40) },
    ]
    // The last leg goes around over the top of the map.
    const legs = [[points[0].at, points[1].at], [points[1].at, points[2].at], [points[2].at, points[3].at], [points[3].at, at(130, -10), points[4].at]]
    const found = findingsOn(SLANY_SHEET, points, legs)
    expect(found.outside.map(({ name }) => name)).toEqual(['TP 2'])
    expect(found.inMargin.map(({ name }) => name)).toEqual(['TP 1'])
    expect(found.legsOutside).toEqual([3])
    expect(isClear(found)).toBe(false)
  })

  it('finds nothing to say about the course of Slaný on the sheet fitted around it', () => {
    const { sheet, fit } = fitAround(SLANY_COURSE.map((point) => point.at), SLANY_SHEET)
    expect(fit).toBe('clear')
    expect(sheet.orientation).toBe('landscape')
    expect(isClear(findingsOn(sheet, SLANY_COURSE, SLANY_LEGS))).toBe(true)
  })
})

describe('fitting a sheet around a course', () => {
  const places = SLANY_COURSE.map((point) => point.at)

  it('puts the middle of the course in the middle of the map', () => {
    const { sheet } = fitAround(places, SLANY_SHEET), { width, height } = mapMm(sheet)
    // The course is 36.0 km by 25.2 km: 180 × 126 mm, so 53 mm are left at the sides and 37 mm above and below.
    const xs = places.map((place) => zoneX(sheet, place)), ys = places.map((place) => zoneY(sheet, place))
    expect(Math.min(...xs) - 5).toBeCloseTo(5 + width - Math.max(...xs), 1)
    expect(Math.min(...ys) - 5).toBeCloseTo(5 + height - Math.max(...ys), 1)
    expect(Math.min(...xs) - 5).toBeGreaterThan(50)
  })

  it('turns the sheet when the course fits better the other way, and keeps it when it does not matter', () => {
    const tall = places.map(([lng, lat]) => [14 + (lat - 50.2) * 1.2, 50.2 + (lng - 14) * 0.9] as [number, number])
    expect(fitAround(tall, SLANY_SHEET).sheet.orientation).toBe('portrait')
    expect(fitAround([[14, 50.2]], { ...SLANY_SHEET, orientation: 'portrait' }).sheet.orientation).toBe('portrait')
  })

  it('says when the course reaches into the band or does not fit at all', () => {
    const wide: MapSheet = { ...SLANY_SHEET, marginNm: 10 }
    // 10 NM on both sides leave 20.4 km of width and 3 km of height.
    expect(fitAround(places, wide).fit).toBe('inMargin')
    expect(fitAround(places, { ...SLANY_SHEET, scale: 100_000 }).fit).toBe('no')
    // At 1 : 50 000 not even the middle of it moves: what sticks out is shown, not hidden.
    const { sheet } = fitAround(places, { ...SLANY_SHEET, scale: 50_000 })
    expect(sheet.lng).toBeCloseTo(14.03, 1)
  })
})

function zoneX(sheet: MapSheet, place: readonly [number, number]) { return pageOf(sheet, place)[0] }
function zoneY(sheet: MapSheet, place: readonly [number, number]) { return pageOf(sheet, place)[1] }
function pageOf(sheet: MapSheet, place: readonly [number, number]) {
  // Found by looking for the place on the page, so that this test does not lean on `toPage` alone.
  const at = fromPage(sheet)
  let x = 148.5, y = 105
  for (let round = 0; round < 40; round += 1) {
    const [lng, lat] = at(x, y)
    x += (place[0] - lng) * 71.5 * 5
    y -= (place[1] - lat) * 111.2 * 5
  }
  return [x, y]
}
