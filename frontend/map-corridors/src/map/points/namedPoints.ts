import type { GeoJSON } from 'geojson'
import type { NamedPoint } from './PointMarkers'

/** The points of the course in their order, from the layer that the print has too. */
export function namedPointsOf(data: GeoJSON): NamedPoint[] {
  if (data.type !== 'FeatureCollection') return []
  return data.features.flatMap(({ geometry, properties }, i) => geometry?.type === 'Point' && properties?.name
    ? [{ id: `${i} ${properties.name}`, name: String(properties.name), at: [geometry.coordinates[0], geometry.coordinates[1]] as const }] : [])
}
