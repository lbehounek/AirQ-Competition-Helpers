/**
 * Mapbox GL with everything the app takes from a map library. Loaded on demand
 * by ./index.ts, only in the desktop build and only with a Mapbox token.
 */
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'

export { default as MapGL, Layer, Marker, Popup, Source } from 'react-map-gl/mapbox'
export { mapboxgl as gl }
