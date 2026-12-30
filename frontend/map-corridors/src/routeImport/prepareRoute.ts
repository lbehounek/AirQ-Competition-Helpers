// Turns a dropped KML/GPX file into a route that is ready to be stored, or into
// the reason why it cannot be used. It changes nothing by itself: the caller
// replaces the current route only with an `ok` result. Reading, parsing and
// building used to happen after the stored original had already been overwritten
// (LMC-08, PAR-MC-N02, UX-08, SEC-N04).

import type { Feature, GeoJSON } from 'geojson'
import { buildPreciseCorridorsAndGates, type DisciplineConfig } from '../corridors/preciseCorridor'
import { tooManyLinesIn } from '../corridors/buildRouteWaypoints'
import type { CourseWarning } from '../corridors/courseWarnings'
import { buildContinuousTrack } from '../corridors/segments'
import type { ComputedRoute } from '../hooks/useCorridorSessionOPFS'
import { withoutAppFeatures } from '../kmlExport/appFeatures'
import { parseKml } from '../kmlExport/kmlDom'
import { readXmlText } from '../parsers/readXmlText'

/**
 * Why a file cannot be used as the route. Each value has a text under
 * `route.failed` in the locales.
 * - `read`    the file could not be read (moved, card pulled out)
 * - `app`     a part of the application did not load; the file may be fine
 * - `damaged` not valid XML, or its track has unusable coordinates
 * - `noTrack` readable, but there is no line to build a route from
 * - `build`   the track is there, but corridors cannot be built from it
 */
export type RouteFailureReason = 'read' | 'app' | 'damaged' | 'noTrack' | 'build'

export type PreparedRoute =
  | { ok: true; route: ComputedRoute; warnings: CourseWarning[]; originalKml: string | null; ignoredPins: number }
  | { ok: false; reason: RouteFailureReason; error: unknown }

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

/**
 * Read, parse, check and build a route file. Never rejects: every failure is a
 * result, so the caller cannot forget to report one.
 */
export async function prepareRoute(file: File, config: DisciplineConfig): Promise<PreparedRoute> {
  const failed = (reason: RouteFailureReason, error: unknown): PreparedRoute => ({ ok: false, reason, error })

  let text: string
  try {
    text = await readXmlText(file)
  } catch (e) {
    return failed('read', e)
  }

  // Loaded on demand, so this can fail on its own (an old tab after a deploy).
  let parse: typeof import('../parsers/detect').parseTextToGeoJSON
  try {
    ({ parseTextToGeoJSON: parse } = await import('../parsers/detect'))
  } catch (e) {
    return failed('app', e)
  }

  let geojson: GeoJSON
  // Photos and ground markers of an earlier export, for the notice in App.tsx.
  let ignoredPins: number
  try {
    ({ route: geojson, pins: ignoredPins } = withoutAppFeatures(parse(text, file.name)))
  } catch (e) {
    return failed('damaged', e)
  }

  // Checked here because the builder reports both cases only as an English
  // library error.
  const track = buildContinuousTrack(geojson)
  if (track.length < 2) return failed('noTrack', new Error('No track in the file'))
  if (!track.every(([lng, lat]) => Math.abs(lng) <= 180 && Math.abs(lat) <= 90)) {
    return failed('damaged', new Error('The track has invalid coordinates'))
  }

  try {
    return {
      ok: true,
      ...computeRoute(geojson, config),
      // Only a KML can serve as the base of the KML export. The content decides,
      // like in the parser: a GPX saved as .kml would make a broken export.
      originalKml: parseKml(text) ? text : null,
      ignoredPins,
    }
  } catch (e) {
    return failed('build', e)
  }
}
