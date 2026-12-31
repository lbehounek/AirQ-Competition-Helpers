import { useCallback } from 'react'
import { applyPhotoFlag, assignLabel, type PhotoFlag } from '@airq/shared-route-core'
import type { PhotoLabel } from '@airq/shared-discipline'
import { countBucket, track } from '@airq/shared-usage'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import type { WindowOf } from '../openWindow/useOpenWindow'
import { resolveVariantFlags } from '../photoVariants/resolveVariantFlags'
import { reportMarkerAdded, reportPhotoFlagged } from '../usageReports'

/**
 * Edits of the photos and points on the map, and which point is open. Every handler
 * is stable: they are props of the memoized map and photo panel.
 */
export function useMarkerEdits(persistMarkers: CorridorSessionStore['setMarkers'], window: WindowOf) {
  const { id: activeMarkerId, show: setActiveMarkerId, closeFor } = window

  // Phase 5 photo-popup action handlers. `flag` lives on PhotoMarker as
  // an intermediate until Phase 8 moves the source of truth to
  // map-picks.json — see PhotoMarker type docstring.
  const setPhotoFlag = useCallback(async (markerId: string, flag: PhotoFlag | null) => {
    reportPhotoFlagged(flag)
    const now = new Date().toISOString()
    await persistMarkers((prev) => applyPhotoFlag(prev, markerId, flag, now))
  }, [persistMarkers])

  const handlePhotoIncludeTrack = useCallback((markerId: string) => {
    void setPhotoFlag(markerId, 'pick-track')
  }, [setPhotoFlag])

  const handlePhotoIncludeTurning = useCallback((markerId: string) => {
    void setPhotoFlag(markerId, 'pick-turning')
  }, [setPhotoFlag])

  const handlePhotoSkip = useCallback((markerId: string) => {
    // Skip = explicitly leave the photo neutral. If it was previously
    // rejected (user revisiting from Phase 7's panel), Skip restores it.
    void setPhotoFlag(markerId, null)
  }, [setPhotoFlag])

  const handlePhotoReject = useCallback((markerId: string) => {
    void setPhotoFlag(markerId, 'reject')
  }, [setPhotoFlag])

  // Phase 14 — drag-to-recategorize: a row dropped on another group sets its
  // flag. Reuses the same setter the popup buttons use.
  const handlePhotoSetFlag = useCallback((markerId: string, flag: PhotoFlag | null) => {
    void setPhotoFlag(markerId, flag)
  }, [setPhotoFlag])

  // Phase 12 — atomic variant resolution. Promotes the winner to 'pick' and
  // demotes every loser to 'reject' in a single OPFS write so the user
  // can't observe a half-resolved session if they hard-reload mid-write.
  // The losers stay in OPFS (files + thumbs) — the rejected state alone
  // hides their markers from the map, and the user can undo by un-rejecting
  // from the list panel. The losers release their letters; see
  // `resolveVariantFlags` for when the winner takes one over.
  const handleCompareResolve = useCallback(async (winnerId: string, loserIds: readonly string[]) => {
    track('variants_compared', { count: countBucket(loserIds.length + 1) })
    const now = new Date().toISOString()
    await persistMarkers((prev) => resolveVariantFlags(prev, winnerId, loserIds, now))
  }, [persistMarkers])

  // Marker callbacks passed to map.
  // IDs are prefixed per marker kind so the shared drag-state refs in MapProviderView
  // (dragStartLngLatRef, dragMovedPxRef) cannot collide between photo and ground markers.
  const handleMarkerAdd = useCallback((lng: number, lat: number) => {
    const id = `pm-${Math.random().toString(36).slice(2)}`
    persistMarkers(prev => [...prev, { id, lng, lat, name: '' }])
    reportMarkerAdded('photo')
    setActiveMarkerId(id)
  }, [persistMarkers, setActiveMarkerId])

  const handleMarkerDragEnd = useCallback((id: string, lng: number, lat: number) => {
    persistMarkers(prev => prev.map(m => m.id === id ? { ...m, lng, lat } : m))
  }, [persistMarkers])

  const handleMarkerNameChange = useCallback((id: string, name: string) => {
    persistMarkers(prev => prev.map(m => m.id === id ? { ...m, name: name.slice(0, 30) } : m))
  }, [persistMarkers])

  const handleMarkerDelete = useCallback((id: string) => {
    persistMarkers(prev => prev.filter(m => m.id !== id))
    closeFor(id)
  }, [persistMarkers, closeFor])

  const handleMarkerLabelChange = useCallback((id: string, label: PhotoLabel) => {
    const now = new Date().toISOString()
    persistMarkers(prev => assignLabel(prev, id, label, now))
  }, [persistMarkers])

  const handleMarkerLabelClear = useCallback((id: string) => {
    persistMarkers(prev => prev.map(m => m.id === id
      ? ({ ...m, label: undefined, labelUpdatedAt: new Date().toISOString() })
      : m,
    ))
  }, [persistMarkers])

  return {
    activeMarkerId,
    /** Open a point by its id, or close it with null. */
    handleMarkerClick: setActiveMarkerId,
    handleMarkerAdd,
    handleMarkerDragEnd,
    handleMarkerNameChange,
    handleMarkerDelete,
    handleMarkerLabelChange,
    handleMarkerLabelClear,
    handlePhotoIncludeTrack,
    handlePhotoIncludeTurning,
    handlePhotoSkip,
    handlePhotoReject,
    handlePhotoSetFlag,
    handleCompareResolve,
  }
}
