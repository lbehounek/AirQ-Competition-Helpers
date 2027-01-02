import { useCallback, useMemo } from 'react'
import { firstSignOf, type GroundMarker, type GroundMarkerType } from '@airq/shared-route-core'
import type { Discipline } from '@airq/shared-discipline'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import type { GroundMarkerCallbacks } from '../map/MapProviderView'
import type { WindowOf } from '../openWindow/useOpenWindow'
import { reportGroundSign, reportMarkerAdded } from '../usageReports'

/**
 * The ground markers with the edits of them, as the one prop the map takes.
 *
 * It is compared shallowly by the memo boundary of MapProviderView, so rebuilding it per
 * render would (a) defeat the memo outright and (b) re-attach the map canvas's
 * dragover/drop listeners on every App render — it is a dependency of MapProviderView's
 * DnD effect.
 */
export function useGroundMarkerProps(
  groundMarkers: readonly GroundMarker[],
  persistGroundMarkers: CorridorSessionStore['setGroundMarkers'],
  window: WindowOf,
  discipline: Discipline,
): GroundMarkerCallbacks {
  const { id: activeGroundMarkerId, show: setActiveGroundMarkerId, closeFor } = window

  const onGroundMarkerAdd = useCallback((lng: number, lat: number) => {
    const id = `gm-${Math.random().toString(36).slice(2)}`
    persistGroundMarkers(prev => [...prev, { id, lng, lat, type: firstSignOf(discipline) }])
    reportMarkerAdded('ground')
    setActiveGroundMarkerId(id)
  }, [persistGroundMarkers, setActiveGroundMarkerId, discipline])

  const onGroundMarkerDragEnd = useCallback((id: string, lng: number, lat: number) => {
    persistGroundMarkers(prev => prev.map(gm => gm.id === id ? { ...gm, lng, lat } : gm))
  }, [persistGroundMarkers])

  const onGroundMarkerTypeChange = useCallback((id: string, type: GroundMarkerType) => {
    persistGroundMarkers(prev => prev.map(gm => gm.id === id ? { ...gm, type } : gm))
    reportGroundSign(type)
  }, [persistGroundMarkers])

  const onGroundMarkerDelete = useCallback((id: string) => {
    persistGroundMarkers(prev => prev.filter(gm => gm.id !== id))
    closeFor(id)
  }, [persistGroundMarkers, closeFor])

  return useMemo(() => ({
    groundMarkers,
    discipline,
    activeGroundMarkerId,
    onGroundMarkerAdd,
    onGroundMarkerDragEnd,
    onGroundMarkerClick: setActiveGroundMarkerId,
    onGroundMarkerTypeChange,
    onGroundMarkerDelete,
  }), [groundMarkers, discipline, activeGroundMarkerId, setActiveGroundMarkerId, onGroundMarkerAdd, onGroundMarkerDragEnd, onGroundMarkerTypeChange, onGroundMarkerDelete])
}
