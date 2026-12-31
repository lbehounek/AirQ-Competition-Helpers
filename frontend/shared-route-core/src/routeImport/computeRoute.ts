// Everything the application stores and draws for one route, computed from its file.

import type { Feature, GeoJSON } from 'geojson'
import { buildPreciseCorridorsAndGates, type DisciplineConfig } from '../corridors/preciseCorridor'
import { tooManyLinesIn } from '../corridors/buildRouteWaypoints'
import type { CourseWarning } from '../corridors/courseWarnings'
import { withoutAppFeatures } from '../kmlExport/appFeatures'

/** Everything derived from one route file; always replaced as a whole. */
export type ComputedRoute = {
  geojson: GeoJSON | null
  leftSegments: GeoJSON | null
  rightSegments: GeoJSON | null
  gates: GeoJSON | null
  points: GeoJSON | null
  exactPoints: GeoJSON | null
}

/** Wrap features for the session, `null` when there are none. */
const collectionOrNull = (features: Feature[]): GeoJSON | null =>
  features.length > 0 ? { type: 'FeatureCollection', features } : null

/**
 * Compute everything the session stores for a route. Throws when the geometry
 * cannot be processed. Shared by the import and by the recompute after a change
 * of discipline or of the 1 NM option.
 * What our own export added is left out of the stored route as well, not only of
 * the building: the map would draw the exported corridors as a second track. A
 * session stored before 2026-12-29 is cleaned by its next recompute.
 */
export function computeRoute(
  source: GeoJSON,
  config: DisciplineConfig,
): { route: ComputedRoute; warnings: CourseWarning[] } {
  const { route: geojson } = withoutAppFeatures(source)
  const built = buildPreciseCorridorsAndGates(geojson, config)
  const exactPoints = collectionOrNull(built.exactPoints)
  const tooManyLines = tooManyLinesIn(exactPoints, geojson)
  return {
    route: {
      geojson,
      gates: collectionOrNull(built.gates),
      points: collectionOrNull(built.points),
      exactPoints,
      leftSegments: collectionOrNull(built.leftSegments),
      rightSegments: collectionOrNull(built.rightSegments),
    },
    // First, because it concerns every leg.
    warnings: tooManyLines === null
      ? built.warnings
      : [{ key: 'tooManyLines', count: tooManyLines }, ...built.warnings],
  }
}
