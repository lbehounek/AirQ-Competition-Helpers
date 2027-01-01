import type { FeatureCollection, GeoJSON, Geometry, LineString, Point } from 'geojson'
import { distanceM, type Along, type CourseDrawing, type Line, type LngLat } from '@airq/shared-route-network'
import { LOOK } from './look'

/**
 * A photo that is already placed, shown while the course is changed. `isMeasured`: it belongs into
 * a corridor. Those of turning points need not, some show a wrong place on purpose.
 */
export interface PlacedPhoto { readonly id: string; readonly lng: number; readonly lat: number; readonly label?: string; readonly isMeasured?: boolean }

/** An open leg is drawn as a thin grey line: it only says between which points a way is missing. */
const OPEN_COLOR = '#616161'

const places = (line: readonly LngLat[]) => line.map(([lng, lat]) => [lng, lat])

/** Bare lines for the map. */
export const lineFeatures = (lines: readonly (readonly LngLat[])[]): FeatureCollection<LineString> => ({
  type: 'FeatureCollection',
  features: lines.map((line) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: places(line) } })),
})

/** The legs as lines for the map. `look` says which layer draws them, see CourseMap. */
export function legFeatures({ legs }: CourseDrawing, selected: number): FeatureCollection<LineString> {
  return {
    type: 'FeatureCollection',
    features: legs.map((leg, index) => ({
      type: 'Feature',
      properties: {
        index,
        selected: index === selected,
        color: leg.state === 'done' ? LOOK[leg.along].color : OPEN_COLOR,
        look: leg.state !== 'done' ? 'open' : leg.scenic ? 'scenic' : 'corridor',
      },
      geometry: { type: 'LineString', coordinates: places(leg.line) },
    })),
  }
}

/** A way a leg could go: what it goes along gives its colour. */
export interface OfferedLine { readonly along: Along; readonly points: readonly LngLat[] }

/** The ways offered for the selected leg. */
export const offerFeatures = (options: readonly OfferedLine[]): FeatureCollection<LineString> => ({
  type: 'FeatureCollection',
  features: options.map(({ along, points }) => ({
    type: 'Feature', properties: { color: LOOK[along].color }, geometry: { type: 'LineString', coordinates: places(points) },
  })),
})

export const photoFeatures = (photos: readonly PlacedPhoto[]): FeatureCollection<Point> => ({
  type: 'FeatureCollection',
  features: photos.map(({ lng, lat, label }) => ({
    type: 'Feature', properties: { label: label ?? '' }, geometry: { type: 'Point', coordinates: [lng, lat] },
  })),
})

/** The place halfway along a line, by its length. */
export function middleOf(line: Line): LngLat {
  let left = distanceM(line) / 2
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = [line[i - 1], line[i]], length = distanceM([a, b])
    if (length >= left && length > 0) return [a[0] + ((b[0] - a[0]) * left) / length, a[1] + ((b[1] - a[1]) * left) / length]
    left -= length
  }
  return line[0] // both ends in one place
}

/** West-south and east-north corner around places, null for none. */
export function boundsOf(all: readonly LngLat[]): [LngLat, LngLat] | null {
  if (!all.length) return null
  const lng = all.map((place) => place[0]), lat = all.map((place) => place[1])
  return [[Math.min(...lng), Math.min(...lat)], [Math.max(...lng), Math.max(...lat)]]
}

/** The lines of a stored course, whatever they are inside of; no altitudes, no properties. */
export function linesOf(course: GeoJSON | null | undefined): FeatureCollection<LineString> {
  const inside = (geometry: Geometry | null): LngLat[][] => {
    if (!geometry) return []
    if (geometry.type === 'GeometryCollection') return geometry.geometries.flatMap(inside)
    const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : []
    return lines.map((line) => line.map(([lng, lat]): LngLat => [lng, lat]))
  }
  const geometries = !course ? [] : course.type === 'FeatureCollection' ? course.features.map(({ geometry }) => geometry) : [course.type === 'Feature' ? course.geometry : course]
  return lineFeatures(geometries.flatMap(inside))
}
