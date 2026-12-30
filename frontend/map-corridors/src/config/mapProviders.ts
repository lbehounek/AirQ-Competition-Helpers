/**
 * Map provider abstraction — supports multiple tile styles from several
 * providers. Ported from the sibling AirQ-Sports repo.
 *
 * Tokens are set at runtime via `setProviderToken()`. Styles whose required
 * token is missing are filtered out by `getAvailableStyles()`, so the UI
 * only offers what will actually render.
 */

import type { StyleSpecification } from 'mapbox-gl'
import { getMapEngineName, setEngineAccessToken } from '../mapEngine'

// ---------------------------------------------------------------------------
// Token state (module-scoped; shared across all consumers of this module)
// ---------------------------------------------------------------------------

type ProviderId = 'mapbox' | 'mapy'

const _tokens: Record<ProviderId, string | null> = { mapbox: null, mapy: null }

let _tokenVersion = 0
const _listeners = new Set<() => void>()

function _notify(): void {
  _tokenVersion++
  _listeners.forEach(fn => fn())
}

/** `useSyncExternalStore` subscribe/snapshot pair so hooks re-render on token change. */
export function subscribeToProvider(callback: () => void): () => void {
  _listeners.add(callback)
  return () => {
    _listeners.delete(callback)
  }
}
export function getProviderSnapshot(): number {
  return _tokenVersion
}

/** Set any provider token at runtime. Pass `null`/empty to clear. */
export function setProviderToken(providerId: ProviderId, token: string | null | undefined): void {
  const value = token && token.length > 0 ? token : null
  _tokens[providerId] = value
  if (providerId === 'mapbox') {
    setEngineAccessToken(value || '')
  }
  // Another key deserves another try, see "Tiles that do not come" below.
  if (providerId === 'mapy') {
    _mapyFailure = null
    _isTold = false
  }
  _notify()
}

export function getProviderToken(providerId: ProviderId): string | null {
  return _tokens[providerId]
}

// ---------------------------------------------------------------------------
// Raster style specs for providers that don't serve their own style.json
// ---------------------------------------------------------------------------

// Mapbox GL refuses any layer with `text-field` in a style without `glyphs`. The file
// behind this address is never asked for, because the letters are drawn on this computer
// (`labelOptions`); it only has to look like an address.
const UNUSED_GLYPHS_URL = 'https://example.com/{fontstack}/{range}.pbf'

/**
 * `glyphs` of a raster style: none for MapLibre, which then draws the letters by itself.
 *
 * Until 2026-12-30 they came from a demonstration server of MapLibre. Without a network
 * the names of the turning points were missing, and so would be those of the airspace.
 */
const glyphsOfEngine = (): Pick<StyleSpecification, 'glyphs'> =>
  (getMapEngineName() === 'mapbox' ? { glyphs: UNUSED_GLYPHS_URL } : {})

/**
 * What a map with this style has to be created with, so that its labels need no network
 * and have all Czech letters. Mapbox GL reads it, MapLibre does so without being told.
 * Empty for a style behind an address: that one brings its own fonts.
 */
export const labelOptions = (style: string | StyleSpecification): { localFontFamily?: string } =>
  (typeof style === 'string' ? {} : { localFontFamily: 'Arial, sans-serif' })

/** One map of ready-made pictures as a style. Its source has the id of the map, see `reportBaseMapTile`. */
const rasterStyle = (id: string, tiles: string, attribution: string): StyleSpecification => ({
  version: 8,
  ...glyphsOfEngine(),
  sources: { [id]: { type: 'raster', tiles: [tiles], tileSize: 256, maxzoom: 19, attribution } },
  layers: [{ id: `${id}-layer`, type: 'raster', source: id }],
})

/** The result of the first call for each engine again: another object would make the map load it anew. */
function oncePerEngine(make: () => StyleSpecification): () => StyleSpecification {
  const made = new Map<string, StyleSpecification>()
  return () => {
    const engine = getMapEngineName(), style = made.get(engine) ?? make()
    made.set(engine, style)
    return style
  }
}

const esriSatelliteStyle = oncePerEngine(() => rasterStyle(
  'esri-satellite',
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  'Tiles \u00A9 Esri',
))

