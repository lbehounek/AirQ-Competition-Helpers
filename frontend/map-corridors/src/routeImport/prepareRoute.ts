// Turns a dropped KML/GPX file, or a drawn course, into a route that is ready to be stored,
// or into the reason why it cannot be used. It changes nothing by itself: the caller
// replaces the current route only with an `ok` result. Reading, parsing and
// building used to happen after the stored original had already been overwritten
// (LMC-08, PAR-MC-N02, UX-08, SEC-N04).

import type { GeoJSON } from 'geojson'
import {
  buildContinuousTrack, computeRoute, type ComputedRoute, type CourseWarning, type DisciplineConfig, withoutAppFeatures,
} from '@airq/shared-route-core'
import { parseKml } from '../kmlExport/kmlDom'
import { readXmlText } from '../parsers/readXmlText'

/**
 * Why a file cannot be used as the route. Each value has a text under
 * `route.failed` in the locales.
 * - `read`    the file could not be read (moved, card pulled out)
 * - `app`     a part of the application did not load; the file may be fine
 * - `damaged` not valid XML, or its track has unusable coordinates
 * - `noTrack` readable, but there is no line to build a route from
 * - `build`   the track is there, but corridors cannot be built from it, or a drawing would
 *             become another course than the one drawn
 */
export type RouteFailureReason = 'read' | 'app' | 'damaged' | 'noTrack' | 'build'

interface Refused { ok: false; reason: RouteFailureReason; error: unknown }
/** A course that can be stored. */
export interface UsableCourse { ok: true; route: ComputedRoute; warnings: CourseWarning[] }
export type PreparedCourse = UsableCourse | Refused
export type PreparedRoute = (UsableCourse & { originalKml: string | null; ignoredPins: number }) | Refused

const refused = (reason: RouteFailureReason, error: unknown): Refused => ({ ok: false, reason, error })

/**
 * Check and compute a course, whether it came from a file or was drawn. Never throws.
 *
 * `isDrawn` refuses a course whose legs would be guessed from its lines: the user would get
 * another course than the one on his screen. In a file that is only a warning.
 */
export function prepareCourse(geojson: GeoJSON, config: DisciplineConfig, { isDrawn = false } = {}): PreparedCourse {
  // Checked here because the builder reports both cases only as an English
  // library error.
  const track = buildContinuousTrack(geojson)
  if (track.length < 2) return refused('noTrack', new Error('No track in the file'))
  if (!track.every(([lng, lat]) => Math.abs(lng) <= 180 && Math.abs(lat) <= 90)) {
    return refused('damaged', new Error('The track has invalid coordinates'))
  }
  try {
    const { declaration, ...computed } = computeRoute(geojson, config)
    if (isDrawn && declaration !== 'used') return refused('build', new Error(`The drawn legs were not accepted: ${declaration}`))
    return { ok: true, ...computed }
  } catch (e) {
    return refused('build', e)
  }
}

/**
 * Read, parse, check and build a route file. Never rejects: every failure is a
 * result, so the caller cannot forget to report one.
 */
export async function prepareRoute(file: File, config: DisciplineConfig): Promise<PreparedRoute> {
  let text: string
  try {
    text = await readXmlText(file)
  } catch (e) {
    return refused('read', e)
  }

  // Loaded on demand, so this can fail on its own (an old tab after a deploy).
  let parse: typeof import('../parsers/detect').parseTextToGeoJSON
  try {
    ({ parseTextToGeoJSON: parse } = await import('../parsers/detect'))
  } catch (e) {
    return refused('app', e)
  }

  let geojson: GeoJSON
  // Photos and ground markers of an earlier export, for the notice in useRouteImport.ts.
  let ignoredPins: number
  try {
    ({ route: geojson, pins: ignoredPins } = withoutAppFeatures(parse(text, file.name)))
  } catch (e) {
    return refused('damaged', e)
  }

  const course = prepareCourse(geojson, config)
  return course.ok ? {
    ...course,
    // Only a KML can serve as the base of the KML export. The content decides,
    // like in the parser: a GPX saved as .kml would make a broken export.
    originalKml: parseKml(text) ? text : null,
    ignoredPins,
  } : course
}
