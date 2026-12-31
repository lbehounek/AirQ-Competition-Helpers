import { useCallback, useMemo, type RefObject } from 'react'
import type { NoGpsPhoto } from '@airq/shared-route-core'
import { noGpsPhotoDisplayName } from '@airq/shared-route-core'
import type { MapProviderViewHandle } from '../map/MapProviderView'
import type { WindowOf } from '../openWindow/useOpenWindow'

/** What is being put on the map with the crosshair. */
export type Placed = { kind: 'photo'; id: string; name: string } | { kind: 'point' } | { kind: 'sign' }

const PHOTO = 'photo:'

/** What the open "window" of placing says, null when that photo is no longer waiting for its place. */
export function placedOf(id: string | null, noGpsPhotos: readonly NoGpsPhoto[]): Placed | null {
  if (id === 'point' || id === 'sign') return { kind: id }
  const photo = id?.startsWith(PHOTO) ? noGpsPhotos.find(({ photoId }) => photoId === id.slice(PHOTO.length)) : undefined
  return photo ? { kind: 'photo', id: photo.photoId, name: noGpsPhotoDisplayName(photo) } : null
}

/**
 * Putting things on the map with a crosshair in its middle, the same way as the points of the
 * course while drawing. On a touch screen nothing can be dragged from the toolbar or from the
 * photos without GPS, and a tap did nothing at all (2026-12-31).
 */
export function usePlacing({ window, noGpsPhotos, mapRef, placePhoto, addPoint, addSign, openPhoto }: {
  window: WindowOf
  noGpsPhotos: readonly NoGpsPhoto[]
  mapRef: RefObject<MapProviderViewHandle | null>
  /** Resolves true when the photo is on the map. */
  placePhoto: (photoId: string, lng: number, lat: number) => Promise<boolean>
  /** These two open the window of the new thing themselves. */
  addPoint: (lng: number, lat: number) => void
  addSign: (lng: number, lat: number) => void
  openPhoto: (photoId: string) => void
}) {
  const { id, show } = window
  const placed = useMemo(() => placedOf(id, noGpsPhotos), [id, noGpsPhotos])

  const startPhoto = useCallback((photoId: string) => show(PHOTO + photoId), [show])
  const start = useCallback((kind: 'point' | 'sign') => show(kind), [show])
  const cancel = useCallback(() => show(null), [show])
  const place = useCallback(() => {
    const at = mapRef.current?.getCenter()
    if (!placed || !at) return
    // Closed first: another tap must not place it twice.
    show(null)
    if (placed.kind === 'point') return addPoint(at.lng, at.lat)
    if (placed.kind === 'sign') return addSign(at.lng, at.lat)
    // Its marker gets the id of the photo. The next thing to do is to say what it shows.
    void placePhoto(placed.id, at.lng, at.lat).then((isPlaced) => { if (isPlaced) openPhoto(placed.id) })
  }, [placed, mapRef, show, addPoint, addSign, placePhoto, openPhoto])

  return { placed, startPhoto, start, cancel, place }
}
