import { creditsOf, type ComputedRoute } from '@airq/shared-route-core'
import { LEG_PROPERTY } from '@airq/shared-route-network'
import { traitsOf, type Discipline } from '@airq/shared-discipline'
import type { Overlay } from './MapProviderView'

/** Legs that say they have no corridor. The value is a text when the course came from a KML. */
const IS_SCENIC = ['==', ['downcase', ['to-string', ['get', LEG_PROPERTY.scenic]]], 'true']

/** The layers of a course in the order they are drawn: track, corridors, gates, waypoints. */
export function courseOverlays(route: Partial<ComputedRoute>, discipline: Discipline): Overlay[] {
  // Annotated so the nulls widen to `Overlay | null` rather than to a union of
  // six literal shapes, which the type guard below could not narrow.
  const all: (Overlay | null)[] = [
    route.geojson ? { id: 'uploaded-geojson', data: route.geojson, type: 'line' as const, paint: { 'line-color': '#d32f2f', 'line-width': 3 }, dashedWhen: IS_SCENIC, credit: creditsOf(route.geojson).join(', ') || undefined } : null,
    // Segmented corridor borders in green
    route.leftSegments ? { id: 'left-segments', data: route.leftSegments, type: 'line' as const, paint: { 'line-color': '#00ff00', 'line-width': 2 } } : null,
    route.rightSegments && traitsOf(discipline).bothSides ? { id: 'right-segments', data: route.rightSegments, type: 'line' as const, paint: { 'line-color': '#00ff00', 'line-width': 2 } } : null,
    // Gates as red perpendicular lines marking corridor start points
    route.gates ? { id: 'gates', data: route.gates, type: 'line' as const, paint: { 'line-color': '#00ff00', 'line-width': 2 } } : null,
    // Hide original KML waypoint labels to avoid duplicates; keep exactPoints labels
    route.points ? { id: 'waypoints', data: route.points, type: 'circle' as const, paint: { 'circle-opacity': 0 }, layout: { 'text-field': '' } } : null,
    // Exact waypoints: hide dot markers (keep labels via symbol layout below)
    route.exactPoints ? { id: 'exact-points', data: route.exactPoints, type: 'circle' as const, paint: { 'circle-radius': 0, 'circle-color': '#111111' }, layout: { 'text-field': ['get', 'name'], 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-allow-overlap': true, 'text-ignore-placement': true } } : null,
  ]
  // Type guard rather than a cast: it both drops the nulls and proves the
  // result is Overlay[] (this used to be an `as any`).
  return all.filter((o): o is Overlay => o !== null)
}
