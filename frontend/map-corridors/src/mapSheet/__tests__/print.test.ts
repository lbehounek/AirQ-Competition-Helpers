import { describe, expect, it } from 'vitest'
import { BORDER_MM, fromPage } from '../geometry'
import { barOf, MAP_DPI, MAX_PAGE_PX, PAGE_DPI, planPage } from '../print/pagePlan'
import { CELL_OVERLAP_PX, layMap, pageFor } from '../print/drawPage'
import { pdfOfJpeg } from '../print/pdf'
import { sheetFileName } from '../print/printSheet'
import type { MapSheet } from '../types'
import { distanceM } from './support/geodesic'
import { SLANY_SHEET } from './support/slany'

const UPRIGHT_A3: MapSheet = { ...SLANY_SHEET, paper: 'a3', orientation: 'portrait', scale: 250_000 }
const RAD = Math.PI / 180

/**
 * Where a place lies in a web map of this middle and zoom, in pixels: the formulas every map
 * library uses (512 pixels for the world at zoom 0), written here once more so that the plan
 * is not its own witness.
 */
function webMapPixel([lng, lat]: readonly [number, number], { width, height, center, zoom }: ReturnType<typeof planPage>['source']) {
  const world = 512 * 2 ** zoom
  const x = (at: number) => ((at + 180) / 360) * world, y = (at: number) => (0.5 - Math.log(Math.tan(Math.PI / 4 + (at * RAD) / 2)) / (2 * Math.PI)) * world
  return [width / 2 + x(lng) - x(center[0]), height / 2 + y(lat) - y(center[1])]
}