// Esri World Street Map — the keyless street basemap.
//
// This was CARTO Voyager until 2026-09-14, when CARTO closed keyless access to
// basemaps.cartocdn.com. Note HOW it closed, because it defeats the obvious
// check: CARTO still answers 200 with a valid PNG and `Access-Control-Allow-
// Origin: *`. The refusal is painted INTO THE IMAGE — every tile carries an
// "API KEY REQUIRED" watermark. Status codes and headers look perfectly
// healthy; only the pixels show it. Verify a tile provider by LOOKING at a
// rendered tile, not by curl-ing its status.
//
// Why Esri and not tile.openstreetmap.org, which is keyless and serves clean
// tiles from every origin tested — including an Electron-like `app://` origin
// with no Referer, contrary to the 403 this comment used to claim: OSM's Tile
// Usage Policy specifically forbids distributing an app that draws its basemap
// from their servers, and this ships as a downloadable Electron app. Every
// other OSM-derived raster CDN (Stadia, MapTiler, Thunderforest) needs a key.
//
// Esri's legacy ArcGIS Online MapServer endpoints need no key and ignore
// Referer/Origin — already proven in production by the satellite style above,
// which has always worked inside Electron. One less provider to depend on.
const esriStreetsStyle = oncePerEngine(() => rasterStyle(
  'esri-streets',
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
  'Tiles \u00A9 Esri',
))

/** Where the tiles of Mapy.com come from. Its older name, api.mapy.cz, is the same service. */
const MAPY_TILES = 'https://api.mapy.com/v1/maptiles/'

// URL-encode the API key when embedding in a query string so a token that
// happens to contain `&`, `#`, `?`, or whitespace cannot escape the `apikey`
// parameter or corrupt the URL. Mapy.com keys are alphanumeric in practice but
// defense-in-depth is cheap here.
const mapyStyle = (kind: 'basic' | 'aerial') => (): StyleSpecification => rasterStyle(
  `mapy-${kind}`,
  `${MAPY_TILES}${kind}/256/{z}/{x}/{y}?apikey=${encodeURIComponent(_tokens.mapy ?? '')}`,
  // The logo that belongs to it is in components/MapCredits.tsx.
  '<a href="https://api.mapy.com/copyright" target="_blank" rel="noopener noreferrer">\u00A9 Seznam.cz a.s. a další</a>',
)

// ---------------------------------------------------------------------------
// Public style registry
// ---------------------------------------------------------------------------

export type MapStyleCategory = 'Streets' | 'Aerial'

/** Source of truth for the set of valid style ids. Derive the literal union
 *  from the const array so adding an id in `MAP_STYLES` forces the type to
 *  widen (or the compiler to complain).
 */
export const MAP_STYLE_IDS = [
  'mapy-basic',
  'mapbox-streets',
  'esri-streets',
  'mapy-aerial',
  'mapbox-satellite',
  'esri-satellite',
] as const

export type MapStyleId = typeof MAP_STYLE_IDS[number]

export type MapStyleDef = {
  id: MapStyleId
  label: string
  category: MapStyleCategory
  /** Which provider token must be present for this style to be usable. */
  requiredToken: ProviderId | null
  /**
   * Whom to credit, as plain text. Only for a style that is an address: its sources
   * are not known here. An inline style says it in its `sources`, where the map
   * library reads it for the map on screen. See `getStyleAttribution`.
   */
  attribution?: string
  getStyle: () => string | StyleSpecification
}

/**
 * Ordered by preference within each category. Mapy.com goes first in both
 * categories — its Czech labels are much denser than the alternatives, and
 * users asked for consistent positioning across the Map/Satellite menus
 * (feedback 2026-04-23). Mapbox is the universal second choice.
 */
export const MAP_STYLES: MapStyleDef[] = [
  // Streets
  { id: 'mapy-basic', label: 'Mapy.com', category: 'Streets', requiredToken: 'mapy', getStyle: mapyStyle('basic') },
  { id: 'mapbox-streets', label: 'Mapbox Streets', category: 'Streets', requiredToken: 'mapbox', attribution: '© Mapbox © OpenStreetMap', getStyle: () => 'mapbox://styles/mapbox/streets-v12' },
  { id: 'esri-streets', label: 'ESRI Streets', category: 'Streets', requiredToken: null, getStyle: esriStreetsStyle },
  // Aerial
  { id: 'mapy-aerial', label: 'Mapy.com Aerial', category: 'Aerial', requiredToken: 'mapy', getStyle: mapyStyle('aerial') },
  { id: 'mapbox-satellite', label: 'Mapbox Satellite', category: 'Aerial', requiredToken: 'mapbox', attribution: '© Mapbox © OpenStreetMap © Maxar', getStyle: () => 'mapbox://styles/mapbox/satellite-v9' },
  { id: 'esri-satellite', label: 'ESRI Satellite', category: 'Aerial', requiredToken: null, getStyle: esriSatelliteStyle },
]

