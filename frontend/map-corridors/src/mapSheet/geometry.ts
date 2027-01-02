import type { LngLat } from '@airq/shared-route-network'
import { chartAt } from './projection'
import type { MapSheet, Orientation, Paper } from './types'

/** Metres in a nautical mile. */
export const NM_M = 1852

/**
 * The white band around the printed map, in millimetres. Hardly any printer in an office or
 * a club prints to the edge of the paper: what would lie in the last 3 to 5 mm is cut off, or
 * the whole page is made smaller to save it and the scale is gone. So the map ends before
 * that, and the frame on screen is exactly what comes out of the printer.
 */
export const BORDER_MM = 5

/** The long and the short side of the paper in millimetres (ISO 216). */
const PAPER_MM: Record<Paper, readonly [long: number, short: number]> = { a4: [297, 210], a3: [420, 297] }

export interface Size { width: number; height: number }

/** The whole paper in millimetres, as it is held. */
export function pageMm({ paper, orientation }: { paper: Paper; orientation: Orientation }): Size {
  const [long, short] = PAPER_MM[paper]
  return orientation === 'landscape' ? { width: long, height: short } : { width: short, height: long }
}

/** The printed map on that paper in millimetres: the paper without its white band. */
export function mapMm(sheet: { paper: Paper; orientation: Orientation }): Size {
  const { width, height } = pageMm(sheet)
  return { width: width - 2 * BORDER_MM, height: height - 2 * BORDER_MM }
}

/** What the printed map covers, in metres on the ground. */
export function groundM(sheet: Pick<MapSheet, 'paper' | 'orientation' | 'scale'>): Size {
  const { width, height } = mapMm(sheet)
  return { width: (width * sheet.scale) / 1000, height: (height * sheet.scale) / 1000 }
}

/** The band that should stay free, in metres on the ground. */
export const marginM = ({ marginNm }: Pick<MapSheet, 'marginNm'>): number => marginNm * NM_M

/** Six decimals of a degree are 11 cm: enough for a sheet, and the stored number stays short. */
const rounded = (degrees: number) => Math.round(degrees * 1e6) / 1e6

/** The sheet with its middle at `centre`. */
export const centredAt = <T extends Pick<MapSheet, 'lng' | 'lat'>>(sheet: T, [lng, lat]: LngLat): T => ({ ...sheet, lng: rounded(lng), lat: rounded(lat) })

/** The sheet moved by so many metres to the east and to the north, along its own sides. */
export function movedBy(sheet: MapSheet, eastM: number, northM: number): MapSheet {
  const chart = chartAt(sheet.lng), [x, y] = chart.forward([sheet.lng, sheet.lat])
  return centredAt(sheet, chart.inverse(x + eastM, y + northM))
}

/**
 * A place on the paper for a place on the Earth: millimetres from the left and from the top
 * edge of the page. Everything that is drawn on the sheet, and every question whether
 * something lies on it, goes through this one function.
 */
export function toPage(sheet: MapSheet): (at: LngLat) => [x: number, y: number] {
  const chart = chartAt(sheet.lng), [cx, cy] = chart.forward([sheet.lng, sheet.lat]), { width, height } = pageMm(sheet), perM = 1000 / sheet.scale
  return (at) => {
    const [x, y] = chart.forward(at)
    return [width / 2 + (x - cx) * perM, height / 2 - (y - cy) * perM]
  }
}

/** The place on the Earth for millimetres from the left and the top edge of the page. */
export function fromPage(sheet: MapSheet): (x: number, y: number) => LngLat {
  const chart = chartAt(sheet.lng), [cx, cy] = chart.forward([sheet.lng, sheet.lat]), { width, height } = pageMm(sheet), perMm = sheet.scale / 1000
  return (x, y) => chart.inverse(cx + (x - width / 2) * perMm, cy - (y - height / 2) * perMm)
}

/**
 * The edge of the printed map as a closed ring, from the north-west corner clockwise, moved
 * inwards by `insetM` metres on the ground. Every side is cut into `parts`: a straight line
 * on the paper is a slight curve on the screen, up to 0.4 mm of an A4 at 1 : 200 000.
 */
