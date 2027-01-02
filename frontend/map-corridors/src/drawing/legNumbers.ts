// The numbers a builder writes down for the crews: the heading of a leg and its time.
import { secondsAt, unitsOf } from '@airq/shared-discipline'
import type { CourseDrawing, LngLat } from '@airq/shared-route-network'

type Leg = CourseDrawing['legs'][number]

/** The speeds that make sense, in knots: from a slow ultralight to a fast touring plane. */
export const SPEED_KT = unitsOf('rally').speedLimits

/** A speed somebody typed or the browser remembered; null for none and for nonsense. */
export function speedOf(typed: string | null): number | null {
  const value = Number((typed ?? '').trim().replace(',', '.'))
  return Number.isFinite(value) && value >= SPEED_KT.min && value <= SPEED_KT.max ? value : null
}

/** How far north a latitude lies on the map, where a straight line keeps its direction. */
const northing = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))

/**
 * The true track between two places in whole degrees, north is 360 as aviation writes it.
 * Of the line as it is drawn on the map, so it is the same along the whole leg and the same
 * as what a protractor shows in its middle. Null for two places that are one.
 */
export function trueTrack([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number | null {
  if (lng1 === lng2 && lat1 === lat2) return null
  const east = ((lng2 - lng1) * Math.PI) / 180
  const degrees = Math.round((Math.atan2(east, northing(lat2) - northing(lat1)) * 180) / Math.PI + 360) % 360
  return degrees === 0 ? 360 : degrees
}

/** The heading of a leg that is flown straight, null for one that winds or has no way yet. */
export const headingOf = ({ state, line }: Leg): number | null => (state === 'done' && line.length === 2 ? trueTrack(line[0], line[1]) : null)

/** How long a way takes at a speed in knots, in whole seconds. */
export const secondsFor = (metres: number, speedKt: number): number => secondsAt(metres, speedKt, 'NM')

/** "8:24", and with hours "1:02:05". */
export function clock(seconds: number): string {
  const two = (value: number) => String(value).padStart(2, '0')
  const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60
  return hours ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`
}
