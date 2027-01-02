import { describe, expect, it } from 'vitest'
import { BORDER_MM, cornerOf, fromPage, groundM, heldAt, inView, isHandleBelow, isHandleWordless, mapMm, movedBy, outline, pageMm, scaleError, toPage } from '../geometry'
import type { MapSheet } from '../types'
import { distanceM } from './support/geodesic'
import { SLANY_SHEET } from './support/slany'

const PORTRAIT_A3: MapSheet = { ...SLANY_SHEET, paper: 'a3', orientation: 'portrait', scale: 250_000 }

describe('the size of a sheet', () => {
  it('is the paper of ISO 216, turned as it is held', () => {
    expect(pageMm(SLANY_SHEET)).toEqual({ width: 297, height: 210 })
    expect(pageMm({ paper: 'a4', orientation: 'portrait' })).toEqual({ width: 210, height: 297 })
    expect(pageMm(PORTRAIT_A3)).toEqual({ width: 297, height: 420 })
  })

  it('leaves 5 mm of white on every side for the printer', () => {
    expect(mapMm(SLANY_SHEET)).toEqual({ width: 287, height: 200 })
    // 287 mm × 200 000 = 57.4 km; 200 mm × 200 000 = 40 km.
    expect(groundM(SLANY_SHEET)).toEqual({ width: 57_400, height: 40_000 })
    expect(groundM(PORTRAIT_A3)).toEqual({ width: 71_750, height: 102_500 })
  })
})

