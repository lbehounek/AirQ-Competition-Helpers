// Phase 8a of photo-map-culling — cross-app handoff writer.
// See ADR-005 (one-way map-picks.json) + ADR-019 (upsert/delete) +
// docs/photo-map-culling/implementation-plan.md Phase 8.
//
// Map-corridors writes its full picks snapshot to
// `competitions/{compId}/map-picks.json`. Photo-helper reads it
// (useMapPicksSync) to project picks into its candidate tray.
//
// Single writer; rapid calls coalesce on a 300ms debounce. Pagehide /
// pre-nav code paths call flushPendingMapPicks() to skip the wait. A write that
// failed stays owed until a later one succeeds, and `getMapPicksSaveState` lets
// the UI say so.
//
// Wire-format types live in @airq/shared-handoff — both writer and
// reader on both apps import from there, so a future field addition
// can't drift between them.

import type { StorageInterface, DirectoryHandle } from '@airq/shared-storage'
import {
  MAP_PICKS_FILENAME,
  isPickFlag,
  type MapPickEntry,
  type MapPicksFile,
} from '@airq/shared-handoff'
import {
  comparePhotoMarkers, type CorridorMatch, filedWaypointIndex, heldLabel, partitionPicksByRouteTP,
  type PhotoMarker, photoMarkerDisplayName, type RouteWaypoint, type SetKey, waypointLabels,
} from '@airq/shared-route-core'
import { createSerialQueue } from '../utils/serialQueue'

const FILENAME = MAP_PICKS_FILENAME
const DEBOUNCE_MS = 300

export type { MapPickEntry, MapPicksFile }

/**
 * Project a single PhotoMarker into a MapPickEntry. Pure helper —
 * exported for unit testing. Returns null for non-photo markers
 * (KML/click-placed have no photoId) so they don't leak into the
 * handoff file.
 */
export function buildMapPickEntry(marker: PhotoMarker): MapPickEntry | null {
  if (!marker.photoId) return null
  const flag: MapPickEntry['flag'] = marker.flag ?? 'neutral'
  const entry: MapPickEntry = {
    photoId: marker.photoId,
    // Send the custom name when set so Photo Helper's candidate tile shows
    // `TP1`, not the camera filename. Falls back to the original filename.
    filename: marker.displayName ?? marker.name,
    flag,
  }
  const label = heldLabel(marker)
  if (label) entry.label = label
  if (marker.labelUpdatedAt) entry.labelUpdatedAt = marker.labelUpdatedAt
  // GPS — emit `capturedAt` for photos that had EXIF GPS; `subjectAt`
  // only when the subject differs from the capture point (i.e., the
  // user dragged the pin). Saves a few bytes and makes downstream
  // diffs cleaner.
  const gps: NonNullable<MapPickEntry['gps']> = {}
  if (marker.capturedAt) {
    const captured: NonNullable<NonNullable<MapPickEntry['gps']>['capturedAt']> = {
      lng: marker.capturedAt.lng,
      lat: marker.capturedAt.lat,
    }
    if (marker.capturedAt.altitude !== undefined) captured.altitude = marker.capturedAt.altitude
    if (marker.capturedAt.timestamp) captured.timestamp = marker.capturedAt.timestamp
    gps.capturedAt = captured
  }
  const subjectMoved = !marker.capturedAt ||
    marker.lng !== marker.capturedAt.lng ||
    marker.lat !== marker.capturedAt.lat
  if (subjectMoved) {
    gps.subjectAt = { lng: marker.lng, lat: marker.lat }
  }
  if (gps.capturedAt || gps.subjectAt) entry.gps = gps
  return entry
}

/** What decides the sheet and the place of each pick. All three together, so that none can be forgotten. */
export type SetSplit = {
  /** The ordered waypoints of the route. */
  waypoints: readonly RouteWaypoint[]
  /** The turning point set 2 starts at; none means no split. */
  breakWaypointName: string | null | undefined
  /** The legs the answer sheet prints the photos with, by marker id. */
  trackMatchById: Readonly<Record<string, CorridorMatch | null>>
}

