// Courses whose lines say which leg they are, as the application writes them.

import type { Feature, GeoJSON } from 'geojson'
import { LEG_PROPERTY } from '@airq/shared-route-network'
import { file, line, waypoint, type XY } from './crossingCourse'

/** A line that says it is leg `order`, through places in NM. */
export const leg = (order: number | string, points: XY[], more: { scenic?: boolean | string; source?: string } = {}): Feature => ({
  ...line(...points),
  properties: {
    [LEG_PROPERTY.order]: order, [LEG_PROPERTY.scenic]: more.scenic ?? false, ...(more.source && { [LEG_PROPERTY.source]: more.source }),
  },
})

/** SP, TP 1, TP 2 … FP for so many points. */
export const pointNamesFor = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => (i === 0 ? 'SP' : i === count - 1 ? 'FP' : `TP ${i}`))

/** The points in which the given legs begin and end. */
export const waypointsOf = (legs: readonly XY[][]): Feature[] => {
  const places = [legs[0][0], ...legs.map(points => points[points.length - 1])]
  return places.map((place, i) => waypoint(pointNamesFor(places.length)[i], place))
}

/** A whole declared course; `scenic` are the numbers of legs without a corridor. */
export const declared = (legs: readonly XY[][], scenic: readonly number[] = []): GeoJSON =>
  file(...waypointsOf(legs), ...legs.map((points, i) => leg(i, points, { scenic: scenic.includes(i) })))

/** A river from `from` eastwards: bends of about 200 m, a vertex every 30 m or so. */
export function river([x, y]: XY, lengthNm: number): XY[] {
  const count = Math.round(lengthNm * 100)
  return Array.from({ length: count + 1 }, (_, i): XY => {
    const t = i / count
    return [x + lengthNm * t, i === 0 || i === count ? y : y + 0.12 * Math.sin(t * lengthNm * 2 * Math.PI * 2)]
  })
}
