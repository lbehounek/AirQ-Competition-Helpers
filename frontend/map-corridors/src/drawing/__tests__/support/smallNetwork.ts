// Map data of one small country: a river, a road and a railway between the places below.
// Small enough to know every answer beforehand.

import { vi } from 'vitest'
import { CourseDataError, encodeTile, TILE_FORMAT, type AirfieldsFile, type CourseDataFailure, type Layer, type LngLat } from '@airq/shared-route-network'

/** Places of a course. The river leads from A to B, the road from B to C; to D leads nothing. */
export const A: LngLat = [15.03, 50.05], B: LngLat = [15.13, 50.07], C: LngLat = [15.16, 50.15], D: LngLat = [15.05, 50.16]
/** A place without any data. */
export const ABROAD: LngLat = [18.9, 47.5]

const RIVER: LngLat[] = [A, [15.06, 50.073], [15.09, 50.052], B]
const ROAD: LngLat[] = [B, [15.155, 50.1], [15.14, 50.12], C]
const LINES: Partial<Record<Layer, LngLat[]>> = { water: RIVER, road: ROAD }
/** The bends of the river between A and B, to be found in a leg that follows it. */
export const RIVER_BEND = RIVER[1]

/** One line, or several that do not meet. */
type Lines = LngLat[] | LngLat[][]
const isOne = (lines: Lines): lines is LngLat[] => typeof lines[0][0] === 'number'
const tileOf = (lines: Lines) => encodeTile((isOne(lines) ? [lines] : lines).map((line) => ({ kind: 0, points: Int32Array.from(line.flat().map((degrees) => Math.round(degrees * 1e5))) })))
const buffer = (content: Uint8Array | string) => new Uint8Array(typeof content === 'string' ? new TextEncoder().encode(content) : content).buffer as ArrayBuffer

const indexOf = (layers: readonly string[]) => ({
  format: TILE_FORMAT, area: 'test', tile: 0.2, data: '2026-12-01', attribution: '',
  layers: Object.fromEntries(layers.map((layer) => [layer, { '75_250': 1 }])),
})

/** One area over the river, from the ground, and one drop zone, which is not shown at first. */
const ring: LngLat[] = [[15.07, 50.04], [15.1, 50.04], [15.1, 50.09], [15.07, 50.09], [15.07, 50.04]]
/** The border of the small country: all the places above are in it. Its map has an empty part behind, like the real one. */
export const BORDER: LngLat[] = [[14, 49], [16.5, 49], [16.5, 51], [14, 51], [14, 49]]
export const airspaceOf = (day: string) => ({
  format: 1, data: day, covered: BORDER,
  areas: [
    { name: 'LKR99 TEST', kind: 'R', class: '', from: 'GND', to: '4000 ft', ground: true, ring },
    { name: 'DROP TEST', kind: 'drop', class: '', from: 'GND', to: 'FL 95', ground: true, ring },
  ],
})
/** Two airfields beside the course, for the search. */
export const AIRFIELDS: AirfieldsFile = {
  format: 1, data: '2026-12-01', attribution: '',
  airfields: [{ name: 'Letiště Lhota', code: 'LKLH', kind: 'airfield', at: [15.1, 50.1] }, { name: 'Lhotka', code: 'LKLHOT', kind: 'ultralight', at: [15.05, 50.12] }],
}
const today = () => new Date().toISOString().slice(0, 10)

/** Map data in memory, which a test can break or hold back. `more` has other lines in it than the river and the road. */
export function smallNetwork(more: Partial<Record<Layer, Lines>> = {}) {
  const lines = { ...LINES, ...more }
  const files: Record<string, Uint8Array | string> = {
    'index.json': JSON.stringify(indexOf(Object.keys(lines))),
    'airspace.json': JSON.stringify(airspaceOf(today())),
    'airfields.json': JSON.stringify(AIRFIELDS),
    ...Object.fromEntries(Object.entries(lines).map(([layer, line]) => [`${layer}/75_250.bin`, tileOf(line)])),
  }
  const broken = new Map<string, CourseDataFailure>()
  let gate: Promise<void> | null = null, open = () => {}, holdsAirspace = false
  const read = vi.fn(async (path: string) => {
    if (gate && (holdsAirspace || path !== 'airspace.json')) await gate
    const failure = [...broken].find(([part]) => path.includes(part))?.[1]
    if (failure) throw new CourseDataError(failure, path)
    if (!(path in files)) throw new CourseDataError('missing', path)
    return buffer(files[path])
  })
  return {
    read, files,
    /** Every file whose name contains `part` fails from now on, until `mend`. */
    breakFiles: (part: string, failure: CourseDataFailure) => { broken.set(part, failure) },
    mend: () => broken.clear(),
    /** The map data do not come until `release`, and with `airspace` neither does the airspace. */
    hold: ({ airspace = false } = {}) => { holdsAirspace = airspace; gate = new Promise((resolve) => { open = () => { gate = null; resolve() } }) },
    release: () => open(),
  }
}
export type SmallNetwork = ReturnType<typeof smallNetwork>