/**
 * Project an array of PhotoMarkers, skipping non-photo entries AND
 * non-pick flags. User feedback 2026-05-17 (Martin Hrivna) flagged the
 * UX mismatch: the footer button reads "Poslat do editoru (N)" with
 * N = picks.length, but the writer used to emit every marker regardless
 * of flag, so the editor received all photos. The fix aligns wire
 * behavior with the visible count — only photos the user has flagged
 * as `pick` are crossed over to photo-helper.
 *
 * Consequences:
 *  - Unpicking in map-corridors removes the entry from the file; the
 *    photo-helper `syncMapPicksOnce` cleanup pass then removes the
 *    candidate from the editor pool. "Unpick" becomes the natural
 *    "remove from editor" verb without needing an extra UI.
 *  - Reject / neutral flag state is preserved purely on the corridor
 *    side (PhotoMarker.flag) — the wire file is now a transport for
 *    PICKS only, not a general flag-state mirror.
 *
 * When `split` names a turning point of the route, an entry also carries `set` (`set1`/`set2`), so the
 * editor fills the matching sheet: a track photo by the leg the answer sheet
 * prints it with, a turning-point photo by the point its name
 * says. An entry without an answer carries no `set` and the editor fills it in its
 * normal order.
 *
 * A turning-point photo whose name says its point carries `point`, with or without a
 * split. Labels of these photos go by their place on the page, so the editor needs the
 * order of the route, and the alphabet is not it: `fp` comes before `sp`. `pointLabel` is
 * the label that point should get; the editor asks before a PDF that prints another one.
 *
 * Written through `scheduleWriteMarkers`.
 */
export function buildMapPicks(
  markers: readonly PhotoMarker[],
  split?: SetSplit,
): MapPickEntry[] {
  // The editor fills the sheets in the order of this file, so it also decides which
  // photos still fit: by filename, then EXIF time (`comparePhotoMarkers`). Turning points
  // among themselves by the point their name says, those that do not say it last.
  const waypointNames = (split?.waypoints ?? []).map(w => w.name)
  const labels = waypointLabels(waypointNames)
  const pointById = new Map(markers.flatMap(m => {
    const point = m.flag === 'pick-turning' ? filedWaypointIndex(photoMarkerDisplayName(m), waypointNames, split?.waypoints[0]?.laaWords) : null
    return point === null ? [] : [[m.id, point] as const]
  }))
  const pointOf = (m: PhotoMarker): number => pointById.get(m.id) ?? Number.MAX_SAFE_INTEGER
  const picks = markers.filter(m => m.photoId && isPickFlag(m.flag))
  const byName = [...picks].sort(comparePhotoMarkers)
  // `sort` is stable, so photos of one point stay by filename.
  const turning = byName.filter(m => m.flag === 'pick-turning').sort((a, b) => pointOf(a) - pointOf(b))
  const sorted = byName.map(m => (m.flag === 'pick-turning' ? turning.shift()! : m))

  // Set membership comes from the shared partition helper — the SAME source the
  // panel's set1│set2 divider reads — so the editor's file and what the user
  // sees in the panel can never disagree. No break / stale name / no route →
  // empty map → no `set` emitted, and the editor falls back to its default
  // set1→set2→tray fill.
  const setByPhotoId = split
    ? partitionPicksByRouteTP(markers, split.waypoints, split.breakWaypointName, split.trackMatchById)
    : new Map<string, SetKey>()

  const out: MapPickEntry[] = []
  for (const m of sorted) {
    const entry = buildMapPickEntry(m)
    if (!entry) continue
    const set = m.photoId ? setByPhotoId.get(m.photoId) : undefined
    if (set) entry.set = set
    const point = pointById.get(m.id)
    if (point !== undefined) {
      entry.point = point
      const label = labels[point]
      if (label) entry.pointLabel = label
    }
    out.push(entry)
  }
  return out
}

/** The part of the file about letters that `picks` cannot carry. */
export type LabelsOutsidePicks = Required<Pick<MapPicksFile, 'otherLabels' | 'markerLabels'>>

/**
 * Every letter in use on the map that is not in `picks`. The answer sheet has a
 * line for each, so the editor needs all of them.
 *
 * `otherLabels`: letters of photos that are not picks, photoId -> letter.
 * A photo can lie on a printed sheet and no longer be among the picks (neutral,
 * rejected or deleted on the map). The editor keeps it there, so it has to learn
 * what became of its letter; without this it kept printing one that already
 * belonged to another photo. A photo in neither list holds no letter.
 *
 * `markerLabels`: letters of markers without a photo. Organisers place such markers
 * and add the photos to the editor by hand, so the editor cannot know which photo
 * is meant, only that the letter is spoken for.
 */
