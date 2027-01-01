// A course from a file, opened for drawing and applied again, as the application does it.

import type { GeoJSON } from 'geojson'
import {
  drawingFromCourse, drawingToGeojson, settled, type CourseDrawing, type LngLat, type SettledDrawing,
} from '@airq/shared-route-network'
import { computeRoute, corridorConfig, type DisciplineConfig } from '../../src'
import { buildCourseMatcher, type CourseMatcher } from '../../src/corridors/courseMatcher'

export type Applied = ReturnType<typeof computeRoute> & { matcher: CourseMatcher; drawing: CourseDrawing }

export const RALLY = corridorConfig('rally', false)

/** A course from its file, with the drawing the application makes of it. */
export function opened(file: GeoJSON, rules: DisciplineConfig = RALLY): Applied {
  const computed = computeRoute(file, rules)
  const matcher = buildCourseMatcher(computed.route, rules)
  const drawing = drawingFromCourse({ geojson: computed.route.geojson!, waypoints: matcher.waypoints, warnings: computed.warnings })
  if (!drawing) throw new Error('cannot be drawn')
  return { ...computed, matcher, drawing }
}

/** The course after `drawing` replaced it. */
export function applied(drawing: CourseDrawing, replaced: Applied | null, rules: DisciplineConfig = RALLY): Applied {
  const { geojson } = drawingToGeojson(ready(drawing), replaced && { geojson: replaced.route.geojson!, drawing: replaced.drawing })
  const computed = computeRoute(geojson, rules)
  return { ...computed, matcher: buildCourseMatcher(computed.route, rules), drawing }
}

function ready(drawing: CourseDrawing): SettledDrawing {
  const done = settled(drawing)
  if (!done) throw new Error('a leg has no way')
  return done
}

/** The place `metres` along a line; its end when it is shorter. */
export function alongLine(line: readonly LngLat[], metres: number, distance: (a: LngLat, b: LngLat) => number): LngLat {
  let left = metres
  for (let i = 1; i < line.length; i++) {
    const length = distance(line[i - 1], line[i])
    if (left <= length) {
      const t = left / length
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]
    }
    left -= length
  }
  return line[line.length - 1]
}
