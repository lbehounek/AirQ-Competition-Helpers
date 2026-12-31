import { useCallback, useEffect, useState, type RefObject } from 'react'
import type { NoGpsPhoto, PhotoFlag } from '@airq/shared-route-core'
import type { AppMessage } from '../components/MessageSnackbar'
import { useI18n } from '../contexts/I18nContext'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import type { MapProviderViewHandle } from '../map/MapProviderView'
import type { WindowOf } from '../openWindow/useOpenWindow'
import { reportPhotoFlagged } from '../usageReports'
import { isProvisionalValid, type ProvisionalPlacement } from './provisionalPlacement'

/**
 * Placing photos without GPS on the map: dropped from the tray at once, or clicked in
 * the panel and then dragged as a provisional pin until the user picks a category.
 * `showMessage` has to be stable. `window` says whether the pin is the one thing open: when
 * the user opens something else, the pin goes away, and its photo is still without GPS.
 */
export function useProvisionalPlacement({ window, noGpsPhotos, placeNoGpsPhoto, mapRef, showMessage }: {
  window: WindowOf
  noGpsPhotos: readonly NoGpsPhoto[]
  placeNoGpsPhoto: CorridorSessionStore['placeNoGpsPhoto']
  mapRef: RefObject<MapProviderViewHandle | null>
  showMessage: (message: AppMessage) => void
}) {
  const { t } = useI18n()
  // Phase 14 — provisional placement of a no-GPS photo. Clicking a no-GPS row
  // drops a draggable pin at the map center; the photo stays in "Bez GPS"
  // until the user commits a category in the popup. `null` = no placement in
  // progress.
  const [placement, setProvisionalPlacement] = useState<ProvisionalPlacement | null>(null)
  const { id: openId, show } = window
  const provisionalPlacement = placement && placement.photoId === openId ? placement : null

  // Phase 6 — drop-from-tray handler. Atomic: a single persistSession
  // mutates BOTH markers and noGpsPhotos in one write, so a partial
  // failure can no longer leave the photo duplicated in both lists.
  // Resolves true when the photo is on the map.
  const handleNoGpsPhotoPlaced = useCallback(async (photoId: string, lng: number, lat: number): Promise<boolean> => {
    try {
      // Honor the boolean return: a `false` means the entry was no longer in
      // the tray (e.g. removed mid-drag), so NO marker was created. Without
      // this the photo silently vanishes from both the tray and the map with
      // no feedback — one of the "a photo didn't make it" paths (feedback
      // 2026-06-19). Mirrors the provisional-commit handler's placeFailed snack.
      const ok = await placeNoGpsPhoto(photoId, lng, lat)
      if (!ok) showMessage({ severity: 'error', text: t('photo.tray.placeFailed') })
      return ok
    } catch (err) {
      console.error('placeNoGpsPhoto failed:', err)
      showMessage({ severity: 'error', text: err instanceof Error ? err.message : String(err) })
      return false
    }
  }, [placeNoGpsPhoto, showMessage, t])

  // Phase 14 — start placing a no-GPS photo: drop a provisional pin at the
  // current map center. Nothing is committed; the photo stays in the tray /
  // "Bez GPS" group until the user picks a category in the provisional popup.
  const handleNoGpsPhotoClick = useCallback((photoId: string) => {
    const center = mapRef.current?.getCenter()
    if (!center) return
    const photo = noGpsPhotos.find(p => p.photoId === photoId)
    if (!photo) return
    // Re-clicking the row of an already-provisional photo must NOT reset the
    // pin — that would silently discard the location the user already dragged
    // it to. Keep the existing placement, also when another window was open
    // meanwhile; only a different photo starts fresh.
    setProvisionalPlacement(prev => (
      prev?.photoId === photoId
        ? prev
        : { photoId, filename: photo.displayName ?? photo.filename, lng: center.lng, lat: center.lat }
    ))
    show(photoId)
  }, [noGpsPhotos, mapRef, show])

  // Cancel a provisional placement if its photo leaves "Bez GPS" by another
  // path while the pin is still up (placed via the tray, or deleted) — without
  // this the orphan pin commits against a missing entry and shows a false
  // "placement failed" error.
  useEffect(() => {
    setProvisionalPlacement(prev => (isProvisionalValid(prev, noGpsPhotos) ? prev : null))
  }, [noGpsPhotos])

  const handleProvisionalDrag = useCallback((lng: number, lat: number) => {
    setProvisionalPlacement(prev => (prev ? { ...prev, lng, lat } : prev))
  }, [])

  const handleProvisionalCancel = useCallback(() => {
    setProvisionalPlacement(null)
    show(null)
  }, [show])

  // Commit the provisional placement at the dragged location with the chosen
  // category. Atomic via placeNoGpsPhoto (single persist write); on success the
  // photo leaves "Bez GPS" and becomes a marker.
  const handleProvisionalCommit = useCallback(async (flag: PhotoFlag | null) => {
    const p = provisionalPlacement
    if (!p) return
    handleProvisionalCancel()
    try {
      const ok = await placeNoGpsPhoto(p.photoId, p.lng, p.lat, flag)
      // Only now: a photo that was not placed has no category either.
      if (ok) reportPhotoFlagged(flag)
      else showMessage({ severity: 'error', text: t('photo.tray.placeFailed') })
    } catch (err) {
      console.error('provisional placeNoGpsPhoto failed:', err)
      showMessage({ severity: 'error', text: err instanceof Error ? err.message : String(err) })
    }
  }, [provisionalPlacement, handleProvisionalCancel, placeNoGpsPhoto, showMessage, t])

  return {
    provisionalPlacement,
    handleNoGpsPhotoPlaced,
    handleNoGpsPhotoClick,
    handleProvisionalDrag,
    handleProvisionalCancel,
    handleProvisionalCommit,
  }
}