export function buildLabelsOutsidePicks(markers: readonly PhotoMarker[]): LabelsOutsidePicks {
  const otherLabels: Record<string, string> = {}
  const markerLabels: string[] = []
  for (const m of markers) {
    const label = heldLabel(m)
    if (!label) continue
    if (!m.photoId) markerLabels.push(label)
    else if (!isPickFlag(m.flag)) otherLabels[m.photoId] = label
  }
  return { otherLabels, markerLabels }
}

// Module-level scheduler state. Per spec there's exactly one writer in
// the app (map-corridors). When the (storage, dir) pair changes mid-debounce
// (competition switch), the pending write is flushed FIRST so its bytes
// land in the correct directory before scheduling against the new one.
type OwedWrite = {
  storage: StorageInterface
  dir: DirectoryHandle
  picks: MapPickEntry[]
  outside: LabelsOutsidePicks | undefined
  /** Runs while the write is only debounced, i.e. not issued yet. */
  timer: ReturnType<typeof setTimeout> | null
  /** The issued write, until it settles. */
  writing: Promise<void> | null
}
/**
 * The newest picks that are not on disk yet. Cleared only by their SUCCESSFUL
 * write: when a failed one was dropped, "save again" had nothing to retry and
 * reported success while the editor kept opening with the old selection.
 */
let owed: OwedWrite | null = null

/**
 * Whether the picks are on disk:
 * - `stored`    nothing is owed
 * - `pending`   debounced or being written
 * - `failed`    the last attempt failed and none is running
 * - `retrying`  the last attempt failed, the next one is being written
 */
export type MapPicksSaveState = 'stored' | 'pending' | 'failed' | 'retrying'
let lastAttemptFailed = false
let saveState: MapPicksSaveState = 'stored'
const listeners = new Set<() => void>()

/** Recompute `saveState` after a change of the module state; tell subscribers. */
function publishSaveState(): void {
  const next: MapPicksSaveState = !owed
    ? 'stored'
    : lastAttemptFailed
      ? (owed.writing ? 'retrying' : 'failed')
      : 'pending'
  if (next === saveState) return
  saveState = next
  for (const listener of listeners) listener()
}

/** Current save state. A string, so it can be a `useSyncExternalStore` snapshot. */
export const getMapPicksSaveState = (): MapPicksSaveState => saveState

