// What the KML export adds to a route, and how to recognise it again. An exported
// file is a normal way to keep or pass on a course, so it comes back as a route.
// A photo called "TP1" was then read as a turning point: a false waypoint in the
// middle of the route, and one real corridor gone (LMC-04).

import type { Feature, FeatureCollection, GeoJSON } from 'geojson'

/** `role` values the export writes into ExtendedData. */
export const APP_ROLE = {
  photo: 'track_photos',
  groundMarker: 'ground_markers',
  corridor: 'corridor',
  gate: 'gate',
} as const

/** Folders the export creates; the photo one keeps the name older exports used. */
export const APP_FOLDER = { photos: 'track_photos', corridors: 'corridors' } as const

/**
 * The geometry each role was ever written with. Both have to match: a course
 * author may use a field called `role` as well, and a line of his must not
 * disappear because a photo has the same word.
 * `exact` is no longer written. Exports before 2.0.2 repeated every turning
 * point with it, next to the author's own one.
 */
const GEOMETRY_OF_ROLE = new Map<string, 'Point' | 'LineString'>([
  [APP_ROLE.photo, 'Point'],
  [APP_ROLE.groundMarker, 'Point'],
  ['exact', 'Point'],
  [APP_ROLE.corridor, 'LineString'],
  [APP_ROLE.gate, 'LineString'],
])

/** Was a placemark with this role and geometry written by our export? */
export const isAppWritten = (role: unknown, geometryType: string | undefined): boolean =>
  typeof role === 'string' && geometryType !== undefined && GEOMETRY_OF_ROLE.get(role.trim()) === geometryType

/** {@link isAppWritten} for a parsed feature. */
const isAppFeature = (f: Feature): boolean => isAppWritten(f.properties?.role, f.geometry?.type)

/**
 * The course without anything our export added, and how many photos and ground
 * markers that was (corridors are not counted: they are built again anyway).
 * Returns the very same object when there is nothing to remove, because the
 * recompute effect in App.tsx compares routes by identity.
 */
export function withoutAppFeatures(geojson: GeoJSON): { route: GeoJSON; pins: number } {
  if (geojson.type !== 'FeatureCollection') return { route: geojson, pins: 0 }
  const { features } = geojson as FeatureCollection
  const removed = features.filter(isAppFeature)
  if (removed.length === 0) return { route: geojson, pins: 0 }
  const pinRoles: unknown[] = [APP_ROLE.photo, APP_ROLE.groundMarker]
  return {
    route: { ...geojson, features: features.filter(f => !isAppFeature(f)) } as FeatureCollection,
    pins: removed.filter(f => pinRoles.includes(String(f.properties?.role).trim())).length,
  }
}
