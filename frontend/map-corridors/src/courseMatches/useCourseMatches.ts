import { useMemo } from 'react'
import {
  besideAxisM, buildCourseMatcher, distancesIn, fromPointNames, matchPointsIncremental, measurableMarkers,
  type DisciplineConfig, type GroundMarker, type PhotoMarker,
} from '@airq/shared-route-core'
import type { CorridorsSession } from '../hooks/useCorridorSessionOPFS'

/** Shared, so that a competition that measures nothing gives the same object every time. */
const NOTHING: Readonly<Record<string, number | null>> = {}

/**
 * The course as the photo matcher sees it, and which leg each photo and sign lies on,
 * with the numbers of the answer sheet. Every result keeps its identity until something
 * it depends on changes; the memoized map and photo panel rely on that.
 */
export function useCourseMatches({ session, markers, groundMarkers, config }: {
  session: CorridorsSession | null
  markers: readonly PhotoMarker[]
  groundMarkers: readonly GroundMarker[]
  config: DisciplineConfig
}) {
  // The course as the photo matcher sees it: the ordered waypoints with the drawn
  // track of each leg, the corridors, and which legs have one. Built in
  // `corridors/courseMatcher.ts` of shared-route-core, which the save on leaving uses
  // as well.
  const course = useMemo(
    () => buildCourseMatcher({
      geojson: session?.geojson,
      exactPoints: session?.exactPoints,
      leftSegments: session?.leftSegments,
      rightSegments: session?.rightSegments,
    }, config),
    [session?.geojson, session?.exactPoints, session?.leftSegments, session?.rightSegments, config],
  )
  // Stable as long as the course is, so the matches below can be cached by it.
  const matchPointsToCorridors = course.match

  // Incremental: only markers whose position changed since the last pass with
  // the same matcher hit turf, so a flag toggle / label / rename costs nothing
  // and a drag-end re-matches exactly one marker. Identical output to calling
  // the matcher directly — it is per-point. See corridors/markerMatchCache.ts.
  // The site key keeps this pass's cache separate from the ground-marker pass
  // below, which shares the very same `matchPointsToCorridors`.
  // Turning-point photographs are a correct/incorrect task, never measured —
  // see corridors/measurableMarkers.ts for the rule and why a printed distance
  // would leak the answer.
  const markersToMeasure = useMemo(() => measurableMarkers(markers), [markers])
  const markerMatchById = useMemo(
    () => matchPointsIncremental(matchPointsToCorridors, markersToMeasure, 'photo-markers'),
    [markersToMeasure, matchPointsToCorridors],
  )
  // Ground markers (FAI signs) use the same corridor-matching as photo
  // markers so the answer sheet can list them with distance + from-TP
  // (feedback 2026-04-23: user saw only photo letters, no signs).
  const groundMarkerMatchById = useMemo(
    () => matchPointsIncremental(matchPointsToCorridors, groundMarkers, 'ground-markers'),
    [groundMarkers, matchPointsToCorridors],
  )

  const markerDistanceById = useMemo(
    () => distancesIn(markersToMeasure, markerMatchById, config.unit),
    [markersToMeasure, markerMatchById, config.unit],
  )
  const groundMarkerDistanceById = useMemo(
    () => distancesIn(groundMarkers, groundMarkerMatchById, config.unit),
    [groundMarkers, groundMarkerMatchById, config.unit],
  )

  // Same exclusion as the distances above — a TP photo has no "from TP".
  const markerFromTpById = useMemo(
    () => fromPointNames(markersToMeasure, markerMatchById),
    [markersToMeasure, markerMatchById],
  )
  const groundMarkerFromTpById = useMemo(
    () => fromPointNames(groundMarkers, groundMarkerMatchById),
    [groundMarkers, groundMarkerMatchById],
  )

  // How far from the axis, which only the rules of the ultralights limit and their windows show.
  const measuresAxis = config.laaWords === true
  const besideById = useMemo(
    () => (measuresAxis ? { ...besideAxisM(markersToMeasure, markerMatchById, course.waypoints), ...besideAxisM(groundMarkers, groundMarkerMatchById, course.waypoints) } : NOTHING),
    [measuresAxis, markersToMeasure, markerMatchById, groundMarkers, groundMarkerMatchById, course.waypoints],
  )

  return {
    course,
    besideById,
    markerMatchById,
    markerDistanceById,
    markerFromTpById,
    groundMarkerDistanceById,
    groundMarkerFromTpById,
  }
}
