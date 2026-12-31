import type { GeoJSON, Geometry, Position } from 'geojson'

/** South-west and north-east corner, as the map libraries take them. */
export type Bounds = [[number, number], [number, number]]
export interface Place { lng: number; lat: number }

/** The smallest bounds with all the places; null without any. */
export function boundsOf(places: readonly (readonly [number, number])[]): Bounds | null {
  const known = places.filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat))
  if (known.length === 0) return null
  // Not Math.min(...array): a course can have more points than a call can have arguments.
  return known.reduce<Bounds>(
    ([[west, south], [east, north]], [lng, lat]) => [[Math.min(west, lng), Math.min(south, lat)], [Math.max(east, lng), Math.max(north, lat)]],
    [[Infinity, Infinity], [-Infinity, -Infinity]],
  )
}

/** Every position of a geometry, however deep its coordinates are nested. */
function positionsOf(geometry: Geometry | null | undefined): [number, number][] {
  if (!geometry) return []
  if (geometry.type === 'GeometryCollection') return geometry.geometries.flatMap(positionsOf)
  const flat = (level: unknown): [number, number][] => {
    if (!Array.isArray(level)) return []
    return typeof level[0] === 'number' ? [[level[0], (level as Position)[1]]] : level.flatMap(flat)
  }
  return flat(geometry.coordinates)
}

/** The bounds of everything in a GeoJSON; null when it has no place at all. */
export function boundsOfGeoJson(data: GeoJSON | null | undefined): Bounds | null {
  if (!data) return null
  if (data.type === 'FeatureCollection') return boundsOf(data.features.flatMap(({ geometry }) => positionsOf(geometry)))
  return boundsOf(positionsOf(data.type === 'Feature' ? data.geometry : data))
}

/** The bounds of places on the map; null without any. */
export const boundsOfPlaces = (places: readonly Place[]): Bounds | null => boundsOf(places.map(({ lng, lat }) => [lng, lat] as const))

/** The part of a degree by which photos may lie outside a tiny course, about 10 km. */
const SMALLEST_REACH = 0.1

/**
 * What "the whole course" shows: the course with the photos around it. A photo farther away
 * than the course is long (taken at home, or with a wrong GPS) is left out, because with it
 * the course would shrink to a dot. Without a course all the photos count.
 */
export function boundsOfEverything(course: Bounds | null, photos: readonly Place[]): Bounds | null {
  const places = photos.map(({ lng, lat }) => [lng, lat] as const)
  if (!course) return boundsOf(places)
  const [[west, south], [east, north]] = course
  const reach = Math.max(east - west, north - south, SMALLEST_REACH)
  const near = places.filter(([lng, lat]) => lng >= west - reach && lng <= east + reach && lat >= south - reach && lat <= north + reach)
  return boundsOf([...course, ...near])
}
