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
 * No longer written. Exports before 2.1.0 repeated the start, every turning point
 * and the finish with it, next to the author's own ones; see {@link findAppWritten}.
 */
const OLD_EXACT_ROLE = 'exact'

/**
 * The geometry each role was ever written with. Both have to match: a course
 * author may use a field called `role` as well, and a line of his must not
 * disappear because a photo has the same word.
 */
const GEOMETRY_OF_ROLE = new Map<string, 'Point' | 'LineString'>([
  [APP_ROLE.photo, 'Point'],
  [APP_ROLE.groundMarker, 'Point'],
  [OLD_EXACT_ROLE, 'Point'],
  [APP_ROLE.corridor, 'LineString'],
  [APP_ROLE.gate, 'LineString'],
])

/** What decides about one placemark, the same for a KML element and a parsed feature. */
export type PlacemarkFacts = { name: unknown; role: unknown; geometryType: string | undefined }

/** A name as the course builder compares it, '' for a missing one. */
const trimmed = (name: unknown): string => (typeof name === 'string' ? name.trim() : '')

/**
 * Which placemarks of a file our export added on top of the course, in the order
 * of the file. All of them have to be passed at once, because of the `exact`
 * points: those exports also wrote the name of the document over the first name
 * in the file, which is the start point in every course we have (LMC-03). The
 * `exact` point is then the only SP left, and without it the course loses its
 * start and every corridor. So it counts as an addition only when the course has
 * a point of that name; otherwise it stands in for the author's one.
 * A photo or another `exact` point of that name BEFORE it makes it an addition
 * too: when an export was loaded and exported once more, the old version repeated
 * the photos called "TP 7" as turning points, and the start a second time.
 */
export function findAppWritten(placemarks: readonly PlacemarkFacts[]): boolean[] {
  const ours = placemarks.map(({ role, geometryType }) =>
    typeof role === 'string' && geometryType !== undefined && GEOMETRY_OF_ROLE.get(role.trim()) === geometryType)
  const isPoint = (p: PlacemarkFacts) => p.geometryType === 'Point'
  const taken = new Set(placemarks.filter((p, i) => !ours[i] && isPoint(p)).map(p => trimmed(p.name)))
  return placemarks.map((p, i) => {
    if (!ours[i] || !isPoint(p)) return ours[i]
    const name = trimmed(p.name)
    const standsIn = String(p.role).trim() === OLD_EXACT_ROLE && name !== '' && !taken.has(name)
    taken.add(name)
    return !standsIn
  })
}

/** {@link findAppWritten} for parsed features; the name is read like in findNamedPoints. */
const appWrittenFeatures = (features: readonly Feature[]): boolean[] =>
  findAppWritten(features.map(({ properties: p, geometry }) =>
    ({ name: p?.name || p?.Name || p?.title, role: p?.role, geometryType: geometry?.type })))

/**
 * The course without anything our export added, and how many photos and ground
 * markers that was (corridors are not counted: they are built again anyway).
 * Returns the very same object when there is nothing to remove, because the
 * recompute effect of the map (useRouteImport.ts) compares routes by identity.
 */
export function withoutAppFeatures(geojson: GeoJSON): { route: GeoJSON; pins: number } {
  if (geojson.type !== 'FeatureCollection') return { route: geojson, pins: 0 }
  const { features } = geojson as FeatureCollection
  const ours = appWrittenFeatures(features)
  const removed = features.filter((_f, i) => ours[i])
  if (removed.length === 0) return { route: geojson, pins: 0 }
  const pinRoles: unknown[] = [APP_ROLE.photo, APP_ROLE.groundMarker]
  return {
    route: { ...geojson, features: features.filter((_f, i) => !ours[i]) } as FeatureCollection,
    pins: removed.filter(f => pinRoles.includes(String(f.properties?.role).trim())).length,
  }
}