/** Call `listener` on every change of the save state; returns the unsubscribe. */
export function subscribeMapPicksSaveState(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// Serializes writes so two flushes can't interleave and produce a torn JSON —
// `StorageInterface.writeJSON` promises no ordering across overlapping calls
// (see the header of utils/serialQueue.ts for why).
//
// DEBOUNCE AND ORDERING ARE SEPARATE CONCERNS, deliberately kept apart:
//  - the debounce (below) decides WHEN a write is issued and collapses a burst
//    of `scheduleWriteMapPicks` calls into a single one — latest payload wins;
//  - this queue decides only in WHICH ORDER the writes that were actually
//    issued reach disk.
// They cannot be folded into one mechanism because two callers bypass the
// debounce entirely and still must not overlap: `flushPendingMapPicks`
// (pagehide / "Send to editor") and the flush-on-dir-change path in
// `scheduleWriteMapPicks`. `createSerialQueue` supplies the ordering half only
// — it does NOT debounce and does NOT coalesce, which is exactly the split we
// want here. It is the same primitive the session writer (hooks/useSerialQueue)
// and the photo-import queue use, so the "each caller gets its OWN outcome, a
// failed write never wedges the ones behind it" contract is stated and tested
// in one place (src/__tests__/serialQueue.test.ts) instead of three.
//
// `let`, not `const`, purely so `_resetMapPicksWriterForTests` can hand back a
// virgin chain between tests.
let writeQueue = createSerialQueue()

/**
 * Run the actual storage write. Returns a promise that resolves/rejects
 * for THIS specific write — callers (`flushPendingMapPicks`) can await
 * it to know whether THEIR bytes hit disk, independent of prior failures.
 */
function executeWrite(
  storage: StorageInterface,
  dir: DirectoryHandle,
  picks: MapPickEntry[],
  outside: LabelsOutsidePicks | undefined,
): Promise<void> {
  const file: MapPicksFile = {
    version: 1,
    // Stamped when the write is ISSUED, not when the queue gets to it: the
    // reader treats `updatedAt` as "the picks were this, as of then", and the
    // `picks` snapshot was taken now. Stamping inside the queued task would
    // date the file to whenever the disk caught up.
    updatedAt: new Date().toISOString(),
    picks,
    ...outside,
  }
  // Queued, so it starts only after any prior write has SETTLED (success OR
  // failure — one failure must not permanently break the chain). The returned
  // promise carries THIS write's outcome alone.
  return writeQueue(() => storage.writeJSON(dir, FILENAME, file))
}

/**
 * Issue the write of `entry` now, or join the one already running for it.
 * Resolves/rejects with the outcome of that write. A failure leaves the entry
 * owed, so the next flush tries it again.
 */
function writeOwed(entry: OwedWrite): Promise<void> {
  if (entry.writing) return entry.writing
  if (entry.timer) clearTimeout(entry.timer)
  entry.timer = null
  const settle = (failed: boolean) => {
    entry.writing = null
    // Superseded meanwhile: the outcome of the newer picks is the one that counts.
    if (owed !== entry) return
    if (!failed) owed = null
    lastAttemptFailed = failed
    publishSaveState()
  }
  // `settle` runs inside the returned promise, so whoever awaited it already
  // sees the new state.
  entry.writing = executeWrite(entry.storage, entry.dir, entry.picks, entry.outside).then(
    () => settle(false),
    (err: unknown) => { settle(true); throw err },
  )
  publishSaveState()
  return entry.writing
}

/**
 * Schedule a debounced write. Subsequent calls within 300ms replace
 * the pending data — the latest call wins. Useful for collapsing rapid
 * flag toggles into a single disk write.
 *
 * When the (storage, dir) pair differs from the pending one, the pending
 * write is flushed immediately so its bytes land in the correct directory
 * (covers the competition-switch race).
 *
 * `outside` comes from `buildLabelsOutsidePicks`. Left out, the file says nothing
 * about letters outside `picks` and the editor keeps what it knows.
 */
export function scheduleWriteMapPicks(
  storage: StorageInterface,
  dir: DirectoryHandle,
  picks: MapPickEntry[],
  outside?: LabelsOutsidePicks,
): void {
  const previous = owed
  const entry: OwedWrite = { storage, dir, picks, outside, timer: null, writing: null }
  entry.timer = setTimeout(() => {
    writeOwed(entry).catch((err: unknown) => {
      console.error('[mapPicks] debounced writeJSON failed:', err)
    })
  }, DEBOUNCE_MS)
  owed = entry
  if (previous?.timer) clearTimeout(previous.timer)
  if (previous && (previous.storage !== storage || previous.dir !== dir)) {
    // Flush the pending write to its ORIGINAL dir. A failure is only logged:
    // the save state describes the competition that is open now, and this must
    // not block the new schedule.
    lastAttemptFailed = false
    writeOwed(previous).catch((err: unknown) => {
      console.error('[mapPicks] flush-on-dir-change failed:', err)
    })
  }
  publishSaveState()
}

/** Schedule the whole file for the given photos: the picks, and the letters outside them. */
export function scheduleWriteMarkers(
  storage: StorageInterface,
  dir: DirectoryHandle,
  markers: readonly PhotoMarker[],
  split: SetSplit,
): void {
  scheduleWriteMapPicks(storage, dir, buildMapPicks(markers, split), buildLabelsOutsidePicks(markers))
}

/**
 * Write the owed picks immediately: debounced ones, and ones whose last write
 * failed. A write already running for them is awaited, not repeated.
 * Returns a Promise resolving when the write has settled, OR rejecting
 * if the underlying storage.writeJSON rejected — callers (Phase 9's
 * "Send to editor" handler) MUST catch this so the user sees a message
 * before the nav, otherwise a quota/permission failure silently navigates
 * the user to a stale handoff file.
 *
 * No-op (resolves) if there's nothing owed.
 */
export function flushPendingMapPicks(): Promise<void> {
  return owed ? writeOwed(owed) : Promise.resolve()
}

/**
 * Forget picks that were not written yet, because their competition was deleted
 * on the start page. Written now, they would put a file into its emptied folder.
 */
export function discardPendingMapPicks(): void {
  if (owed?.timer) clearTimeout(owed.timer)
  owed = null
  lastAttemptFailed = false
  publishSaveState()
}

/** Test-only — drains the module-level state between tests. */
export function _resetMapPicksWriterForTests(): void {
  discardPendingMapPicks()
  // A brand-new queue rather than a drain: a write the previous test left in
  // flight must not end up ordered AHEAD of the next test's writes.
  writeQueue = createSerialQueue()
}