describe('the plan of a printed page', () => {
  it('makes every page at 300 dpi and draws the base map under it at 150 dpi, within what a graphics card draws at once', () => {
    const a4 = planPage(SLANY_SHEET), a3 = planPage(UPRIGHT_A3)
    expect([a4.width, a4.height, a4.dpi, a4.detail]).toEqual([3508, 2480, 300, 0.5])
    // Regression, 2027-01-02: an A3 at 300 dpi is 17.4 million pixels, more than Safari before iOS 18 draws (16.8).
    expect([a3.width, a3.height, a3.dpi]).toEqual([3391, 4795, 290])
    expect(a3.detail).toBeCloseTo(150 / 290, 12)
    for (const paper of ['a4', 'a3'] as const) {
      for (const orientation of ['landscape', 'portrait'] as const) {
        const { width, height } = planPage({ ...SLANY_SHEET, paper, orientation })
        expect(width * height, `${paper} ${orientation}`).toBeLessThanOrEqual(MAX_PAGE_PX)
      }
    }
    expect([PAGE_DPI, MAP_DPI]).toEqual([300, 150])
    for (const { source, width, height } of [a4, a3]) {
      expect(Math.max(source.width, source.height)).toBeLessThanOrEqual(4096)
      // Half the page, and only what the turn of the chart needs more.
      expect(source.width).toBeGreaterThan(width / 2)
      expect(source.width).toBeLessThan((width / 2) * 1.05)
      expect(source.height).toBeGreaterThan(height / 2)
      expect(source.height).toBeLessThan((height / 2) * 1.05)
    }
    // 5 mm of white: 59 pixels at 300 dpi.
    expect(a4.map).toEqual({ x: 59, y: 59, width: 3390, height: 2362 })
  })

  it('draws the base map as at 1 : 200 000 on a screen of 150 dpi: zoom 10.5 at Slaný', () => {
    // 200 m to a millimetre and 150 dots to 25.4 mm are 33.87 m to a dot; the world at zoom 0 has 512 dots for 40 075 km of the equator, cos(50.22°) of that here.
    expect(planPage(SLANY_SHEET).source.zoom).toBeCloseTo(Math.log2((40_075_017 * Math.cos(50.22 * RAD)) / 512 / 33.867), 3)
    expect(planPage(SLANY_SHEET).source.zoom).toBeCloseTo(10.53, 1)
  })

  it.each([['A4 on its side', SLANY_SHEET], ['A3 upright', UPRIGHT_A3]])('%s: asks the map library for exactly the picture it then cuts up', (_, sheet) => {
    const plan = planPage(sheet), at = fromPage(sheet)
    for (const [x, y] of [[0, 0], [plan.width, 0], [0, plan.height], [plan.width, plan.height], [plan.width / 2, plan.height / 3]]) {
      const [lng, lat] = at(x / plan.perMm, y / plan.perMm), [wantX, wantY] = webMapPixel([lng, lat], plan.source), [sx, sy] = plan.toSource(x, y)
      expect(Math.abs(sx - wantX)).toBeLessThan(0.01)
      expect(Math.abs(sy - wantY)).toBeLessThan(0.01)
      // And every pixel of the page has its pixel in the drawn map.
      expect(sx).toBeGreaterThanOrEqual(0)
      expect(sx).toBeLessThanOrEqual(plan.source.width)
      expect(sy).toBeGreaterThanOrEqual(0)
      expect(sy).toBeLessThanOrEqual(plan.source.height)
    }
  })

  it.each([['A4 on its side', SLANY_SHEET], ['A3 upright', UPRIGHT_A3]])('%s: every cell lays the map within a tenth of a pixel of its true place', (_, sheet) => {
    const plan = planPage(sheet)
    let worst = 0
    for (const { x, y, width, height, matrix: [a, b, c, d, e, f] } of plan.cells) {
      // The corners of a cell are the farthest from its middle, where it is exact.
      for (const [px, py] of [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]) {
        const [sx, sy] = plan.toSource(px, py)
        worst = Math.max(worst, Math.hypot(a * sx + c * sy + e - px, b * sx + d * sy + f - py))
      }
    }
    // A tenth of a pixel of the page is 0.008 mm on the paper.
    expect(worst).toBeLessThan(0.1)
    // The cells cover the page once: no gap and nothing twice.
    expect(plan.cells.reduce((sum, { width, height }) => sum + width * height, 0)).toBe(plan.width * plan.height)
  })

  it('would be 0.6 mm off in the corners of an A4 without the cells: the map as the library draws it is not true to scale', () => {
    const whole = planPage(SLANY_SHEET, 300, Infinity), [a, b, c, d, e, f] = whole.cells[0].matrix
    const [sx, sy] = whole.toSource(0, 0), offMm = Math.hypot(a * sx + c * sy + e, b * sx + d * sy + f) / whole.perMm
    expect(offMm).toBeGreaterThan(0.5)
    expect(offMm).toBeLessThan(0.75)
  })

  it('puts two places 10 km apart 50 mm apart on the page at 1 : 200 000', () => {
    const plan = planPage(SLANY_SHEET), slany: [number, number] = [14.0886, 50.2167], kladno: [number, number] = [14.1053, 50.1473]
    const from = plan.project(slany), to = plan.project(kladno)
    const mm = Math.hypot(to.x - from.x, to.y - from.y) / plan.perMm
    // The distance on the ellipsoid, by Vincenty: 7 811 m, so 39.06 mm.
    expect(Math.abs(mm - distanceM(slany, kladno) / 200)).toBeLessThan(0.02)
    // The middle of the sheet is the middle of the page.
    expect(plan.project([SLANY_SHEET.lng, SLANY_SHEET.lat])).toEqual({ x: 148.5 * plan.perMm, y: 105 * plan.perMm })
    expect(BORDER_MM * plan.perMm).toBeCloseTo(59.06, 1)
  })

  it.each([
    [200_000, 1000, 10_000, 5], [250_000, 1000, 10_000, 5], [100_000, 1000, 5000, 5], [50_000, 1000, 2000, 4],
    [200_000, 1852, 5 * 1852, 5], [50_000, 1852, 1852, 5],
  ])('draws a round scale bar near 50 mm: 1 : %i with a unit of %i m is %i m long', (scale, unit, lengthM, parts) => {
    expect(barOf(scale, unit)).toEqual({ lengthM, parts })
  })
})

