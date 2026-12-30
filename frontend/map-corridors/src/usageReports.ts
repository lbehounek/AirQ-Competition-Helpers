// Translates what Map Corridors knows into the values the statistics accept.
// The values themselves are closed unions in @airq/shared-usage: a file name, a
// waypoint name or a coordinate does not type-check there.

import { countBucket, track, trackOnce, type GroundSign, type UsageEvents } from '@airq/shared-usage'
import type { MapStyleId } from './config/mapProviders'
import type { ImportFailure } from './photoImport/types'
import type { RouteFailureReason } from './routeImport/prepareRoute'
import type { GroundMarker, GroundMarkerType, NoGpsPhoto, PhotoFlag, PhotoMarker } from '@airq/shared-route-core'

type RouteFormat = UsageEvents['route_imported']['format']
type RouteRefusal = UsageEvents['route_refused']['reason']

/** Kind of a route file, from its extension; the name goes no further. */
const routeFormat = (file: File): RouteFormat =>
  (['kml', 'gpx'] as const).find((ext) => file.name.toLowerCase().endsWith(`.${ext}`)) ?? 'other'

/** A route was loaded, with this many warnings about its course. */
export function reportRouteImported(file: File, warnings: number): void {
  track('route_imported', { format: routeFormat(file), warnings: countBucket(warnings) })
}

/** A route file was refused and the previous route kept. */
export function reportRouteRefused(file: File, reason: RouteFailureReason | 'storage'): void {
  const reasons: Record<RouteFailureReason | 'storage', RouteRefusal> = {
    read: 'read', app: 'app', damaged: 'damaged', noTrack: 'no_track', build: 'build', storage: 'storage',
  }
  track('route_refused', { format: routeFormat(file), reason: reasons[reason] })
}

/** Outcome of one photo import: what was added, and one event per reason for what was not. */
export function reportPhotoImport(result: {
  ok: readonly { exif: { capturedAt?: unknown } }[]
  failed: readonly ImportFailure[]
}): void {
  if (result.ok.length > 0) {
    track('map_photos_added', {
      count: countBucket(result.ok.length),
      without_gps: countBucket(result.ok.filter((p) => !p.exif.capturedAt).length),
    })
  }
  for (const reason of new Set(result.failed.map((f) => f.reason))) {
    track('map_photos_refused', {
      reason,
      count: countBucket(result.failed.filter((f) => f.reason === reason).length),
    })
  }
}

/** A photo got a category; clearing one is a correction, not a decision. */
export function reportPhotoFlagged(flag: PhotoFlag | null): void {
  if (!flag) return
  const flags: Record<PhotoFlag, UsageEvents['map_photo_flagged']['flag']> = {
    'pick-track': 'track', 'pick-turning': 'turning', reject: 'reject',
  }
  trackOnce('map_photo_flagged', { flag: flags[flag] })
}

/** The user chose a map style. */
export function reportMapStyle(id: MapStyleId): void {
  const styles: Record<MapStyleId, UsageEvents['map_style_changed']['style']> = {
    'mapy-basic': 'mapy_basic',
    'mapbox-streets': 'mapbox_streets',
    'esri-streets': 'esri_streets',
    'mapy-aerial': 'mapy_aerial',
    'mapbox-satellite': 'mapbox_satellite',
    'esri-satellite': 'esri_satellite',
  }
  track('map_style_changed', { style: styles[id] })
}

/** A photo point or a ground sign was placed by hand. */
export function reportMarkerAdded(kind: UsageEvents['marker_added']['kind']): void {
  trackOnce('marker_added', { kind })
}

/** A ground sign was set to a shape of the FAI list. */
export function reportGroundSign(type: GroundMarkerType): void {
  // Checked by the compiler: a shape missing from the statistics' list fails here.
  const sign: GroundSign = type.toLowerCase() as Lowercase<GroundMarkerType>
  trackOnce('ground_sign_changed', { sign })
}

/** An export ended. Cancelling a dialog is not a failure and is not reported. */
export function reportExport(kind: UsageEvents['map_exported']['kind'], result: 'ok' | 'failed'): void {
  track('map_exported', { kind, result })
}

/** The answer to "your work is not saved, leave anyway?". */
export function reportLeaveChoice(choice: UsageEvents['leave_unsaved_choice']['choice']): void {
  track('leave_unsaved_choice', { choice })
}

/** The answer to a stored map that could not be opened. */
export function reportLoadChoice(choice: UsageEvents['session_load_choice']['choice']): void {
  track('session_load_choice', { choice })
}

/** The user leaves the map; reports how much work was on it, in buckets. */
export function reportMapLeft(
  target: 'home' | 'editor',
  { markers, noGpsPhotos = [], groundMarkers = [] }: {
    markers: readonly PhotoMarker[]
    noGpsPhotos?: readonly NoGpsPhoto[]
    groundMarkers?: readonly GroundMarker[]
  },
): void {
  const contents = {
    photos: countBucket(markers.filter((m) => m.photoId).length + noGpsPhotos.length),
    picked: countBucket(markers.filter((m) => m.flag === 'pick-track' || m.flag === 'pick-turning').length),
    ground_signs: countBucket(groundMarkers.length),
  }
  if (target === 'editor') track('map_sent_to_editor', contents)
  else track('map_closed', contents)
}
