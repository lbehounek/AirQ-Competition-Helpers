// How a course says itself which line is which leg. The computation otherwise guesses it
// from the shape of the lines: a short leg would be a decoration, one of three vertices a
// gate, and two legs could hardly share a road.

import type { Feature, GeoJSON, GeoJsonProperties, Position } from 'geojson'
import type { LngLat } from '../network.ts'

/** Properties of the line of a leg. In a KML they are ExtendedData, where every value is text. */
export const LEG_PROPERTY = {
  /** The place of the leg in the order of flight, from 0. */
  order: 'airqLeg',
  /** true: the leg gets no corridor. */
  scenic: 'airqScenic',
  /** The credit to print, missing when the leg needs none. */
  source: 'airqSource',
} as const

/**
 * A line that says it is a leg. `order` is null when the property is there but is no such
 * number, or when the line is damaged: then it is no leg to fly, and only its credit counts.
 */
export interface DeclaredLeg {
  readonly order: number | null
  readonly scenic: boolean
  readonly source: string | null
  readonly line: readonly LngLat[]
}

/**
 * The features of any GeoJSON; a bare geometry has none. Neither has a damaged stored course,
 * whose map must open all the same.
 */
export const featuresOf = (geojson: GeoJSON): readonly Feature[] =>
  geojson.type === 'FeatureCollection' ? (Array.isArray(geojson.features) ? geojson.features : []) : geojson.type === 'Feature' ? [geojson] : []

/** Whether a feature says it is a leg, rightly or not. */
export const isDeclared = (properties: GeoJsonProperties): boolean => properties?.[LEG_PROPERTY.order] !== undefined

/** Whether a place of a line is one. In a damaged stored course or project file it can be anything. */
const isPlace = (place: unknown): place is Position => Array.isArray(place) && Number.isFinite(place[0]) && Number.isFinite(place[1])

/**
 * Every line of a course that says it is a leg, in the order of the file. Empty for a course
 * that declares nothing. Whether the declaration is right is another question: `declaredCourse`.
 */
export function declaredLegs(course: GeoJSON): DeclaredLeg[] {
  return featuresOf(course).flatMap(({ properties, geometry }) => {
    if (!isDeclared(properties) || geometry?.type !== 'LineString') return []
    const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value).trim() : '')
    const order = text(properties?.[LEG_PROPERTY.order])
    // The credits are read from here while the map is drawn, so a damaged place must not throw.
    const places: readonly unknown[] = Array.isArray(geometry.coordinates) ? geometry.coordinates : [null]
    const line = places.filter(isPlace).map(([lng, lat]): LngLat => [lng, lat]) // without the altitude a KML adds
    return [{
      order: /^\d{1,6}$/.test(order) && line.length === places.length ? Number(order) : null,
      scenic: text(properties?.[LEG_PROPERTY.scenic]).toLowerCase() === 'true',
      source: text(properties?.[LEG_PROPERTY.source]) || null,
      line,
    }]
  })
}

/**
 * The declared legs in the order of flight when each of the `count` legs is there exactly
 * once, else null. Where the lines begin and end is not checked: that needs the waypoints.
 */
export function declaredCourse(course: GeoJSON, count: number): DeclaredLeg[] | null {
  const declared = declaredLegs(course)
  const inOrder = Array.from({ length: count }, (_, i) => declared.find(({ order }) => order === i))
  const isWhole = (legs: (DeclaredLeg | undefined)[]): legs is DeclaredLeg[] => legs.every((leg) => leg !== undefined)
  return count > 0 && declared.length === count && isWhole(inOrder) ? inOrder : null
}
