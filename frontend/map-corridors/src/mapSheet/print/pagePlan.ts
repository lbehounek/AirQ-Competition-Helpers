import type { LngLat } from '@airq/shared-route-network'
import { BORDER_MM, fromPage, mapMm, pageMm, toPage } from '../geometry'
import type { MapSheet } from '../types'

// From a sheet to the numbers its printed page is made with. Nothing here draws: the map
// library draws a map with the north up (Mercator), and that picture is then laid onto the
// page piece by piece. Mercator is not true to scale: at Slaný one kilometre is 1.1 % longer
// at the upper edge of an upright A4 than at its lower edge, and the sides of the sheet lean
// towards each other as the meridians do. Left as it is, a place would lie
// 0.6 mm from where it belongs in the corners of an A4 and more on an A3.

const MM_PER_INCH = 25.4
/** The radius web maps are computed with, in metres. */
const EARTH_M = 6_378_137
const RAD = Math.PI / 180
/** The side of the whole world in pixels at zoom 0, for both map libraries. */
const WORLD_PX = 512

/** Dots per inch of the finished page: its frame, its scale and the names of the points are that sharp. */
export const PAGE_DPI = 300
/**
 * The most pixels one picture may have: Safari on iPhones and iPads before iOS 18 draws
 * nothing into a bigger one and reports no error. An A3 at 300 dpi would be 17.4 million.
 */
export const MAX_PAGE_PX = 16_777_216

/** The dots per inch a paper is printed with: 300, or the most whole tens its page has room for (290 for an A3). */
export function pageDpi(sheet: Pick<MapSheet, 'paper' | 'orientation'>): number {
  const { width, height } = pageMm(sheet), most = Math.sqrt(MAX_PAGE_PX / ((width / MM_PER_INCH) * (height / MM_PER_INCH)))
  return Math.min(PAGE_DPI, Math.floor(most / 10) * 10)
}
/**
 * Dots per inch of the base map under them. The names of villages are part of the pictures a
 * base map is made of, drawn for a screen; at 300 dpi they were 0.7 mm high on the paper, and
 * nobody reads that in a cockpit or at a desk. At 150 dpi they are 1.4 mm. It is also a
 * quarter of the pixels to draw: a whole A3 fits the 4096 pixels a map library can draw at
 * once, and a slow computer finishes the page before the browser gives up on it.
 */
export const MAP_DPI = 150

/** Where a place lies on the web map of the whole world, in its metres. */
const mercator = ([lng, lat]: LngLat): [x: number, y: number] => [EARTH_M * lng * RAD, EARTH_M * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))]
const fromMercator = (x: number, y: number): LngLat => [x / EARTH_M / RAD, (2 * Math.atan(Math.exp(y / EARTH_M)) - Math.PI / 2) / RAD]

/** One rectangle of the page and how the drawn map is laid into it: the six numbers of `setTransform`. */
export interface Cell { x: number; y: number; width: number; height: number; matrix: [a: number, b: number, c: number, d: number, e: number, f: number] }

export interface PagePlan {
  /** The finished page in pixels, and how many of them make a millimetre. */
  width: number
  height: number
  perMm: number
  dpi: number
  /** The printed map on it, in pixels. */
  map: { x: number; y: number; width: number; height: number }
  /** The map to draw first, with the north up: its size in pixels, its middle and its zoom. */
  source: { width: number; height: number; center: LngLat; zoom: number }
  /** How many pixels of the drawn map make one pixel of the page. */
  detail: number
  /** Where a place on the Earth lies on the page, in pixels. */
  project: (at: LngLat) => { x: number; y: number }
  /** Where a pixel of the page lies in the drawn map. */
  toSource: (x: number, y: number) => [x: number, y: number]
  cells: Cell[]
}

/**
 * The plan of the page for `sheet`. The drawn map covers the whole sheet, with `mapDpi` dots
 * to an inch of paper in the middle of the sheet; cells of about `cellPx` pixels lay it onto the
 * page, 16 × 12 of them on an A4. Within one cell the map is only moved, turned and stretched
 * evenly, which leaves it less than a tenth of a pixel from where the projection puts it
 * (__tests__/print.test.ts).
 */