/** Styles whose required token is present (or that need none). */
export function getAvailableStyles(): MapStyleDef[] {
  return MAP_STYLES.filter(s => !s.requiredToken || _tokens[s.requiredToken])
}

/** Legacy aliases from the old `baseStyle: 'streets' | 'satellite'` schema. */
const LEGACY_IDS: Record<string, MapStyleId | undefined> = {
  streets: 'mapbox-streets',
  satellite: 'mapbox-satellite',
  // Sessions saved before the keyless street basemap moved from CARTO to Esri
  // persist this id. Healing it here keeps those sessions on a street map
  // instead of silently dropping them to whatever happens to sort first.
  'osm-classic': 'esri-streets',
}

/** Runtime type guard: is this an id we recognise? */
export function isMapStyleId(value: unknown): value is MapStyleId {
  return typeof value === 'string' && (MAP_STYLE_IDS as readonly string[]).includes(value)
}

/**
 * Resolve an arbitrary string (possibly stale, possibly a legacy 'streets'/
 * 'satellite' key) to a known `MapStyleId` or `undefined`. Does NOT check
 * token availability — that's a concern of `getAvailableStyles()`.
 *
 * Returning `undefined` lets callers heal persisted state by writing back
 * a valid id the next time the user interacts with the selector.
 */
export function normalizeStyleId(value: unknown): MapStyleId | undefined {
  if (isMapStyleId(value)) return value
  if (typeof value === 'string') return LEGACY_IDS[value]
  return undefined
}

/**
 * Resolve a style id (including legacy 'streets'/'satellite') to a usable
 * style URL or style object. Falls back to the first available style if the
 * requested one doesn't exist or needs a token that isn't configured.
 *
 * Distinguishes two fallback reasons and logs only the bug case:
 *  - Unknown style id → `console.warn` (stale persistence / typo)
 *  - Known id but required token not yet loaded → silent (tokens arrive async)
 */
export function getStyleForId(styleId: string): string | StyleSpecification {
  const resolved = normalizeStyleId(styleId)
  if (resolved === undefined) {
    console.warn(`[mapProviders] Unknown style id "${styleId}" — falling back to first available style`)
  }
  const def = resolved ? MAP_STYLES.find(s => s.id === resolved) : undefined
  if (def && (!def.requiredToken || _tokens[def.requiredToken])) {
    return def.getStyle()
  }
  const fallback = getAvailableStyles()[0]
  return fallback ? fallback.getStyle() : esriStreetsStyle()
}

/**
 * Whom to credit for the map drawn with `style`, as one line of plain text.
 *
 * Takes the style itself and not its id, because `getStyleForId` may have replaced a
 * map that cannot be used with another one, and the credit belongs to what is drawn.
 * For a style this module does not know the answer is '' and a warning in the log:
 * naming nobody is better than naming the wrong owner. Links stay only as their text.
 */
export function getStyleAttribution(style: string | StyleSpecification): string {
  if (typeof style !== 'string') {
    const credits = Object.values(style.sources).map(s => ('attribution' in s ? s.attribution : undefined))
    return [...new Set(credits.filter(Boolean))].join(' ').replace(/<[^>]*>/g, '')
  }
  const credit = MAP_STYLES.find(s => s.getStyle() === style)?.attribution
  if (!credit) console.warn(`[mapProviders] No attribution known for the style "${style}"`)
  return credit ?? ''
}

/** True iff the given id matches a known style that's currently usable. */
export function isStyleAvailable(styleId: string): boolean {
  return getAvailableStyles().some(s => s.id === styleId)
}

/**
 * Convenience reader used by `<MapProviderView>` to feed
 * react-map-gl's `mapboxAccessToken` prop. Reads the same module-scoped
 * token state that `getStyleForId` checks, so the token can never lag
 * behind the style — they're consistent within one React render.
 */
export function getMapboxAccessToken(): string | undefined {
  return _tokens.mapbox ?? undefined
}

