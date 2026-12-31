/**
 * The map library this window draws with. The ONLY place the app may take it from.
 *
 * Mapbox GL JS draws nothing at all without a Mapbox token, not even the Esri maps
 * that need none, so the Windows app without a token had a blank map (2026-12-29).
 * Mapbox maps, on the other hand, may only be drawn with Mapbox's own library.
 * Hence: MapLibre, and Mapbox GL once there is a token.
 *
 * MapLibre is part of the page in both builds. Mapbox GL is loaded on demand and
 * exists in the desktop build only; vite.config.ts fails the build otherwise.
 *
 * `react-map-gl/mapbox` and `react-map-gl/maplibre` have separate React contexts:
 * a <Marker> of one inside a <Map> of the other finds no map. The names below are
 * live bindings that change together, once, before the first render (main.tsx).
 * Use them inside functions and components, never while a module loads, or you
 * keep the library from before the choice.
 *
 * The types are those of react-map-gl/mapbox for both, as the wrappers offer the
 * same components. `import type` from the packages is fine anywhere.
 */
import * as maplibreEngine from './maplibreEngine'

export type MapEngineName = 'maplibre' | 'mapbox'
type MapEngine = typeof import('./mapboxEngine')

export let { MapGL, Layer, Marker, Popup, Source, gl } = maplibreEngine as unknown as MapEngine
let engineName: MapEngineName = 'maplibre'

/** Which library is in use: 'maplibre' until `chooseMapEngine` says otherwise. */
export function getMapEngineName(): MapEngineName {
  return engineName
}

/**
 * Choose the library for this window; call once, before anything is rendered.
 * Returns the choice. The web build always has MapLibre. When Mapbox GL cannot be
 * loaded, MapLibre stays, because a map without the Mapbox styles beats none.
 */
export async function chooseMapEngine(mapboxToken: string | null): Promise<MapEngineName> {
  // Written out, so that the web build drops the import together with the library.
  if (import.meta.env.VITE_DESKTOP_BUILD === 'true' && mapboxToken) {
    try {
      ({ MapGL, Layer, Marker, Popup, Source, gl } = await import('./mapboxEngine'))
      engineName = 'mapbox'
    } catch (err) {
      console.error('[mapEngine] Mapbox GL could not be loaded, using MapLibre:', err)
    }
  }
  return engineName
}

/**
 * Hand the token to Mapbox GL; does nothing with MapLibre, which has none.
 *
 * Mapbox GL reads it from inside `setStyle('mapbox://…')`, and the token prop of
 * react-map-gl arrives there a moment after the style. So it is written in the
 * same step that makes the Mapbox styles available, see config/mapProviders.ts.
 */
export function setEngineAccessToken(token: string): void {
  // MapLibre's module object is sealed: writing to it throws, and it once took
  // the whole page down from inside an effect.
  if (engineName === 'mapbox') gl.accessToken = token
}
