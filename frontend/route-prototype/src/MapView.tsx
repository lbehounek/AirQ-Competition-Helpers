import { useEffect, useRef } from 'react'
import { LngLatBounds, Map as MapLibre, Marker, NavigationControl, ScaleControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { Airspace, LegOption, LngLat } from '@airq/shared-route-network'
import { GROUPS, groupOf, limitsOf } from './airspace.tsx'
import { tilesOf, type BaseMap } from './baseMaps.ts'
import { LOOK, pointName } from './layers.tsx'

setWorkerUrl(workerUrl) // the bundled file; the same as in map-corridors/src/mapEngine

interface Props {
  base: BaseMap
  mapKey: string
  /** The areas to draw. */
  airspace: readonly Airspace[]
  points: readonly LngLat[]
  /** The chosen way of each leg, null while it is being worked out. */
  chosen: ReadonlyArray<LegOption | null>
  /** All the ways of the leg the user is looking at. */
  offered: readonly LegOption[]
  /** Changes when the whole course should be brought into view. */
  fit: number
  onAdd: (point: LngLat) => void
  onMove: (index: number, point: LngLat) => void
  onPickLeg: (index: number) => void
  /** The map service refused the key. */
  onRefused: () => void
}

const line = (option: LegOption, index: number) => ({
  type: 'Feature' as const,
  properties: { color: LOOK[option.along].color, index },
  geometry: { type: 'LineString' as const, coordinates: option.points.map((point) => [...point]) },
})
const collection = (features: ReturnType<typeof line>[]) => ({ type: 'FeatureCollection' as const, features })

/** The map: click adds a point, points can be dragged, a click on a leg opens its ways. */
export function MapView(props: Props) {
  const { points, chosen, offered, fit, base, mapKey, airspace } = props
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibre | null>(null)
  const markers = useRef<Marker[]>([])
  const latest = useRef(props)
  useEffect(() => { latest.current = props })

  useEffect(() => {
    const made = new MapLibre({
      container: box.current!,
      center: [15.4, 49.85],
      zoom: 6.6,
      style: {
        version: 8,
        sources: {
          offered: { type: 'geojson', data: collection([]), attribution: 'Trať © OpenStreetMap contributors' },
          chosen: { type: 'geojson', data: collection([]) },
          airspace: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Prostory © openAIP (CC BY-NC)' },
        },
        layers: [
          { id: 'airspace-fill', type: 'fill', source: 'airspace', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.1 } },
          { id: 'airspace-line', type: 'line', source: 'airspace', paint: { 'line-color': ['get', 'color'], 'line-width': 1.6, 'line-opacity': 0.85 } },
          { // no fonts are loaded for it: without `glyphs` MapLibre draws the text by itself
            id: 'airspace-name', type: 'symbol', source: 'airspace', minzoom: 8,
            layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'symbol-placement': 'point', 'text-max-width': 9 },
            paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
          },
          { id: 'offered', type: 'line', source: 'offered', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.45, 'line-dasharray': [1, 1.6] } },
          { id: 'casing', type: 'line', source: 'chosen', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#fff', 'line-width': 8 } },
          { id: 'chosen', type: 'line', source: 'chosen', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4.5 } },
        ],
      },
    })
    made.addControl(new NavigationControl({ showCompass: false }), 'top-left')
    made.addControl(new ScaleControl({ unit: 'nautical' }), 'bottom-left')
    made.on('click', (event) => {
      const hit = made.queryRenderedFeatures([[event.point.x - 6, event.point.y - 6], [event.point.x + 6, event.point.y + 6]], { layers: ['chosen'] })[0]
      if (hit) latest.current.onPickLeg(Number(hit.properties.index))
      else latest.current.onAdd([event.lngLat.lng, event.lngLat.lat])
    })
    made.on('error', (event) => {
      const { sourceId, error } = event as unknown as { sourceId?: string; error?: { status?: number } }
      if (sourceId === 'base' && (error?.status === 401 || error?.status === 403)) latest.current.onRefused()
    })
    map.current = made
    return () => { made.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const made = map.current
    if (!made) return
    const show = () => {
      (made.getSource('chosen') as GeoJSONSource).setData(collection(chosen.flatMap((option, i) => (option ? [line(option, i)] : []))));
      (made.getSource('offered') as GeoJSONSource).setData(collection(offered.map((option) => line(option, -1))))
    }
    if (made.getSource('chosen')) show()
    else made.once('load', show)
  }, [chosen, offered])

  useEffect(() => {
    const made = map.current
    if (!made) return
    const show = () => {
      if (made.getLayer('base')) made.removeLayer('base')
      if (made.getSource('base')) made.removeSource('base')
      made.addSource('base', { type: 'raster', tileSize: 256, ...tilesOf(base, mapKey) })
      // Paler, so that the course stands out of it.
      made.addLayer({ id: 'base', type: 'raster', source: 'base', paint: { 'raster-saturation': -0.2, 'raster-opacity': 0.88 } }, 'airspace-fill')
    }
    if (made.getSource('chosen')) show()
    else made.once('load', show)
    return () => { made.off('load', show) }
  }, [base, mapKey])

  useEffect(() => {
    const made = map.current
    if (!made) return
    const show = () => {
      (made.getSource('airspace') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: airspace.map((area) => ({
          type: 'Feature', properties: { color: GROUPS[groupOf(area)].color, label: `${area.name}\n${limitsOf(area)}` },
          geometry: { type: 'Polygon', coordinates: [area.ring.map((point) => [...point])] },
        })),
      })
    }
    if (made.getSource('airspace')) show()
    else made.once('load', show)
    return () => { made.off('load', show) }
  }, [airspace])

  useEffect(() => {
    markers.current.forEach((marker) => marker.remove())
    markers.current = points.map((point, i) => {
      const element = document.createElement('div')
      element.textContent = pointName(i, points.length)
      Object.assign(element.style, { background: '#fff', border: '3px solid #1565c0', borderRadius: '16px', padding: '2px 8px', font: '700 13px Roboto, Arial, sans-serif', color: '#0d47a1', cursor: 'grab', boxShadow: '0 1px 4px #0006' })
      element.addEventListener('click', (event) => event.stopPropagation()) // not a new point
      const marker = new Marker({ element, draggable: true }).setLngLat([point[0], point[1]]).addTo(map.current!)
      marker.on('dragend', () => { const { lng, lat } = marker.getLngLat(); latest.current.onMove(i, [lng, lat]) })
      return marker
    })
  }, [points])

  useEffect(() => {
    const { points: all } = latest.current
    if (!fit || all.length < 2) return
    const bounds = all.reduce((made, point) => made.extend([point[0], point[1]]), new LngLatBounds())
    map.current?.fitBounds(bounds, { padding: 50, duration: 0 })
  }, [fit])

  return (
    <>
      <div ref={box} style={{ position: 'absolute', inset: 0 }} aria-label="Mapa" />
      {base !== 'esri' && ( // the logo and its link are a condition of using the tiles
        <a href="https://mapy.com/" target="_blank" rel="noopener noreferrer" style={{ position: 'absolute', left: 10, bottom: 40, zIndex: 1 }}>
          <img src="https://api.mapy.com/img/api/logo.svg" alt="Mapy.com" width={100} />
        </a>
      )}
    </>
  )
}
