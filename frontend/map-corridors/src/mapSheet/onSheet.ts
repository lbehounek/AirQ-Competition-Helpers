import type { LngLat } from '@airq/shared-route-network'
import { BORDER_MM, mapMm, marginM, toPage } from './geometry'
import type { MapSheet } from './types'

/** Where a place lies: on the map and clear of its edge, in the band along the edge, or not on the map at all. */
export type Zone = 'inside' | 'margin' | 'outside'

/** Says for every place in which part of the sheet it lies. */
export function zoneOn(sheet: MapSheet): (at: LngLat) => Zone {
  const project = toPage(sheet), { width, height } = mapMm(sheet), band = (marginM(sheet) * 1000) / sheet.scale
  return (at) => {
    const [x, y] = project(at)
    // How deep inside the map the place is; negative outside of it.
    const depth = Math.min(x - BORDER_MM, BORDER_MM + width - x, y - BORDER_MM, BORDER_MM + height - y)
    return depth < 0 ? 'outside' : depth < band ? 'margin' : 'inside'
  }
}

/** A point of the course as the sheet needs it. */
export interface NamedPlace { id: string; name: string; at: LngLat }

/** What of a course does not lie well on the sheet. */
export interface SheetFindings {
  /** Points that would not be printed at all. */
  outside: NamedPlace[]
  /** Points in the band along the edge. */
  inMargin: NamedPlace[]
  /** Legs, by their number, that leave the map although both their ends are on it. */
  legsOutside: number[]
}

/**
 * Which points and legs of a course are off the sheet or too near its edge. A leg is named
 * only when its points are not: for a point off the sheet its legs are off as well, and
 * saying so three times would hide the one thing to repair.
 */
export function findingsOn(sheet: MapSheet, points: readonly NamedPlace[], legs: readonly (readonly LngLat[])[]): SheetFindings {
  const zone = zoneOn(sheet), zones = points.map(({ at }) => zone(at))
  return {
    outside: points.filter((_, i) => zones[i] === 'outside'),
    inMargin: points.filter((_, i) => zones[i] === 'margin'),
    legsOutside: legs.flatMap((line, i) => (zones[i] !== 'outside' && zones[i + 1] !== 'outside' && line.some((at) => zone(at) === 'outside') ? [i] : [])),
  }
}

/** Nothing of the course is off the sheet or in the band. */
export const isClear = ({ outside, inMargin, legsOutside }: SheetFindings): boolean => outside.length + inMargin.length + legsOutside.length === 0
