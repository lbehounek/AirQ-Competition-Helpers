/**
 * MapLibre GL with everything the app takes from a map library: the React
 * components, the raw library and its stylesheet. Imported by ./index.ts only.
 *
 * The worker is set here, because no map may be created before that. MapLibre v6
 * looks for its worker at runtime under a name the build cannot see, so the file
 * was never emitted and the deployed map stayed grey: it requested no tiles and
 * logged nothing. ./maplibreWorkerUrl.ts makes the build emit it.
 * `setWorkerUrl` is a named import on purpose: a version of MapLibre without it
 * fails the type check and the build instead of the map.
 */
import * as maplibregl from 'maplibre-gl'
import { setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from './maplibreWorkerUrl'

export { default as MapGL, Layer, Marker, Popup, Source } from 'react-map-gl/maplibre'
// MapLibre has named exports only, so the library is its module object.
export { maplibregl as gl }

setWorkerUrl(workerUrl)
