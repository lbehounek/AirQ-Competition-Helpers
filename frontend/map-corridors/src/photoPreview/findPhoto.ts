import {
  noGpsPhotoDisplayName, photoMarkerDisplayName, type NoGpsPhoto, type PhotoMarker,
} from '@airq/shared-route-core'

/** How a photo is called on the screen, wherever it is stored. */
export type PhotoDetails = {
  photoId: string
  /** The name given by the user, otherwise the name of the file. */
  filename: string
  originalFilename: string
  timestamp: string | undefined
}

/**
 * The details of a photo from its GPS marker, or from the list of photos without GPS.
 * Null when it is in neither (any more).
 */
export function findPhoto(
  photoId: string,
  markers: readonly PhotoMarker[],
  noGpsPhotos: readonly NoGpsPhoto[],
): PhotoDetails | null {
  const m = markers.find(mm => mm.photoId === photoId)
  if (m) {
    return {
      photoId,
      filename: photoMarkerDisplayName(m),
      originalFilename: m.name,
      timestamp: m.capturedAt?.timestamp,
    }
  }
  const ng = noGpsPhotos.find(p => p.photoId === photoId)
  if (ng) {
    return {
      photoId,
      filename: noGpsPhotoDisplayName(ng),
      originalFilename: ng.filename,
      timestamp: undefined,
    }
  }
  return null
}