export function planPage(sheet: MapSheet, dpi = pageDpi(sheet), cellPx = 220, mapDpi = MAP_DPI): PagePlan {
  const perMm = dpi / MM_PER_INCH, page = pageMm(sheet), printed = mapMm(sheet)
  const width = Math.round(page.width * perMm), height = Math.round(page.height * perMm)
  const onPage = toPage(sheet), at = fromPage(sheet)
  const map = { x: Math.round(BORDER_MM * perMm), y: Math.round(BORDER_MM * perMm), width: Math.round(printed.width * perMm), height: Math.round(printed.height * perMm) }

  // What of the world the page covers: its corners and the middles of its sides, because a
  // side of the sheet is a slight curve on the web map and bulges out between its corners.
  const rim = [0, 0.5, 1].flatMap((u) => [0, 0.5, 1].map((v) => mercator(at(page.width * u, page.height * v))))
  const west = Math.min(...rim.map(([x]) => x)), east = Math.max(...rim.map(([x]) => x))
  const south = Math.min(...rim.map(([, y]) => y)), north = Math.max(...rim.map(([, y]) => y))
  // One metre of the web map is cos(latitude) metres on the ground.
  const groundPerPx = (sheet.scale * MM_PER_INCH) / 1000 / mapDpi, perMercator = Math.cos(sheet.lat * RAD) / groundPerPx
  /** A few pixels around, so that the last row of the page never asks for a pixel that is not there. */
  const SPARE = 4
  const source = {
    width: Math.ceil((east - west) * perMercator) + 2 * SPARE, height: Math.ceil((north - south) * perMercator) + 2 * SPARE,
    center: fromMercator((west + east) / 2, (south + north) / 2),
    zoom: Math.log2((perMercator * 2 * Math.PI * EARTH_M) / WORLD_PX),
  }
  const toSource = (x: number, y: number): [number, number] => {
    const [mx, my] = mercator(at(x / perMm, y / perMm))
    return [source.width / 2 + (mx - (west + east) / 2) * perMercator, source.height / 2 - (my - (south + north) / 2) * perMercator]
  }

  const cells: Cell[] = [], columns = Math.max(1, Math.ceil(width / cellPx)), rows = Math.max(1, Math.ceil(height / cellPx))
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      // Whole pixels, so that neighbours meet without a seam and without drawing a pixel twice.
      const x = Math.round((width * column) / columns), y = Math.round((height * row) / rows)
      const w = Math.round((width * (column + 1)) / columns) - x, h = Math.round((height * (row + 1)) / rows) - y
      const cx = x + w / 2, cy = y + h / 2, [sx, sy] = toSource(cx, cy)
      // How the place in the drawn map changes with a step on the page, from one side of the cell to the other.
      const [rightX, rightY] = toSource(x + w, cy), [leftX, leftY] = toSource(x, cy), [downX, downY] = toSource(cx, y + h), [upX, upY] = toSource(cx, y)
      const j11 = (rightX - leftX) / w, j21 = (rightY - leftY) / w, j12 = (downX - upX) / h, j22 = (downY - upY) / h
      // The way back: from the drawn map onto the page, which is what a canvas wants to know.
      const det = j11 * j22 - j12 * j21, a = j22 / det, c = -j12 / det, b = -j21 / det, d = j11 / det
      cells.push({ x, y, width: w, height: h, matrix: [a, b, c, d, cx - a * sx - c * sy, cy - b * sx - d * sy] })
    }
  }
  return {
    width, height, perMm, dpi, map, source, toSource, cells, detail: mapDpi / dpi,
    project: (place) => { const [x, y] = onPage(place); return { x: x * perMm, y: y * perMm } },
  }
}

/** A round length for a scale bar about 50 mm long, in metres, and the number of its parts. */
export function barOf(scale: number, unitM: number): { lengthM: number; parts: number } {
  const wanted = (50 * scale) / 1000 / unitM
  const nice = [1, 2, 5, 10, 20, 50].reduce((best, length) => (Math.abs(Math.log(length / wanted)) < Math.abs(Math.log(best / wanted)) ? length : best))
  return { lengthM: nice * unitM, parts: nice === 2 || nice === 20 ? 4 : 5 }
}
