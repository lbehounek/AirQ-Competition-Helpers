// A course that crosses itself 2 NM after SP. Whether a photo beside the crossing belongs
// to the first leg or to the last one depends on the option of photos from 1 NM after SP.

import type { Feature, GeoJSON } from 'geojson'

export type XY = [number, number]
const NM = 1852
/** A place `x` NM east and `y` NM north of the start, as [lng, lat] near 50° N. */
export const at = ([x, y]: XY): XY => [15 + (x * NM) / (111_195 * Math.cos((50 * Math.PI) / 180)), 50 + (y * NM) / 111_195]
/** A drawn line through places given in NM. */
export const line = (...points: XY[]): Feature =>
  ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(at) } })
/** A named point of the route. */
export const waypoint = (name: string, p: XY): Feature =>
  ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: at(p) } })
/** A parsed course file. */
export const file = (...features: Feature[]): GeoJSON => ({ type: 'FeatureCollection', features })
/** A leg drawn as dashes of 400 m with spaces of the same length. */
export function dashed(from: XY, to: XY): Feature[] {
  const lengthNm = Math.hypot(to[0] - from[0], to[1] - from[1])
  const pieces = 2 * Math.round((lengthNm * NM) / 800) + 1
  const point = (k: number): XY => [from[0] + ((to[0] - from[0]) * k) / pieces, from[1] + ((to[1] - from[1]) * k) / pieces]
  return Array.from({ length: (pieces + 1) / 2 }, (_, i) => line(point(2 * i), point(2 * i + 1)))
}

// SP east 12 NM, north 6, west to x = 2, and the last leg south across the first
// one, 2 NM after SP.
export const ROUTE: XY[] = [[0, 0], [12, 0], [12, 6], [2, 6], [2, -6]]
/** Names of the points above. */
export const NAMES = ['SP', 'TP 1', 'TP 2', 'TP 3', 'FP']
/** The course file with its legs drawn as given. */
export const crossing = (drawn: Feature[]) => file(...drawn, ...ROUTE.map((p, i) => waypoint(NAMES[i], p)))
/** Beside the crossing: nearer to the first leg, and inside the corridor of the last one. */
export const BESIDE: XY[] = [[2.05, 0.02], [1.95, -0.03], [2.1, 0.05], [1.9, -0.08]]
