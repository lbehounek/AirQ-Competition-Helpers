import { useEffect, useMemo, useState } from 'react'
import type { Feature, FeatureCollection } from 'geojson'
import type { Airspace } from '@airq/shared-route-network'
import { Layer, Source } from '../../mapEngine'
import { useTexts } from '../texts'
import { GROUPS, groupOf, inOrder, isProhibited, limitsOf, textOf } from './groups'
import { readableName } from './inactive'
import { labelPlaces } from './labelPlaces'
import { offerPatterns, patternOf } from './patterns'
import { useAreasUnderMouse, type MouseMap } from './useAreasUnderMouse'

/** What the areas need of the map; both libraries have it. */
type AreaMap = Parameters<typeof offerPatterns>[0] & MouseMap & {
  getZoom: () => number
  getBounds: () => { getWest: () => number; getSouth: () => number; getEast: () => number; getNorth: () => number } | null
  on: (event: 'moveend', listener: () => void) => unknown
  off: (event: 'moveend', listener: () => void) => unknown
}

/** From this zoom on the areas have their names; farther away there would be nothing but names. */
const NAMED_FROM = 8
const NONE: readonly Airspace[] = []

const collection = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })
const shapeOf = (area: Airspace): Feature => ({
  type: 'Feature',
  properties: { color: GROUPS[groupOf(area)].color, pattern: patternOf(groupOf(area)), prohibited: isProhibited(area) },
  geometry: { type: 'Polygon', coordinates: [area.ring.map((place) => [...place])] },
})

/** One name for each area on the screen, worked out again when the map stops. Those that matter most come first. */
function useNames(map: AreaMap, areas: readonly Airspace[]) {
  const [names, setNames] = useState<ReturnType<typeof labelPlaces>>([])
  useEffect(() => {
    const read = () => {
      const view = map.getZoom() >= NAMED_FROM ? map.getBounds() : null
      setNames(view ? labelPlaces(inOrder(areas), [view.getWest(), view.getSouth(), view.getEast(), view.getNorth()], textOf) : [])
    }
    read()
    map.on('moveend', read)
    return () => { map.off('moveend', read) }
  }, [map, areas])
  return names
}

/**
 * The areas on a map, calm enough to read the map under them: an outline with a light band
 * inside it, and one name with the limits from a closer view. The full pattern is only over
 * those that are `crossed` by the course, that the mouse is over, and always over the
 * prohibited ones, which nobody may overlook. Goes inside a `<MapGL>`; `map` is the map
 * itself once it has loaded.
 *
 * The areas often arrive later than what must not be covered by them, so give the lowest
 * layer of that as `beforeId`, and put this component after it, or the layer is not there yet.
 */
export function AirspaceLayers({ areas, crossed = NONE, map, beforeId }: { areas: readonly Airspace[]; crossed?: readonly Airspace[]; map: AreaMap; beforeId?: string }) {
  const texts = useTexts()
  useEffect(() => offerPatterns(map), [map])
  const pointed = useAreasUnderMouse(map, areas), names = useNames(map, areas)
  const outlines = useMemo(() => collection(areas.map(shapeOf)), [areas])
  const full = useMemo(
    () => collection(areas.filter((area) => isProhibited(area) || crossed.includes(area) || pointed.includes(area)).map(shapeOf)),
    [areas, crossed, pointed],
  )
  const labels = useMemo(() => collection(names.map(({ area, at }, order) => ({
    type: 'Feature',
    properties: { color: GROUPS[groupOf(area)].color, label: `${readableName(area.name, texts)}\n${limitsOf(area)}`, order },
    geometry: { type: 'Point', coordinates: [...at] },
  }))), [names, texts])
  return (
    <>
      <Source id="airspace-full" type="geojson" data={full}>
        <Layer id="airspace-prohibited" type="fill" beforeId={beforeId} filter={['get', 'prohibited']} paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 }} />
        <Layer id="airspace-fill" type="fill" beforeId={beforeId} paint={{ 'fill-pattern': ['get', 'pattern'], 'fill-opacity': 0.5 }} />
      </Source>
      <Source id="airspace" type="geojson" data={outlines} attribution='<a href="https://www.openaip.net" target="_blank" rel="noopener noreferrer">© openAIP</a> (CC BY-NC 4.0)'>
        {/* Light around the outline, or its dark colours would be lost on a satellite map. */}
        <Layer id="airspace-casing" type="line" beforeId={beforeId} paint={{ 'line-color': '#fff', 'line-width': 4, 'line-opacity': 0.5 }} />
        {/* The band says on which side of the outline the area is: at an area a line offsets to the inside. */}
        <Layer
          id="airspace-band" type="line" beforeId={beforeId}
          paint={{
            'line-color': ['get', 'color'], 'line-opacity': 0.2,
            'line-width': ['interpolate', ['linear'], ['zoom'], 6, 3, 11, 10], 'line-offset': ['interpolate', ['linear'], ['zoom'], 6, 2, 11, 5.5],
          }}
        />
        <Layer id="airspace-line" type="line" beforeId={beforeId} paint={{ 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'prohibited'], 3, 1.5], 'line-opacity': 0.85 }} />
      </Source>
      <Source id="airspace-names" type="geojson" data={labels}>
        <Layer
          id="airspace-name" type="symbol" beforeId={beforeId} minzoom={NAMED_FROM}
          layout={{ 'text-field': ['get', 'label'], 'text-font': ['Open Sans Regular'], 'text-size': 11, 'symbol-placement': 'point', 'symbol-sort-key': ['get', 'order'], 'text-max-width': 9 }}
          paint={{ 'text-color': ['get', 'color'], 'text-halo-color': '#fff', 'text-halo-width': 1.6 }}
        />
      </Source>
    </>
  )
}