export function outline(sheet: MapSheet, insetM = 0, parts = 8): LngLat[] {
  const { width, height } = mapMm(sheet), inset = (insetM * 1000) / sheet.scale, at = fromPage(sheet)
  const left = BORDER_MM + inset, top = BORDER_MM + inset, right = BORDER_MM + width - inset, bottom = BORDER_MM + height - inset
  // A band wider than half the sheet leaves nothing inside.
  if (right <= left || bottom <= top) return []
  const corners = [[left, top], [right, top], [right, bottom], [left, bottom]]
  const ring = corners.flatMap(([x, y], i) => {
    const [nextX, nextY] = corners[(i + 1) % 4]
    return Array.from({ length: parts }, (_, part) => at(x + ((nextX - x) * part) / parts, y + ((nextY - y) * part) / parts))
  })
  return [...ring, ring[0]]
}

/**
 * What has to be in view for the sheet to be worked with: its edge, and a tenth of its height
 * above it, where its handle stands on the upper edge.
 */
export const inView = (sheet: MapSheet): LngLat[] => [...outline(sheet), fromPage(sheet)(BORDER_MM, BORDER_MM - mapMm(sheet).height / 10)]

/**
 * Whether the handle of a sheet stands below it: when there is no room for it above the
 * upper edge, which is `top` pixels from the top of the map, and there is room under the
 * lower one, `bottom` pixels from it. Never inside the frame, where it would cover the map.
 */
export const isHandleBelow = (top: number, bottom: number, mapHeight: number, room = 96): boolean => top < room && bottom < mapHeight - room / 2

/**
 * Below this width of the frame on screen, in pixels, its handle is the grip alone and its
 * name is not written: on a phone the words were wider than the sheet (2027-01-02).
 */
export const WORDLESS_HANDLE_PX = 200
/** A map narrower than this, in pixels, is a phone held upright: the words of the handle would lie over the tools of the map. */
export const WORDLESS_MAP_PX = 480

/** Whether the handle is the grip alone, for a frame and a map of these widths on screen (a map of no width is not laid out yet). */
export const isHandleWordless = (frameWidth: number, mapWidth: number): boolean => frameWidth < WORDLESS_HANDLE_PX || (mapWidth > 0 && mapWidth < WORDLESS_MAP_PX)

/** The corner of the printed map the sheet is held by: the north-west one, or the south-west one when its handle stands below. */
export const cornerOf = (sheet: MapSheet, isLower = false): LngLat => fromPage(sheet)(BORDER_MM, isLower ? pageMm(sheet).height - BORDER_MM : BORDER_MM)

/**
 * The sheet put so that the corner of its map it is held by is at `corner`. The projection of a
 * sheet goes by its middle, so the middle is found in steps: moved by what the corner still
 * misses. A sheet moves almost without turning, and the third step is below the stored digit.
 */
export function heldAt(sheet: MapSheet, corner: LngLat, isLower = false): MapSheet {
  let held = sheet
  for (let step = 0; step < 4; step++) {
    const [lng, lat] = cornerOf(held, isLower)
    held = { ...held, lng: held.lng + corner[0] - lng, lat: held.lat + corner[1] - lat }
  }
  return centredAt(sheet, [held.lng, held.lat])
}

/**
 * How far the scale of the sheet is from true at worst, as a part of one: the projection is
 * exact on 49° and 51° N only. In Czechia it is below 0.04 % (0.025 % on an A4 and 0.035 %
 * on an A3 at 48.55° N, its southern tip), 0.1 mm over the long side of an A4;
 * in Spain it would be 1.5 %, and the user has to be told.
 */
export function scaleError(sheet: MapSheet): number {
  const at = fromPage(sheet), { width, height } = pageMm(sheet)
  // The scale depends on the latitude alone, and its extremes on a sheet are at its corners or at 50° N.
  const lats = [at(0, 0)[1], at(width / 2, 0)[1], at(0, height)[1], at(width / 2, height)[1], sheet.lat]
  return Math.max(...lats.map((lat) => Math.abs(chartAt(sheet.lng).scaleAt(lat) - 1)))
}
