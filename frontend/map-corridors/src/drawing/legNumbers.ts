// The numbers a builder writes down for the crews: the heading of a leg and its time.
import { secondsAt, unitsOf, type Discipline } from '@airq/shared-discipline'
import type { CourseDrawing, LngLat } from '@airq/shared-route-network'

type Leg = CourseDrawing['legs'][number]

/**
 * Where the browser keeps the speed. Knots and km/h each have their own place: a bare number
 * says nothing about its unit, and 70 kt read as 70 km/h would nearly double every time.
 */
export const speedKey = (discipline: Discipline): string => (unitsOf(discipline).speed === 'kt' ? 'airq.drawing.speedKt' : 'airq.drawing.speedKmh')

/** A speed somebody typed or the browser remembered, in the unit of the discipline; null for none and for what makes no sense there. */
export function speedOf(typed: string | null, discipline: Discipline): number | null {
  const value = Number((typed ?? '').trim().replace(',', '.')), { min, max } = unitsOf(discipline).speedLimits
  return Number.isFinite(value) && value >= min && value <= max ? value : null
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

/** How long a way takes at a speed in the unit of the discipline, in whole seconds. */
export const secondsFor = (metres: number, speed: number, discipline: Discipline): number => secondsAt(metres, speed, unitsOf(discipline).length)

/** "8:24", and with hours "1:02:05". */
export function clock(seconds: number): string {
  const two = (value: number) => String(value).padStart(2, '0')
  const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60
  return hours ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`
}
