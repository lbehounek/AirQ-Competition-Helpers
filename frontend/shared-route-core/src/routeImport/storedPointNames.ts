// A course file for ultralight flying can name its points by the words of the LAA rules:
// VBT, OB 1, KBT. The computation, photo names and other apps know SP, TP 1 and FP.

import type { Feature, GeoJSON } from 'geojson'
import { storedPointName } from '@airq/shared-discipline'

/** One feature with the stored name of its point; the same object when there is nothing to change. */
function named(feature: Feature): Feature {
  const name: unknown = feature.properties?.name
  if (feature.geometry?.type !== 'Point' || typeof name !== 'string') return feature
  const stored = storedPointName(name)
  return stored === name.trim() ? feature : { ...feature, properties: { ...feature.properties, name: stored } }
}

/**
 * `course` with the points of a UL file under the names everything else reads. Done whenever
 * the route of an ultralight competition is computed, so also for a file loaded before its
 * discipline was changed. Lines and other places stay as they are, and the text of the
 * original KML is never touched.
 */
export const withStoredPointNames = (course: GeoJSON): GeoJSON =>
  course.type === 'FeatureCollection' ? { ...course, features: course.features.map(named) }
    : course.type === 'Feature' ? named(course) : course
