/**
 * What has to be settled before the first render: the Mapbox token and, with it,
 * the map library.
 */
import { chooseMapEngine } from '../mapEngine'
import { setProviderToken } from './mapProviders'
import { readMapToken } from './mapToken'

/**
 * Read the token once, choose the library by it and offer the Mapbox styles to
 * match. Never rejects.
 *
 * The three belong together: MapLibre cannot open a `mapbox://` style, so without
 * Mapbox GL the token must not reach the list of styles. A competition saved with a
 * Mapbox style then falls back to Esri, exactly as without a token.
 */
export async function prepareMap(): Promise<void> {
  const token = await readMapToken('mapbox')
  const engine = await chooseMapEngine(token)
  setProviderToken('mapbox', engine === 'mapbox' ? token : null)
}