describe('the PDF of a page', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])
  const pdf = pdfOfJpeg(jpeg, { width: 3508, height: 2480 }, { width: 297, height: 210 }, 'Slaný (2027) \\ cup')
  const text = new TextDecoder('latin1').decode(pdf)

  it('has a page of exactly the paper: 297 × 210 mm are 841.89 × 595.28 points', () => {
    expect(text).toContain('/MediaBox [0 0 841.890 595.276]')
    expect(text).toContain('q 841.890 0 0 595.276 0 0 cm /Map Do Q')
    expect(text).toContain('/Width 3508 /Height 2480')
    // Viewers that obey it print at 100 % without being told.
    expect(text).toContain('/PrintScaling /None')
  })

  it('holds the picture as it is and says where every object begins', () => {
    const at = text.indexOf('stream\n') + 7
    expect([...pdf.subarray(at, at + jpeg.length)]).toEqual([...jpeg])
    expect(text).toContain(`/Length ${jpeg.length}`)
    const xref = Number(/startxref\n(\d+)/.exec(text)![1])
    expect(text.slice(xref, xref + 4)).toBe('xref')
    const offsets = [...text.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((found) => Number(found[1]))
    expect(offsets).toHaveLength(6)
    offsets.forEach((offset, i) => expect(text.slice(offset, offset + 7)).toBe(`${i + 1} 0 obj`))
    expect(text.startsWith('%PDF-1.4\n')).toBe(true)
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
  })

  it('writes a title that cannot break the file', () => expect(text).toContain('/Title (Slany 2027  cup)'))
})

describe('the name of the file', () => {
  it('says which competition, paper and scale', () => {
    expect(sheetFileName('Slaný 2027', SLANY_SHEET)).toBe('map-sheet-slany-2027-a4-200000.pdf')
    expect(sheetFileName(null, UPRIGHT_A3)).toBe('map-sheet-a3-250000.pdf')
  })
})

/** A canvas that draws nothing and remembers what it was asked to draw. */
function recorder() {
  const calls: { name: string; args: unknown[] }[] = []
  const ctx = new Proxy({ measureText: (text: string) => ({ width: text.length * 20 }) } as Record<string, unknown>, {
    get: (target, name: string) => target[name] ?? ((...args: unknown[]) => { calls.push({ name, args }) }),
    set: (target, name: string, value) => { calls.push({ name: `set ${name}`, args: [value] }); target[name] = undefined; return true },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls, named: (name: string) => calls.filter((call) => call.name === name).map(({ args }) => args) }
}

describe('the drawn page', () => {
  // Regression, 2027-01-02: 33 of the 356 edges between the cells of an A4 were printed as dark hairlines.
  it('lays the cells onto white, each one pixel over its neighbours, so that no edge between them stays half drawn', () => {
    const plan = planPage(SLANY_SHEET), { ctx, calls, named } = recorder()
    layMap(ctx, {} as HTMLCanvasElement, plan)
    // White first, over the whole page.
    expect(calls[0]).toEqual({ name: 'set fillStyle', args: ['#fff'] })
    expect(calls[1]).toEqual({ name: 'fillRect', args: [0, 0, plan.width, plan.height] })
    const clips = named('rect')
    expect(clips).toHaveLength(plan.cells.length)
    plan.cells.forEach(({ x, y, width, height }, i) => expect(clips[i]).toEqual([x - CELL_OVERLAP_PX, y - CELL_OVERLAP_PX, width + 2 * CELL_OVERLAP_PX, height + 2 * CELL_OVERLAP_PX]))
    expect(CELL_OVERLAP_PX).toBeGreaterThanOrEqual(1)
  })

  // Regression, 2027-01-02: what lies off the sheet was named at its frame.
  it('names the points on the sheet only: one far outside gets no plate pushed onto the page', () => {
    const plan = planPage(SLANY_SHEET), { ctx, named } = recorder()
    const points = [
      { name: 'SP', at: [SLANY_SHEET.lng, SLANY_SHEET.lat] as const, towards: [] },
      { name: 'TP 1', at: [SLANY_SHEET.lng + 2, SLANY_SHEET.lat] as const, towards: [] },
    ]
    pageFor(plan, SLANY_SHEET.scale, { scale: '1 : 200 000', caption: '' }, points).finish(ctx, '')
    const written = named('fillText').map(([text]) => text)
    expect(written).toContain('SP')
    expect(written).not.toContain('TP 1')
  })
})
