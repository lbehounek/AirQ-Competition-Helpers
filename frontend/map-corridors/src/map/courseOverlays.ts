import { creditsOf, type ComputedRoute } from '@airq/shared-route-core'
import { LEG_PROPERTY } from '@airq/shared-route-network'
import { traitsOf, type Discipline } from '@airq/shared-discipline'
import type { Overlay } from './MapProviderView'

/** Legs that say they have no corridor. The value is a text when the course came from a KML. */
const IS_SCENIC = ['==', ['downcase', ['to-string', ['get', LEG_PROPERTY.scenic]]], 'true']

type Points = NonNullable<ComputedRoute['exactPoints']>

/**
 * The points with the names this competition reads (VBT, OB 1, KBT for ultralights in Czech).
 * A copy for the screen and the print of the map; the stored points keep their stored names,
 * which photos, sheets and the course change are matched by. The same object when no name
 * changes, so that the layer is not built again.
 */
function withShownNames(points: Points, pointName: (stored: string) => string): Points {
  const collection = points as unknown as { features?: { properties?: { name?: unknown } | null }[] }
  const isRenamed = (collection.features ?? []).some(({ properties }) => typeof properties?.name === 'string' && pointName(properties.name) !== properties.name)
  if (!isRenamed) return points
  return { ...collection, features: collection.features!.map((feature) => (
    typeof feature.properties?.name === 'string' ? { ...feature, properties: { ...feature.properties, name: pointName(feature.properties.name) } } : feature
  )) } as unknown as Points
}

/** The layers of a course in the order they are drawn: track, corridors, gates, waypoints. */
export function courseOverlays(route: Partial<ComputedRoute>, discipline: Discipline, pointName: (stored: string) => string = (stored) => stored): Overlay[] {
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
    route.exactPoints ? { id: 'exact-points', data: withShownNames(route.exactPoints, pointName), type: 'circle' as const, paint: { 'circle-radius': 0, 'circle-color': '#111111' }, layout: { 'text-field': ['get', 'name'], 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-allow-overlap': true, 'text-ignore-placement': true } } : null,
  ]
  // Type guard rather than a cast: it both drops the nulls and proves the
  // result is Overlay[] (this used to be an `as any`).
  return all.filter((o): o is Overlay => o !== null)
}
