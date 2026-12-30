import type { NoGpsPhoto, PhotoMarker } from '@airq/shared-route-core'
import type { ImportedPhoto } from './types'

/**
 * What the session stores for freshly imported photos. Phase 4/6: photos WITH EXIF GPS
 * become PhotoMarkers and join the capture-dots layer (Phase 4). Photos WITHOUT
 * GPS get pushed to noGpsPhotos and surface in the bottom-left tray (Phase 6,
 * ADR-012); they receive a marker only once the user drags one onto the map.
 */
export function toSessionPhotos(photos: readonly ImportedPhoto[]): { markers: PhotoMarker[]; noGpsPhotos: NoGpsPhoto[] } {
  const markers = photos.flatMap((p): PhotoMarker[] => {
    const captured = p.exif.capturedAt
    if (!captured) return []
    return [{
      id: p.photoId,
      photoId: p.photoId,
      lng: captured.lng,
      lat: captured.lat,
      name: p.file.name,
      contentHash: p.contentHash,
      capturedAt: {
        lng: captured.lng,
        lat: captured.lat,
        ...(captured.altitude !== undefined ? { altitude: captured.altitude } : {}),
        ...(p.exif.timestamp ? { timestamp: p.exif.timestamp } : {}),
      },
    }]
  })
  const noGpsPhotos: NoGpsPhoto[] = photos.filter(p => !p.exif.capturedAt).map((p) => ({
    photoId: p.photoId,
    filename: p.file.name,
    contentHash: p.contentHash,
    ...(p.exif.timestamp ? { timestamp: p.exif.timestamp } : {}),
  }))
  return { markers, noGpsPhotos }
}
