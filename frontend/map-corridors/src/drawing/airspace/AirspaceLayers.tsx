import { useEffect, useMemo } from 'react'
import type { Airspace } from '@airq/shared-route-network'
import { Layer, Source } from '../../mapEngine'
import { GROUPS, groupOf, limitsOf } from './groups'
import { offerPatterns, patternOf } from './patterns'

/**
 * The areas on a map: a light pattern, an outline, and the name with the limits from a
 * closer view. Goes inside a `<MapGL>`; `map` is the map itself once it has loaded.
 *
 * The areas often arrive later than what must not be covered by them, so give the lowest
 * layer of that as `beforeId`, and put this component after it, or the layer is not there yet.
 */
export function AirspaceLayers({ areas, map, beforeId }: { areas: readonly Airspace[]; map: Parameters<typeof offerPatterns>[0]; beforeId?: string }) {
  useEffect(() => offerPatterns(map), [map])
  const data = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: areas.map((area) => {
      const group = groupOf(area)
      return {
        type: 'Feature' as const,
        properties: { color: GROUPS[group].color, pattern: patternOf(group), label: `${area.name}\n${limitsOf(area)}` },
        geometry: { type: 'Polygon' as const, coordinates: [area.ring.map((place) => [...place])] },
      }
    }),
  }), [areas])
  return (
    <Source id="airspace" type="geojson" data={data} attribution='<a href="https://www.openaip.net" target="_blank" rel="noopener noreferrer">© openAIP</a> (CC BY-NC 4.0)'>
      <Layer id="airspace-fill" type="fill" beforeId={beforeId} paint={{ 'fill-pattern': ['get', 'pattern'], 'fill-opacity': 0.4 }} />
      {/* Light around the outline, or its dark colours would be lost on a satellite map. */}
      <Layer id="airspace-casing" type="line" beforeId={beforeId} paint={{ 'line-color': '#fff', 'line-width': 4, 'line-opacity': 0.5 }} />
      <Layer id="airspace-line" type="line" beforeId={beforeId} paint={{ 'line-color': ['get', 'color'], 'line-width': 1.6, 'line-opacity': 0.85 }} />
      <Layer
        id="airspace-name" type="symbol" beforeId={beforeId} minzoom={8}
        layout={{ 'text-field': ['get', 'label'], 'text-font': ['Open Sans Regular'], 'text-size': 11, 'symbol-placement': 'point', 'text-max-width': 9 }}
        paint={{ 'text-color': ['get', 'color'], 'text-halo-color': '#fff', 'text-halo-width': 1.6 }}
      />
    </Source>
  )
}
