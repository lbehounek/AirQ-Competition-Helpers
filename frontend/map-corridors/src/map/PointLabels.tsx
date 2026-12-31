import { memo } from 'react'
import type { GeoJSON } from 'geojson'
import { Marker } from '../mapEngine'
import { LABEL_MARKER_STYLE } from './photoLayers/photoMarkerStyle'

/** The same look as in the drawing (drawing/CourseMap.tsx), so that it is plainly the same course. */
const LABEL_STYLE = {
  background: '#fff', color: '#0d47a1', border: '3px solid #1565c0', borderRadius: 16, padding: '2px 8px',
  font: '700 13px Inter, Roboto, Arial, sans-serif', whiteSpace: 'nowrap', boxShadow: '0 1px 4px #0006', pointerEvents: 'none',
} as const

/**
 * The names of the points of the course on the screen. The print has names of its own, drawn by
 * its own map from the layer `exact-points` (utils/mapCapture.ts), and those stay as they are.
 */
export const PointLabels = memo(function PointLabels({ points }: { points: GeoJSON }) {
  if (points.type !== 'FeatureCollection') return null
  return points.features.map(({ geometry, properties }, i) => geometry?.type === 'Point' && properties?.name ? (
    <Marker key={`${i} ${properties.name}`} longitude={geometry.coordinates[0]} latitude={geometry.coordinates[1]} style={LABEL_MARKER_STYLE}>
      <div style={LABEL_STYLE} data-testid="point-label">{properties.name}</div>
    </Marker>
  ) : null)
})
