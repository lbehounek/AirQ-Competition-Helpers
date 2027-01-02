import type { Feature, FeatureCollection } from 'geojson'
import type { DisciplineConfig } from '@airq/shared-route-core'
import { OSM_CREDIT, pointNames, type CourseDrawing, type LngLat } from '@airq/shared-route-network'
import { corridorPreview } from '../../drawing/corridors/corridorPreview'
import { legFeatures } from '../../drawing/courseFeatures'

const collection = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })

/**
 * A drawing as the print of a map wants it (utils/mapCapture.ts): its legs in their colours,
 * those without a corridor dashed as on screen, its points, and with `corridors` the
 * corridors it will have, thin and green under the course. `points` are the points with
 * their names and with where their legs leave them, for the names on the page; `nameOf`
 * gives them the names of the discipline.
 */
export function drawingOverlays(drawing: CourseDrawing, corridors: DisciplineConfig | null, nameOf: (stored: string) => string = (stored) => stored) {
  const names = pointNames(drawing).map(nameOf), made = corridors && drawing.points.length > 1 ? corridorPreview(drawing, corridors) : null
  /** The first place of a leg that is not the point itself: where the course leaves the point. */
  const leaves = (line: readonly LngLat[] | undefined, fromEnd: boolean): LngLat[] => {
    const next = line && (fromEnd ? line[line.length - 2] : line[1])
    return next ? [next] : []
  }
  return {
    points: drawing.points.map(({ at }, i) => ({ name: names[i], at, towards: [...leaves(drawing.legs[i - 1]?.line, true), ...leaves(drawing.legs[i]?.line, false)] })),
    // A way along a road or a river is drawn from OpenStreetMap, whatever the base map is.
    courseCredit: drawing.legs.some(({ along }) => along !== 'straight' && along !== 'own') ? OSM_CREDIT : undefined,
    overlays: [
      ...(made ? [{ id: 'sheet-corridors', type: 'line' as const, data: collection([...made.left, ...made.right, ...made.gates]), paint: { 'line-color': '#00a040', 'line-width': 1 } }] : []),
      // Under this name the print knows the course and draws it as wide as a course is.
      { id: 'uploaded-geojson', type: 'line' as const, data: legFeatures(drawing, -1), paint: { 'line-color': ['get', 'color'] }, dashedWhen: ['==', ['get', 'look'], 'scenic'] },
      {
        id: 'exact-points', type: 'circle' as const,
        data: collection(drawing.points.map(({ at }, i) => ({ type: 'Feature', properties: { name: names[i] }, geometry: { type: 'Point', coordinates: [at[0], at[1]] } }))),
        paint: { 'circle-radius': 11, 'circle-color': '#fff', 'circle-stroke-color': '#1a237e', 'circle-stroke-width': 5 },
        // Their names are written on the page afterwards, beside the points (drawPage.ts).
        layout: { 'text-field': '' },
      },
    ],
  }
}
