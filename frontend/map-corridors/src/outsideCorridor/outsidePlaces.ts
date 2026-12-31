import type { CourseChanges, GroundMarker, PhotoMarker, Placed } from '@airq/shared-route-core'
import type { Place } from '../map/bounds'

/** A photo or a sign that a change of the course has left outside the corridor, with where it was then. */
export type OutsidePlace = Placed & Place

/** One key for both kinds: a photo and a sign could have the same id. */
export const placeKey = ({ kind, id }: Placed): string => `${kind}:${id}`

/** The photos and signs by their keys. */
const placesByKey = (photos: readonly PhotoMarker[], signs: readonly GroundMarker[]) => new Map<string, PhotoMarker | GroundMarker>([
  ...photos.map((photo) => [placeKey({ kind: 'photo', id: photo.id }), photo] as const),
  ...signs.map((sign) => [placeKey({ kind: 'sign', id: sign.id }), sign] as const),
])

/** `outside` of a comparison with the places from the moment the course was changed. */
export function outsidePlaces(
  outside: CourseChanges['outside'], photos: readonly PhotoMarker[], signs: readonly GroundMarker[],
): OutsidePlace[] {
  const known = placesByKey(photos, signs)
  return outside.flatMap(({ kind, id }) => {
    const at = known.get(placeKey({ kind, id }))
    return at ? [{ kind, id, lng: at.lng, lat: at.lat }] : []
  })
}

/**
 * Those the user has not dealt with yet. One that he has moved, rejected or deleted since is
 * settled: it must not be shown as a problem any more.
 */
export function stillOutside(outside: readonly OutsidePlace[], photos: readonly PhotoMarker[], signs: readonly GroundMarker[]): OutsidePlace[] {
  const known = placesByKey(photos, signs)
  return outside.filter((place) => {
    const now = known.get(placeKey(place))
    return now !== undefined && now.lng === place.lng && now.lat === place.lat && !('flag' in now && now.flag === 'reject')
  })
}
