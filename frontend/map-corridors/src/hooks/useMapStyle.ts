import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  dismissBaseMapTrouble,
  drawnStyleId,
  getAvailableStyles,
  getBaseMapTrouble,
  normalizeStyleId,
  reportBaseMapTile,
  retryBaseMap,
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
type SourceEvent = { sourceId?: string; sourceDataType?: string; tile?: unknown; error?: { status?: number; message?: string } }

/** The address of a tile holds the key of the map, and it is a part of the message. */
const withoutKey = (message: string) => message.replace(/(apikey|access_token)=[^&\s]*/gi, '$1=…')

/** Handlers for a map, which tell `mapProviders` how the tiles of the base map end. */
const TILE_EVENTS = {
  onError: (event: unknown) => {
    const { sourceId, error, tile } = event as SourceEvent
    // Without a handler react-map-gl writes the whole error to the console, key included.
    console.warn('[map]', withoutKey(error?.message ?? 'unknown error'))
    if (tile) reportBaseMapTile(sourceId, error?.status ?? 0)
  },
  onSourceData: (event: unknown) => {
    const { sourceId, sourceDataType, tile } = event as SourceEvent
    // Mapbox GL reports a missing tile here, too, as data of the type `error`.
    if (tile && sourceDataType !== 'error') reportBaseMapTile(sourceId, 'loaded')
  },
}

/**
 * Watch the tiles of a map: spread `events` on the `<MapGL>`. `trouble` is what the user
 * has to be told, null for nothing, and `dismiss` closes it. When the network comes back,
 * Mapy.com is tried again.
 */
export function useBaseMapWatch(): { events: typeof TILE_EVENTS; trouble: BaseMapTrouble | null; dismiss: () => void } {
  const trouble = useSyncExternalStore(subscribeToProvider, getBaseMapTrouble, getBaseMapTrouble)
  useEffect(() => {
    const onOnline = () => retryBaseMap({ onlyUnreachable: true })
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])
  return { events: TILE_EVENTS, trouble, dismiss: dismissBaseMapTrouble }
}
