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
  MAPBOX_TILES,
  normalizeStyleId,
  reportBaseMapTile,
  reportMapboxMissing,
  retryBaseMap,
  retryMissingBaseMap,
  subscribeToProvider,
  getProviderSnapshot,
  type BaseMapTrouble,
  type MapStyleDef,
  type MapStyleId,
} from '../config/mapProviders'

/**
 * Map-style selection hook with simple persistence.
 *
 * The selected style id is persisted externally (via the `session` / OPFS
 * store) — callers pass it in and write it back through `onChange`. That
 * keeps the style coupled to the competition rather than to the browser.
 *
 * Returns `[mapStyleId, setMapStyleId, availableStyles]`. Re-validates the
 * id whenever provider tokens change (tokens arrive async on Electron
 * start) so a previously-chosen Mapy.com style will be re-selected once
 * the Mapy API key lands.
 *
 * While Mapy.com does not give its tiles, the id returned is that of the Esri map
 * drawn instead. `onChange` never hears of it, so the choice stays stored; picking
 * a map tries the chosen one again.
 *
 * Ported from `AirQ-Sports/frontend/shared/src/hooks/useMapStyle.js`,
 * adapted to externally-owned state.
 */
type UseMapStyleArgs = {
  preferredId: string | null | undefined
  onChange: (id: MapStyleId) => void
}

export function useMapStyle({ preferredId, onChange }: UseMapStyleArgs): [MapStyleId, (id: MapStyleId) => void, MapStyleDef[]] {
  // Re-run on any token change (subscribeToProvider fires on setProviderToken)
  const tokenSnapshot = useSyncExternalStore(subscribeToProvider, getProviderSnapshot, getProviderSnapshot)

  const availableStyles = getAvailableStyles()
  const availableIds = new Set(availableStyles.map(s => s.id))

  // Normalize the raw preferred id once (may coerce legacy 'streets'/'satellite'
  // to a real MapStyleId). `undefined` means "no valid preference known yet".
  const normalizedPreferred = normalizeStyleId(preferredId)

  const pickDefault = useCallback((): MapStyleId => {
    if (normalizedPreferred && availableIds.has(normalizedPreferred)) return normalizedPreferred
    if (availableStyles.length > 0) return availableStyles[0].id
    return 'esri-streets'
  }, [availableIds, availableStyles, normalizedPreferred])

  const [mapStyleId, _setMapStyleId] = useState<MapStyleId>(() => pickDefault())
  const preferredRef = useRef<string | null | undefined>(preferredId)
  const healedRef = useRef<string | null>(null)

  // When tokens change (Mapbox/Mapy key arrives async) or the stored
  // preference updates, re-resolve. If the raw persisted id was legacy or
  // unknown but normalization recovered a valid id, persist the normalized
  // form back to storage so the session heals on first interaction.
  useEffect(() => {
    preferredRef.current = preferredId
    if (normalizedPreferred && availableIds.has(normalizedPreferred)) {
      _setMapStyleId(normalizedPreferred)
      // Heal persisted state if the raw form differed from the normalized form
      // (e.g. legacy 'streets' → 'mapbox-streets'). Guard with `healedRef` so
      // we don't loop when `preferredId` hasn't actually changed but tokens
      // bumped the snapshot.
      if (preferredId && preferredId !== normalizedPreferred && healedRef.current !== preferredId) {
        healedRef.current = preferredId
        onChange(normalizedPreferred)
      }
    } else if (!availableIds.has(mapStyleId)) {
      _setMapStyleId(pickDefault())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenSnapshot, preferredId, normalizedPreferred])

  const setMapStyleId = useCallback((id: MapStyleId) => {
    preferredRef.current = id
    retryBaseMap()
    _setMapStyleId(id)
    onChange(id)
  }, [onChange])

  return [drawnStyleId(mapStyleId), setMapStyleId, availableStyles]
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
