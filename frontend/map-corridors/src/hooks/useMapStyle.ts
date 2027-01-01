import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import type { StyleSpecification } from 'mapbox-gl'
import type { MapRef } from 'react-map-gl/mapbox'
import { getMapEngineName } from '../mapEngine'
import {
  dismissBaseMapTrouble,
  drawnStyleId,
  getAvailableStyles,
  getBaseMapTrouble,
  isBaseMapRetried,
  isMapStyleId,
  isStyleAvailable,
  MAPBOX_TILES,
  normalizeStyleId,
  reportBaseMapTile,
  reportMapboxMissing,
  retryBaseMap,
  retryMissingBaseMap,
  subscribeToProvider,
  getProviderSnapshot,
  usableStyleId,
  type BaseMapTrouble,
  type MapStyleDef,
  type MapStyleId,
} from '../config/mapProviders'

type UseMapStyleArgs = {
  /** The stored choice; undefined while it is not known. */
  preferredId: string | null | undefined
  /** The user has chosen a map, or an old name of one has to be stored as its new name. */
  onChange: (id: MapStyleId) => void
}

/**
 * The base map to draw, and the way to choose another one.
 *
 * The choice is stored with the competition, not here: it comes in as `preferredId` and goes
 * out through `onChange`. Returns `[mapStyleId, setMapStyleId, availableStyles]`.
 *
 * The id returned is the map that is really drawn, which is another one than the stored when
 * that cannot be used here (`usableStyleId`), or while Mapy.com does not give its tiles
 * (`drawnStyleId`). `onChange` never hears of either, so the choice stays stored: on another
 * computer, or with a key, it may work. Worked out at every render from what is stored and
 * which keys there are, so it cannot matter in which order those two come (2026-12-31: a
 * competition opened a moment before the key stayed on the Esri map for good).
 */
export function useMapStyle({ preferredId, onChange }: UseMapStyleArgs): [MapStyleId, (id: MapStyleId) => void, MapStyleDef[]] {
  useSyncExternalStore(subscribeToProvider, getProviderSnapshot, getProviderSnapshot)

  // The choice of the user until it comes back as `preferredId`; storing takes a moment, and
  // may fail. Whatever is stored after it is newer.
  const [picked, setPicked] = useState<{ id: MapStyleId; before: typeof preferredId } | null>(null)
  if (picked && picked.before !== preferredId) setPicked(null)
  const mapStyleId = usableStyleId(picked && picked.before === preferredId ? picked.id : preferredId)

  // An old name of a map ('streets') is stored as its new one, once, and only where that map
  // works, so that a mere replacement is never written into the competition.
  const healedRef = useRef<string | null>(null)
  const named = normalizeStyleId(preferredId)
  const isOldName = named !== undefined && named !== preferredId && isStyleAvailable(named)
  useEffect(() => {
    if (!isOldName || !preferredId || healedRef.current === preferredId) return
    healedRef.current = preferredId
    onChange(named)
  }, [isOldName, preferredId, named, onChange])

  const setMapStyleId = useCallback((id: MapStyleId) => {
    retryBaseMap()
    setPicked({ id, before: preferredId })
    onChange(id)
  }, [onChange, preferredId])

  return [drawnStyleId(mapStyleId), setMapStyleId, getAvailableStyles()]
}

/** What the two libraries tell about a source; their types differ, the fields do not. */
type SourceEvent = {
  sourceId?: string; sourceDataType?: string; tile?: unknown; source?: { type?: string }
  error?: { status?: number; message?: string; url?: string }
}

/** The address of a tile holds the key of the map, and it is a part of the message. */
const withoutKey = (message: string) => message.replace(/(apikey|access_token)=[^&\s]*/gi, '$1=…')

/** The name a source of the base map is reported under. The sources of a Mapbox style have names of their own; what we draw is all geojson. */
const reportedAs = ({ sourceId, source }: SourceEvent) =>
  (getMapEngineName() === 'mapbox' && !isMapStyleId(sourceId) && source && source.type !== 'geojson' ? MAPBOX_TILES : sourceId)

