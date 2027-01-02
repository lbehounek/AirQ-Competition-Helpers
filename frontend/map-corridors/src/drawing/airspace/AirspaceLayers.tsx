import { useEffect, useMemo, useState } from 'react'
import type { Feature, FeatureCollection } from 'geojson'
import type { Airspace } from '@airq/shared-route-network'
import { Layer, Source } from '../../mapEngine'
import { useTexts } from '../texts'
import { AREAS, areaLayers, BESIDE_BELOW_PX, MARKED, NAMED_FROM, NAMES } from './areaLayers'
import { GROUPS, groupOf, inOrder, isProhibited, limitsOf, textOf } from './groups'
import { offerHatch, type ImageMap } from './hatch'
import { readableName } from './inactive'
import { labelPlaces } from './labelPlaces'
import { useAreasUnderMouse, type MouseMap } from './useAreasUnderMouse'

/** What the areas need of the map; both libraries have it. */
type AreaMap = ImageMap & MouseMap & {
  getZoom: () => number
  getBounds: () => { getWest: () => number; getSouth: () => number; getEast: () => number; getNorth: () => number } | null
  on: (event: 'moveend', listener: () => void) => unknown
  off: (event: 'moveend', listener: () => void) => unknown
}

const NONE: readonly Airspace[] = []
const LAYERS = { light: areaLayers(), dark: areaLayers(true) }

const collection = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })
const shapeOf = (area: Airspace): Feature => ({
  type: 'Feature',
  properties: { color: GROUPS[groupOf(area)].color, group: groupOf(area), prohibited: isProhibited(area) },
  geometry: { type: 'Polygon', coordinates: [area.ring.map((place) => [...place])] },
})

/** One name for each area on the screen, worked out again when the map stops. Those that matter most come first. */
function useNames(map: AreaMap, areas: readonly Airspace[]) {
  const [names, setNames] = useState<ReturnType<typeof labelPlaces>>([])
  useEffect(() => {
    const read = () => {
      const view = map.getZoom() >= NAMED_FROM ? map.getBounds() : null
      // Pixels to a degree of longitude at this zoom: the whole world is 512 of them at zoom 0.
      const perDegree = (512 * 2 ** map.getZoom()) / 360
      const isBeside = (area: Airspace, width: number) => isProhibited(area) && width * perDegree < BESIDE_BELOW_PX
      setNames(view ? labelPlaces(inOrder(areas), [view.getWest(), view.getSouth(), view.getEast(), view.getNorth()], textOf, isBeside) : [])
    }
    read()
    map.on('moveend', read)
    return () => { map.off('moveend', read) }
  }, [map, areas])
  return names
}

/**
 * The areas on a map, calm enough to read the map under them: an outline with a soft band
 * inside it, and one name with the limits from a closer view. Nothing is filled but the
 * prohibited areas, which nobody may overlook. Those `crossed` by the course and those the
 * mouse is over are marked: a stronger outline and band and a bolder name. Goes inside a
 * `<MapGL>`; `map` is the map itself once it has loaded.
 *
 * The areas often arrive later than what must not be covered by them, so give the lowest
 * layer of that as `beforeId`, and put this component after it, or the layer is not there yet.
 */
export function AirspaceLayers({ areas, crossed = NONE, map, beforeId, isOnDark = false }: {
  areas: readonly Airspace[]; crossed?: readonly Airspace[]; map: AreaMap; beforeId?: string
  /** The base map is a dark picture from above: prohibited areas are drawn stronger (look.ts). */
  isOnDark?: boolean
}) {
  const texts = useTexts()
  useEffect(() => offerHatch(map), [map])
  const pointed = useAreasUnderMouse(map, areas), names = useNames(map, areas)
  const all = useMemo(() => collection(areas.map(shapeOf)), [areas])
  // A source of their own, so that a moving mouse does not make the map cut all areas anew.
  const marked = useMemo(() => areas.filter((area) => crossed.includes(area) || pointed.includes(area)), [areas, crossed, pointed])
  const markedShapes = useMemo(() => collection(marked.map(shapeOf)), [marked])
  const labels = useMemo(() => {
    const isMarked = (area: Airspace) => marked.includes(area)
    // The marked ones first: where two names meet, the map writes the earlier one.
    const sorted = [...names.filter(({ area }) => isMarked(area)), ...names.filter(({ area }) => !isMarked(area))]
    return collection(sorted.map(({ area, at, beside }, order) => ({
      type: 'Feature',
      properties: { color: GROUPS[groupOf(area)].color, name: readableName(area.name, texts), limits: limitsOf(area), marked: isMarked(area), beside, order },
      geometry: { type: 'Point', coordinates: [...at] },
    })))
  }, [names, marked, texts])
  const layersOf = (source: string) => LAYERS[isOnDark ? 'dark' : 'light'].filter((layer) => layer.source === source).map((layer) => <Layer key={layer.id} {...layer} beforeId={beforeId} />)
  return (
    <>
      <Source id={AREAS} type="geojson" data={all} attribution='<a href="https://www.openaip.net" target="_blank" rel="noopener noreferrer">© openAIP</a> (CC BY-NC 4.0)'>{layersOf(AREAS)}</Source>
      <Source id={MARKED} type="geojson" data={markedShapes}>{layersOf(MARKED)}</Source>
      <Source id={NAMES} type="geojson" data={labels}>{layersOf(NAMES)}</Source>
    </>
  )
}
