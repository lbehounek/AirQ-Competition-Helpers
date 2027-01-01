import { memo, useEffect, useMemo, useState } from 'react'
import type { GeoJSON } from 'geojson'
import type { MapRef } from 'react-map-gl/mapbox'
import type { Place } from './bounds'
import { watchCovers } from './mapRoom'
import { PointMarkers, type NamedPoint } from './points/PointMarkers'

/** The points of the course in their order, from the layer that the print has too. */
export function namedPointsOf(data: GeoJSON): NamedPoint[] {
  if (data.type !== 'FeatureCollection') return []
  return data.features.flatMap(({ geometry, properties }, i) => geometry?.type === 'Point' && properties?.name
    ? [{ id: `${i} ${properties.name}`, name: String(properties.name), at: [geometry.coordinates[0], geometry.coordinates[1]] as const }] : [])
}

/**
 * The points of the course on the screen, drawn the same way as while drawing it: a dot at the
 * place and the name beside it. The name used to lie over the place, which is what a photo is
 * compared with (2026-12-31). `pins` are the photos and the signs; the names leave them free when they can.
 * The print has names of its own, drawn by its own map from the same layer
 * (utils/mapCapture.ts), and those stay as they are.
 */
export const PointLabels = memo(function PointLabels({ map, points, pins }: { map: ReturnType<MapRef['getMap']>; points: GeoJSON; pins: readonly Place[] }) {
  const named = useMemo(() => namedPointsOf(points), [points])
  const places = useMemo(() => pins.map(({ lng, lat }) => [lng, lat] as const), [pins])
  const [changes, setChanges] = useState(0)
  useEffect(() => watchCovers(map.getContainer(), () => setChanges((n) => n + 1)), [map])
  return <PointMarkers map={map} points={named} avoidIfPossible={places} overMapKey={String(changes)} />
})