/** The style of a Mapbox map, or the list of its tiles. Without either of them no tile is ever asked for. */
const MAPBOX_WHOLE = /https:\/\/api\.mapbox\.com\/(?:styles\/v1\/[^/\s]+\/[^/?\s]+\?|v4\/[^?\s]+\.json)/

/** Handlers for a map, which tell `mapProviders` how the tiles of the base map end. */
const TILE_EVENTS = {
  onError: (event: unknown) => {
    const { error, tile } = event as SourceEvent, status = error?.status ?? 0
    // Without a handler react-map-gl writes the whole error to the console, key included.
    console.warn('[map]', withoutKey(error?.message ?? 'unknown error'))
    if (tile) reportBaseMapTile(reportedAs(event as SourceEvent), status)
    else if ((status === 0 || status >= 500) && MAPBOX_WHOLE.test(`${error?.message} ${error?.url}`)) reportMapboxMissing()
  },
  onSourceData: (event: unknown) => {
    const { sourceDataType, tile } = event as SourceEvent
    // Mapbox GL reports a missing tile here, too, as data of the type `error`.
    if (tile && sourceDataType !== 'error') reportBaseMapTile(reportedAs(event as SourceEvent), 'loaded')
  },
}

/** A tile source as the two libraries have it: only Mapbox GL can ask for the whole of it again by itself. */
interface TileSource { reload?: () => void }
/** What is needed of a map to load its base again. */
interface ReloadedMap {
  getStyle: () => StyleSpecification | undefined
  setStyle: (style: string) => unknown
  getSource: (id: string) => unknown
  /** MapLibre only: ask for the tiles of a source again, those that failed included. */
  refreshTiles?: (sourceId: string) => void
}

/** Ask for the missing tiles of the base map again. Neither library does so by itself. */
function reloadBaseMap(map: ReloadedMap, style: string | StyleSpecification) {
  let sources: StyleSpecification['sources']
  try {
    sources = map.getStyle()!.sources
  } catch {
    // Mapbox GL throws until the style has come; then it is the style that is missing.
    if (typeof style === 'string') map.setStyle(style)
    return
  }
  for (const [id, { type }] of Object.entries(sources)) {
    if (type === 'geojson') continue
    if (map.refreshTiles) map.refreshTiles(id)
    else (map.getSource(id) as TileSource | undefined)?.reload?.()
  }
}

/** What `useBaseMapWatch` knows about the map under the course. */
export interface BaseMapWatch {
  /** To be spread on the `<MapGL>`. */
  events: typeof TILE_EVENTS
  /** What the user has to be told, null for nothing. */
  trouble: BaseMapTrouble | null
  dismiss: () => void
  /** Ask for the missing map again. */
  retry: () => void
  isRetrying: boolean
}

/**
 * Watch the tiles of the map in `mapRef`, which is drawn with `style`. When the network
 * comes back, Mapy.com is tried again, and the tiles missing on another map are asked for:
 * a map opened without the internet stayed empty until it was moved (2026-12-31).
 */
export function useBaseMapWatch(mapRef: RefObject<MapRef | null>, style: string | StyleSpecification): BaseMapWatch {
  const trouble = useSyncExternalStore(subscribeToProvider, getBaseMapTrouble, getBaseMapTrouble)
  const isRetrying = useSyncExternalStore(subscribeToProvider, isBaseMapRetried, isBaseMapRetried)
  const reload = useCallback((byUser: boolean) => {
    const map = mapRef.current?.getMap()
    if (map && retryMissingBaseMap({ byUser })) reloadBaseMap(map as unknown as ReloadedMap, style)
  }, [mapRef, style])
  useEffect(() => {
    const onOnline = () => { if (!retryBaseMap({ onlyUnreachable: true })) reload(false) }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [reload])
  const retry = useCallback(() => reload(true), [reload])
  return { events: TILE_EVENTS, trouble, dismiss: dismissBaseMapTrouble, retry, isRetrying }
}
