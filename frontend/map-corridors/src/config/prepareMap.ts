/**
 * What has to be settled before the first render: the keys of the maps and, with the one of
 * Mapbox, the map library.
 */
import { chooseMapEngine } from '../mapEngine'
import { setProviderToken } from './mapProviders'
import { readMapToken } from './mapToken'

/**
 * Read both keys once, choose the library and offer the maps to match. Never rejects.
 *
 * MapLibre cannot open a `mapbox://` style, so without Mapbox GL its token must not reach the
 * list of styles. A competition saved with a Mapbox style is then drawn on another map,
 * exactly as without a token.
 *
 * The key of Mapy.com belongs here as well: read later, every opening first loaded a screen
 * of tiles of the Esri map, which nobody wanted (2026-12-31).
 */
export async function prepareMap(): Promise<void> {
  const [mapbox, mapy] = await Promise.all([readMapToken('mapbox'), readMapToken('mapy')])
  const engine = await chooseMapEngine(mapbox)
  setProviderToken('mapbox', engine === 'mapbox' ? mapbox : null)
  setProviderToken('mapy', mapy)
}
