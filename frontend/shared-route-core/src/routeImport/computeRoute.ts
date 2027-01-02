// Everything the application stores and draws for one route, computed from its file.

import type { Feature, GeoJSON } from 'geojson'
import { buildPreciseCorridorsAndGates, type DisciplineConfig } from '../corridors/preciseCorridor'
import { tooManyLinesIn } from '../corridors/buildRouteWaypoints'
import type { CourseWarning } from '../corridors/courseWarnings'
import { buildDeclaredCorridors, readDeclaration, type Declaration } from '../corridors/declaredCourse'
import { withoutAppFeatures } from '../kmlExport/appFeatures'
import { withStoredPointNames } from './storedPointNames'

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
 *
 * `declaration` says whether the legs are those the course declares. A drawing must be
 * refused unless it is `used`: with guessed legs the user would get another course than
 * the one drawn. A file with a wrong one is still usable, with a warning.
 */
export function computeRoute(
  source: GeoJSON,
  config: DisciplineConfig,
): { route: ComputedRoute; warnings: CourseWarning[]; declaration: Declaration } {
  const { route } = withoutAppFeatures(source)
  const geojson = config.laaWords ? withStoredPointNames(route) : route
  const read = readDeclaration(geojson)
  const built = read.state === 'used'
    ? buildDeclaredCorridors(read.declared, geojson, config)
    : buildPreciseCorridorsAndGates(geojson, config)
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
    warnings: [
      // First, because they concern every leg.
      ...(read.state === 'wrong' ? [{ key: 'wrongLegs' } as const] : []),
      ...(tooManyLines === null ? [] : [{ key: 'tooManyLines', count: tooManyLines } as const]),
      ...built.warnings,
    ],
    declaration: read.state,
  }
}