// ---------------------------------------------------------------------------
// Tiles that do not come
// ---------------------------------------------------------------------------

/** The Esri map of the same kind, which needs no key. */
const esriInstead = (id: MapStyleId): MapStyleId =>
  (MAP_STYLES.find(s => s.id === id)?.category === 'Aerial' ? 'esri-satellite' : 'esri-streets')

const isMapy = (id: string): boolean => MAP_STYLES.some(s => s.id === id && s.requiredToken === 'mapy')

/** This many tiles in a row that nobody answered are no accident. */
const MISSES_IN_A_ROW = 4

/** Why Mapy.com is not drawn although it is chosen: it said no, or it does not answer. */
let _mapyFailure: 'refused' | 'unreachable' | null = null
/** The map without a key does not come either, so there is nothing to draw. */
let _blank = false
let _misses = { source: '', count: 0 }
/** The user has closed the message about the replacement; it is said once, not in every window. */
let _isTold = false

/** What the user has to be told about the map under the course. */
export type BaseMapTrouble =
  /** Mapy.com cannot be used now, so an Esri map is drawn. */
  | 'replaced'
  /** No tiles at all: there is probably no network. */
  | 'blank'

/** What is wrong with the base map right now, null when nothing is. Changes notify `subscribeToProvider`. */
export function getBaseMapTrouble(): BaseMapTrouble | null {
  return _blank ? 'blank' : _mapyFailure && !_isTold ? 'replaced' : null
}

/** The user has read that another map is drawn. The replacement itself stays. */
export function dismissBaseMapTrouble(): void {
  _isTold = true
  _notify()
}

/**
 * Tell how one tile of a base map ended: 'loaded', or the HTTP status of the failure, 0
 * for no answer at all. `source` is the id of its source, which is the id of the style.
 *
 * Mapy.com is given up at once when it refuses (a wrong key, used-up credits), and after
 * several tiles in a row when it is in trouble. Then the Esri map of the same kind is
 * drawn (`drawnStyleId`). That is never stored as the user's choice, and it is not taken
 * back by itself: it lasts until the user picks Mapy.com again (`retryBaseMap`), there is
 * another key, or the network comes back. A missing tile (404) says nothing.
 */
export function reportBaseMapTile(source: string | undefined, result: 'loaded' | number): void {
  if (!isMapStyleId(source)) return
  if (result === 'loaded') {
    _misses = { source, count: 0 }
    if (_blank) { _blank = false; _notify() }
    return
  }
  // The rest of the tiles that were already on their way when the map was given up.
  if (isMapy(source) && _mapyFailure) return
  if (isMapy(source) && (result === 401 || result === 403 || result === 429)) {
    _mapyFailure = 'refused'
    _notify()
    return
  }
  if (result !== 0 && result < 500) return
  _misses = { source, count: _misses.source === source ? _misses.count + 1 : 1 }
  if (_misses.count < MISSES_IN_A_ROW) return
  if (isMapy(source)) _mapyFailure = 'unreachable'
  else if (_blank) return
  else _blank = true
  _misses = { source, count: 0 }
  _notify()
}

/** The map that is really drawn for a chosen one: another only while Mapy.com is given up. */
export const drawnStyleId = (id: MapStyleId): MapStyleId => (_mapyFailure && isMapy(id) ? esriInstead(id) : id)

/**
 * Try Mapy.com again. `onlyUnreachable` is for a network that came back: it changes
 * nothing about a key that was refused.
 */
export function retryBaseMap({ onlyUnreachable = false } = {}): void {
  if (!_mapyFailure || (onlyUnreachable && _mapyFailure === 'refused')) return
  _mapyFailure = null
  // Who asked for it wants to hear how it went. A network that comes and goes is told once.
  if (!onlyUnreachable) _isTold = false
  _misses = { source: '', count: 0 }
  _notify()
}

/**
 * The style to print for the one on screen. The maps of Mapy.com are never printed, the
 * Esri map of the same kind is. Any other style is returned as it is.
 */
export function printStyle(style: string | StyleSpecification): string | StyleSpecification {
  if (typeof style === 'string') return style
  const mapy = Object.entries(style.sources).find(([, source]) => 'tiles' in source && source.tiles?.some(url => url.startsWith(MAPY_TILES)))
  return mapy ? getStyleForId(esriInstead(mapy[0] as MapStyleId)) : style
}
