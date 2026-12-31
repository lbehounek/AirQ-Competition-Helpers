import type { DisciplineConfig } from '@airq/shared-route-core'
import { drawingToGeojson, type ReplacedCourse, type SettledDrawing } from '@airq/shared-route-network'
import { prepareCourse, type PreparedCourse } from './prepareRoute'

/**
 * The course a drawing becomes, with its corridors and gates, or why it cannot. The one way
 * from a drawing to a course: "Použít trať" stores what this gives, and the corridors shown
 * while drawing come from here as well, so the two cannot differ.
 */
export function courseOfDrawing(drawing: SettledDrawing, replaced: ReplacedCourse | null, config: DisciplineConfig): { prepared: PreparedCourse; leftOutLines: number } {
  const { geojson, leftOutLines } = drawingToGeojson(drawing, replaced)
  return { prepared: prepareCourse(geojson, config, { isDrawn: true }), leftOutLines }
}