describe('a sheet on the Earth', () => {
  it.each([['A4 on its side at 1 : 200 000', SLANY_SHEET], ['A3 upright at 1 : 250 000', PORTRAIT_A3]])('%s: its sides are as long on the ellipsoid as on the paper, within 0.02 %%', (_, sheet) => {
    const ring = outline(sheet, 0, 1), { width, height } = groundM(sheet)
    const [nw, ne, se, sw] = ring
    // Measured by Vincenty's formula, which knows nothing of the projection.
    for (const [from, to, metres] of [[nw, ne, width], [sw, se, width], [nw, sw, height], [ne, se, height]] as const) {
      expect(Math.abs(distanceM(from, to) / metres - 1)).toBeLessThan(0.0002)
    }
    // A rectangle: both diagonals are equal, and as long as Pythagoras says.
    expect(Math.abs(distanceM(nw, se) / Math.hypot(width, height) - 1)).toBeLessThan(0.0002)
    expect(Math.abs(distanceM(nw, se) - distanceM(ne, sw))).toBeLessThan(2)
  })

  it('has 1 km as 5 mm anywhere on the page at 1 : 200 000', () => {
    const at = fromPage(SLANY_SHEET)
    // Pieces of 50 mm in all directions, in the corners and in the middle: 10 km each.
    for (const [x, y, dx, dy] of [[10, 10, 50, 0], [240, 150, 50, 0], [10, 150, 0, 50], [280, 10, 0, 50], [120, 80, 30, 40], [30, 190, 40, -30]]) {
      const metres = distanceM(at(x, y), at(x + dx, y + dy))
      // Within 0.02 %: two metres in ten kilometres, a hundredth of a millimetre on the paper.
      expect(Math.abs(metres - 10_000)).toBeLessThan(2)
    }
  })

  it('puts its middle in the middle of the page and gives every place on the paper back', () => {
    const page = toPage(SLANY_SHEET), at = fromPage(SLANY_SHEET)
    expect(page([SLANY_SHEET.lng, SLANY_SHEET.lat])).toEqual([148.5, 105])
    for (const [x, y] of [[0, 0], [297, 210], [33.3, 177.7]]) {
      const [backX, backY] = page(at(x, y))
      expect(backX).toBeCloseTo(x, 6)
      expect(backY).toBeCloseTo(y, 6)
    }
  })

  it('stands upright on a map with the north up, and only its sides lean as the meridians do', () => {
    const [nw, ne, se, sw] = outline(SLANY_SHEET, 0, 1), across = Math.cos(50.2 * Math.PI / 180)
    const degrees = (radians: number) => radians * 180 / Math.PI
    // The two ends of the upper edge lie equally far north: with the meridian of the chart, 15° E, it rose by 0.7°.
    expect(ne[1]).toBeCloseTo(nw[1], 6)
    expect(se[1]).toBeCloseTo(sw[1], 6)
    // Each side leans by half the width in degrees of longitude × sin 50°: 0.4° × 0.77 = 0.31° on this A4.
    // Outwards to the north: the meridians run together there, the sides of the paper do not.
    const lean = degrees(Math.atan2((sw[0] - nw[0]) * across, nw[1] - sw[1]))
    expect(lean).toBeGreaterThan(0.27)
    expect(lean).toBeLessThan(0.35)
    expect(degrees(Math.atan2((ne[0] - se[0]) * across, ne[1] - se[1]))).toBeCloseTo(lean, 2)
  })

  // Regression, 2027-01-01: the label lay inside the frame and covered two points of the course on a phone.
  it('has its handle above the frame, and below it only when there is no room above and there is below', () => {
    // Upper edge 300 px down a map of 600 px: above.
    expect(isHandleBelow(300, 500, 600)).toBe(false)
    // Upper edge under the tools at the top of the map, or beyond it: below.
    expect(isHandleBelow(40, 400, 600)).toBe(true)
    expect(isHandleBelow(-200, 400, 600)).toBe(true)
    // A frame taller than the map has room at neither edge: above, where the fit of the view leaves room for it.
    expect(isHandleBelow(40, 590, 600)).toBe(false)
    // What is brought into view with a sheet reaches a tenth of its height above it, for the handle.
    const [, north] = inView(SLANY_SHEET).at(-1)!, top = cornerOf(SLANY_SHEET)[1], bottom = cornerOf(SLANY_SHEET, true)[1]
    expect((north - top) / (top - bottom)).toBeCloseTo(0.1, 2)
  })

  it('is held by its lower corner as exactly as by its upper one', () => {
    const lower = cornerOf(SLANY_SHEET, true)
    expect(toPage(SLANY_SHEET)(lower)[1]).toBeCloseTo(pageMm(SLANY_SHEET).height - BORDER_MM, 6)
    const held = heldAt(SLANY_SHEET, [14.5, 50.0], true)
    expect(cornerOf(held, true)[0]).toBeCloseTo(14.5, 5)
    expect(cornerOf(held, true)[1]).toBeCloseTo(50.0, 5)
    expect(heldAt(SLANY_SHEET, lower, true)).toEqual(SLANY_SHEET)
  })

  it('is held by the north-west corner of its map', () => {
    const corner = cornerOf(SLANY_SHEET)
    expect(toPage(SLANY_SHEET)(corner)[0]).toBeCloseTo(BORDER_MM, 6)
    const held = heldAt(SLANY_SHEET, [14.5, 50.0])
    expect(cornerOf(held)[0]).toBeCloseTo(14.5, 5)
    expect(cornerOf(held)[1]).toBeCloseTo(50.0, 5)
    // Putting it back where it was changes nothing, also not in the last stored digit.
    expect(heldAt(SLANY_SHEET, corner)).toEqual(SLANY_SHEET)
  })

  it('moves along its own sides by metres on the ground', () => {
    const moved = movedBy(SLANY_SHEET, 5000, -2000), page = toPage(SLANY_SHEET)
    const [x, y] = page([moved.lng, moved.lat])
    // 5 km are 25 mm to the right, 2 km are 10 mm down.
    expect(x).toBeCloseTo(148.5 + 25, 2)
    expect(y).toBeCloseTo(105 + 10, 2)
    expect(Math.abs(distanceM([SLANY_SHEET.lng, SLANY_SHEET.lat], [moved.lng, moved.lat]) - Math.hypot(5000, 2000))).toBeLessThan(1.5)
  })

  it('draws its edge and the band inside it as closed rings', () => {
    const edge = outline(SLANY_SHEET), band = outline(SLANY_SHEET, 2 * 1852)
    expect(edge).toHaveLength(33)
    expect(edge.at(-1)).toEqual(edge[0])
    // 2 NM inside: the band's corner is 3704 m × √2 from the corner of the map.
    expect(Math.abs(distanceM(edge[0], band[0]) - 3704 * Math.SQRT2)).toBeLessThan(2)
    // A band that meets itself in the middle leaves no ring.
    expect(outline(SLANY_SHEET, 20_000)).toEqual([])
  })

  it('says how far from true its scale is: next to nothing in Czechia, 1.5 % in Spain', () => {
    expect(scaleError(SLANY_SHEET)).toBeLessThan(0.0002)
    // The southern tip of Czechia, 48.55° N: 0.025 % on an A4 and 0.035 % on an A3, which the manuals round to 0.04 %.
    const tip = { ...SLANY_SHEET, lng: 14.33, lat: 48.55 }
    expect(scaleError(tip) * 100).toBeCloseTo(0.025, 2)
    expect(scaleError({ ...tip, paper: 'a3', orientation: 'portrait' }) * 100).toBeCloseTo(0.035, 2)
    expect(scaleError({ ...SLANY_SHEET, lat: 48.6 })).toBeLessThan(0.0005)
    expect(scaleError({ ...SLANY_SHEET, lng: -3.7, lat: 40.4 })).toBeGreaterThan(0.01)
  })
})

// Regression, 2027-01-02: at 320 px the handle was wider than the frame, at 390 px it lay over the tools of the map.
describe('the words of the handle', () => {
  it('are left out on a frame narrower than they are, and on the map of an upright phone', () => {
    expect(isHandleWordless(140, 900)).toBe(true)
    expect(isHandleWordless(199, 900)).toBe(true)
    expect(isHandleWordless(260, 320)).toBe(true)
    expect(isHandleWordless(330, 390)).toBe(true)
  })
  it('stay on a frame with room for them on a wider map, and while the map has no size yet', () => {
    expect(isHandleWordless(200, 480)).toBe(false)
    expect(isHandleWordless(800, 1366)).toBe(false)
    expect(isHandleWordless(800, 0)).toBe(false)
  })
})
