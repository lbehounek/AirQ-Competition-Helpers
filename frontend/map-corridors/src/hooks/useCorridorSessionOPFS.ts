import { isSameSheet, readSheet, withSheet } from '../mapSheet/stored'
import type { MapSheet } from '../mapSheet/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GeoJSON } from 'geojson'
import { isDiscipline, isUlClass, type Discipline, type UlClass } from '@airq/shared-discipline'
import type { CourseDrawing } from '@airq/shared-route-network'
import {
  type ComputedRoute, dropNoGpsPhotosWithMarkers, type GroundMarker, type NoGpsPhoto, noGpsPhotoDisplayName, type PhotoFlag,
  type PhotoMarker, photoMarkerDisplayName, sanitizeGroundMarkers, sanitizeNoGpsPhotos, sanitizePhotoMarkers,
} from '@airq/shared-route-core'
import { isWindowsApp } from '@airq/shared-platform'
import {
  deletePhotoThumb,
  initStorage,
  isStorageAvailable,
  loadOrCreateSessionId,
  type SafeReadStorage,
  type DirectoryHandle,
  type ReadJSONResult, wasCompetitionDeleted } from '@airq/shared-storage'
import { discardPendingMapPicks } from '../handoff/mapPicksWriter'
import { DAMAGED_MAP_SESSION_PREFIX } from '@airq/shared-handoff'
import { readEditorHolding, type EditorHoldingAnswer } from '../session/editorHolding'
import { drawingOfCourse, isBlankDrawing, isDraftOutdated, restoreDrawings, withDrawings } from './drawingFields'
import { useSerialQueue } from './useSerialQueue'

/**
 * Legacy two-value base style. New sessions use the richer `mapStyleId`
 * (see `config/mapProviders`). Kept on the session for migration only —
 * readers should prefer `mapStyleId`.
 */
type LegacyBaseStyle = 'streets' | 'satellite'

const LEGACY_BASE_STYLE_MAP: Record<LegacyBaseStyle, string> = {
  streets: 'mapbox-streets',
  satellite: 'mapbox-satellite',
}

function isLegacyBaseStyle(value: unknown): value is LegacyBaseStyle {
  return value === 'streets' || value === 'satellite'
}

/**
 * Resolve the `mapStyleId` for a persisted session record.
 *
 * Precedence:
 *   1. `mapStyleId` if present and a non-empty string (new-schema sessions)
 *   2. `baseStyle` if a recognised legacy value (old-schema sessions)
 *   3. `defaultId` (caller supplies, usually `defaultSession(id).mapStyleId`)
 *
 * Invalid or unknown values at any step are logged and fall through so the
 * user is visibly reset to the default rather than silently stuck on a
 * corrupted id. Exported for unit testing — the migration is the one code
 * path that can permanently corrupt persisted user state across upgrades.
 */
export function resolveMapStyleIdFromPersisted(record: unknown, defaultId: string): string {
  const asRec = (record && typeof record === 'object') ? record as Record<string, unknown> : {}

  const storedRaw = asRec.mapStyleId
  if (typeof storedRaw === 'string' && storedRaw.length > 0) {
    return storedRaw
  } else if (storedRaw !== undefined) {
    console.warn('[session] Persisted mapStyleId was not a non-empty string, ignoring:', storedRaw)
  }

  const legacyRaw = asRec.baseStyle
  if (isLegacyBaseStyle(legacyRaw)) {
    return LEGACY_BASE_STYLE_MAP[legacyRaw]
  } else if (legacyRaw !== undefined) {
    console.warn('[session] Unknown legacy baseStyle, resetting to default:', legacyRaw)
  }

  return defaultId
}

/**
 * Resolve `noGpsTrayOpen` for a persisted session. Defaults to `true` for
 * pre-feature sessions (no field present) so the no-GPS tray starts open
 * after the user upgrades — they see the new feature surface immediately.
 * Non-boolean values are logged and ignored. Exported for unit testing.
 */
export function resolveNoGpsTrayOpen(record: unknown, defaultValue: boolean): boolean {
  const asRec = (record && typeof record === 'object') ? record as Record<string, unknown> : {}
  const raw = asRec.noGpsTrayOpen
  if (typeof raw === 'boolean') return raw
  if (raw !== undefined) {
    console.warn('[session] Persisted noGpsTrayOpen was not a boolean, resetting to default:', raw)
  }
  return defaultValue
}

/**
 * Validate the persisted `setBreakWaypointName` from an untrusted session.json:
 * a non-empty string (a waypoint name) or `null`. A corrupt/hand-edited value of
 * the wrong type is logged and cleared, rather than riding through the `...existing`
 * spread into a field whose type claims `string | null`. Exported for unit testing.
 */
export function resolveSetBreakWaypointName(record: unknown): string | null {
  const asRec = (record && typeof record === 'object') ? record as Record<string, unknown> : {}
  const raw = asRec.setBreakWaypointName
  if (typeof raw === 'string' && raw.length > 0) return raw
  if (raw !== undefined && raw !== null) {
    console.warn('[session] Persisted setBreakWaypointName was not a non-empty string, clearing:', raw)
  }
  return null
}

/**
 * The two files the original KML text alternates between. A new route is written
 * to the one the STORED session does not point at, and becomes current only when
 * the session naming it is stored. One atomic session write therefore switches
 * the drawn route and its export base together; with a single file, a session
 * write that failed afterwards left the old route next to the new text
 * (LMC-08, SEC-N04).
 */
const ORIGINAL_KML_FILES = ['original-kml.json', 'original-kml-2.json'] as const
export type OriginalKmlFile = typeof ORIGINAL_KML_FILES[number]

/**
 * Validate the persisted `originalKmlFile`. It becomes a file name, so only the
 * two known names pass. `null` = the route has no KML original (a GPX);
 * `undefined` = written before the field existed, see `CorridorsSession`.
 */
export function resolveOriginalKmlFile(record: Record<string, unknown>): OriginalKmlFile | null | undefined {
  const raw = record.originalKmlFile
  return raw === null ? null : ORIGINAL_KML_FILES.find(name => name === raw)
}

/**
 * Outcome of storing a new route:
 * - `saved`     route and original text are stored
 * - `not-saved` the route is on the map, but storing the session failed. It stays
 *               owed and is retried, like any other edit.
 * - `rejected`  nothing changed, the previous route is still in place
 */
export type CommitRouteOutcome = 'saved' | 'not-saved' | 'rejected'

/** State of the session write queue, for the header indicator. */
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed'

/**
 * Why the stored session could not be opened. While this is set there is no
 * session and nothing writes to the competition.
 * - `damaged`     the file was read but its content is unusable. `copyFailed` is
 *                 set when the user chose to start over and the copy of it could
 *                 not be stored, so the file was left alone.
 * - `unavailable` the storage or the file could not be read; a retry may help
 * - `deleted`     the competition does not exist (any more)
 */
export type SessionLoadError =
  | { kind: 'damaged'; copyFailed: boolean }
  | { kind: 'unavailable' }
  | { kind: 'deleted' }

export type CorridorsSession = {
  id: string
  version: number
  createdAt: string
  updatedAt: string
  /**
   * One of the `MapStyleId` values from `config/mapProviders.ts`. We use a
   * plain `string` here to keep the session type free of a runtime import
   * and to tolerate unknown ids from older builds — resolution falls back
   * to the first available style if the id is unknown.
   */
  mapStyleId: string
  discipline: Discipline
  /**
   * Class of a competition of ultralights. The list of competitions decides about it; this
   * copy is for a list that has to be rebuilt (`useUltralightRecord`).
   */
  ulClass?: UlClass
  use1NmAfterSp: boolean
  // Persisted artifacts: the fields of `ComputedRoute`
  geojson: GeoJSON | null
  leftSegments: GeoJSON | null
  rightSegments: GeoJSON | null
  gates: GeoJSON | null
  points: GeoJSON | null
  exactPoints: GeoJSON | null
  /**
   * File holding the original KML text of the current route, `null` when it has
   * none (GPX). Absent in sessions written before this field existed: those use
   * `original-kml.json`.
   */
  originalKmlFile?: OriginalKmlFile | null
  // UI data
  markers: readonly PhotoMarker[]
  groundMarkers: readonly GroundMarker[]
  // Photos imported without EXIF GPS (Phase 6 of photo-map-culling,
  // ADR-012). Live here as candidate-pool entries until the user drags
  // one onto the map; on drop, an entry is removed and a PhotoMarker
  // is appended to `markers` with `flag: 'pick-track'` at the drop coord.
  noGpsPhotos: readonly NoGpsPhoto[]
  // Persisted UI state for the no-GPS photo tray (ADR-012). `true` = open,
  // `false` = collapsed. Defaults open on first run + after migration.
  noGpsTrayOpen: boolean
  /**
   * Name of the ROUTE turning point the user picked as the start of set 2 — the
   * set1↔set2 break (e.g. "TP4"; rally only, ignored by precision/single-set).
   * Picks whose position along the route is at/after this TP export
   * `set: 'set2'`, the rest `set: 'set1'`. Absent/`null` = no break → the editor
   * uses its default set1→set2→tray fill. Set from the panel's "Sheet 2 starts at"
   * selector. A stale name (route reloaded without that TP) is ignored
   * gracefully (partition yields no split).
   * See docs/photo-map-culling/set-split-suggestion-plan.md.
   */
  setBreakWaypointName?: string | null
  /** What the current course was drawn from. A course from a file has one only once rules were set for it (`isReadFromCourse`); see drawingFields.ts. */
  drawing?: CourseDrawing | null
  /** A drawing that is not applied yet, saved while the user draws. */
  drawingDraft?: CourseDrawing | null
  /** The sheet of paper laid on the map, to print that cut-out at true scale (mapSheet/). One for the competition, whatever course it has. */
  mapSheet?: MapSheet | null
}

/**
 * Pure transform behind the `renamePhoto` action. Extracted (like
 * `normalizeRename` in PhotoListPanel) so the find/no-op/branch rules can be
 * pinned without rendering the hook or mocking OPFS.
 *
 * Writes the user's label to `displayName` and NEVER overwrites the original
 * `name`/`filename` — that stays as the immutable sort key + identity. Walks
 * BOTH `markers[]` (GPS path) and `noGpsPhotos[]` (off-map tray) so a single
 * call handles either origin. Returns the next `{ markers, noGpsPhotos }`
 * arrays, or `null` for a no-op (caller then skips the persist + version bump).
 *
 * Behaviour:
 *  - empty after trim → null (treated as cancel; never clears via empty).
 *  - photoId in neither collection → null.
 *  - trimmed === the original filename → clears `displayName` (back to
 *    original). This is redundant-state avoidance, not an advertised UI: it
 *    stops a "TP1 (TP1)"-style duplicate and lets a user revert by re-typing
 *    the original. No new control is added.
 *  - otherwise set `displayName = trimmed`.
 *  - if the resulting `displayName` equals the current one → null (no write).
 *
 * Trusts the caller to have done UI-level validation (`normalizeRename`) but
 * re-applies trim + the no-op guards as a belt-and-suspenders layer.
 */
export function computeRenamedPhoto(
  session: Pick<CorridorsSession, 'markers' | 'noGpsPhotos'>,
  photoId: string,
  newName: string,
): { markers: readonly PhotoMarker[]; noGpsPhotos: readonly NoGpsPhoto[] } | null {
  const trimmed = newName.trim()
  if (trimmed.length === 0) return null
  const markers = session.markers
  const noGpsPhotos = session.noGpsPhotos || []
  const markerIdx = markers.findIndex(m => m.photoId === photoId)
  const noGpsIdx = noGpsPhotos.findIndex(p => p.photoId === photoId)
  if (markerIdx === -1 && noGpsIdx === -1) return null

  // Original filename + current custom name for whichever collection holds it.
  const original = markerIdx !== -1 ? markers[markerIdx].name : noGpsPhotos[noGpsIdx].filename
  const currentDisplay = markerIdx !== -1 ? markers[markerIdx].displayName : noGpsPhotos[noGpsIdx].displayName
  // Re-typing the original filename clears the custom name rather than storing
  // a redundant `displayName === name`.
  const nextDisplayName = trimmed === original ? undefined : trimmed
  if (nextDisplayName === currentDisplay) return null // nothing actually changes

  const nextMarkers = markerIdx === -1
    ? markers
    : markers.map((m, i) => (i === markerIdx ? { ...m, displayName: nextDisplayName } : m))
  const nextNoGps = noGpsIdx === -1
    ? noGpsPhotos
    : noGpsPhotos.map((p, i) => (i === noGpsIdx ? { ...p, displayName: nextDisplayName } : p))
  return { markers: nextMarkers, noGpsPhotos: nextNoGps }
}

/**
 * New names for several photos: the name each one is expected to have, and the one it gets.
 * Names as the user sees them, so the camera file name for a photo nobody renamed.
 */
export type PhotoRenames = Readonly<Record<string, { readonly from: string; readonly to: string }>>

/**
 * Pure transform behind the renaming that goes with a changed course ("tp4" is "tp5" now).
 * A photo is renamed only while its name still equals `from`: one that was deleted or renamed
 * since the user agreed stays as it is. Each photo is looked up by its id, so names that
 * change places among photos do not get in each other's way.
 *
 * `applied` holds what was really renamed; only that may be taken back later. Otherwise a
 * photo the user himself had called "tp5" would become "tp4" by an undo (`reverseRenames`).
 */
export function applyPhotoRenames(
  session: Pick<CorridorsSession, 'markers' | 'noGpsPhotos'>,
  renames: PhotoRenames,
): { markers: readonly PhotoMarker[]; noGpsPhotos: readonly NoGpsPhoto[]; applied: PhotoRenames } {
  let photos = { markers: session.markers, noGpsPhotos: session.noGpsPhotos || [] }
  const nameOf = (photoId: string): string | undefined => {
    const marker = photos.markers.find(m => m.photoId === photoId)
    if (marker) return photoMarkerDisplayName(marker)
    const waiting = photos.noGpsPhotos.find(p => p.photoId === photoId)
    return waiting && noGpsPhotoDisplayName(waiting)
  }
  const applied = Object.entries(renames).flatMap(([photoId, { from, to }]) => {
    const renamed = nameOf(photoId) === from ? computeRenamedPhoto(photos, photoId, to) : null
    if (!renamed) return []
    photos = renamed
    // Not `to` itself, which may have been trimmed: the way back compares with this one.
    return [[photoId, { from, to: nameOf(photoId) ?? to }] as const]
  })
  return { ...photos, applied: Object.fromEntries(applied) }
}

/** The patch that takes `applied` back. */
export const reverseRenames = (applied: PhotoRenames): PhotoRenames =>
  Object.fromEntries(Object.entries(applied).map(([photoId, { from, to }]) => [photoId, { from: to, to: from }]))

/** What is stored together with a new course, in the same write; see `commitRoute`. */
export interface RouteExtras {
  /**
   * What the course was drawn from. Stored with the checksum of the new course. Left out or
   * null for a course that was not drawn: the drawing of the replaced one never stays.
   */
  drawing?: CourseDrawing | null
  /**
   * The draft from now on, null for none. Only while it still is `from`, the very object: a
   * step the user made meanwhile is stored as another one, and that one stays. Left out, the
   * stored draft stays as well.
   */
  draft?: { readonly from: CourseDrawing | null; readonly to: CourseDrawing | null }
  /**
   * Another start of set 2. Like the names, only while it still is `from`: the user may
   * have chosen another one meanwhile.
   */
  split?: { readonly from: string | null; readonly to: string | null }
  renames?: PhotoRenames
  /** Called once with the photos that were really renamed, for `reverseRenames`. Not for `rejected`. */
  onRenamed?: (applied: PhotoRenames) => void
}

/**
 * Everything that a new course replaces, to be able to go back (`getRouteSnapshot`). The
 * photos are not in it on purpose: what the user does with them meanwhile has to stay.
 */
export interface RouteSnapshot {
  route: ComputedRoute
  originalKml: string | null
  /** The course has a KML that cannot be read. After going back it counts as one without. */
  originalKmlLost: boolean
  drawing: CourseDrawing | null
  draft: CourseDrawing | null
  setBreakWaypointName: string | null
}

/**
 * Collect every SHA-1 content hash this session already owns — placed markers
 * PLUS no-GPS tray entries — as the `existingContentHashes` set that
 * `importPhotosToStorage` consumes for ADR-020 re-import dedup.
 *
 * Pure and exported so the union rule can be pinned without rendering the hook
 * (same reasoning as `computeRenamedPhoto` above). Entries written before
 * ADR-020 carry no `contentHash`; they are skipped rather than contributing an
 * `undefined` member, which would otherwise make every hash-less photo look
 * like a duplicate of every other hash-less photo.
 *
 * Returns a FRESH set on every call by design: the caller must snapshot at the
 * moment the import actually runs, never at render time — see
 * `getExistingContentHashes`.
 */
export function collectContentHashes(
  session: Pick<CorridorsSession, 'markers' | 'noGpsPhotos'> | null,
): ReadonlySet<string> {
  const hashes = new Set<string>()
  if (!session) return hashes
  for (const m of session.markers ?? []) if (m.contentHash) hashes.add(m.contentHash)
  for (const p of session.noGpsPhotos ?? []) if (p.contentHash) hashes.add(p.contentHash)
  return hashes
}

/** Turn a stored session record into a usable session, dropping malformed parts. */
function restoreSession(id: string, asRec: Record<string, unknown>): CorridorsSession {
  // Validate untrusted persisted data before it flows into render paths
  // (dangerouslySetInnerHTML lookup, map.project, KML export). A malformed
  // marker — wrong type, out-of-range coords, missing id — is dropped with
  // a console warning instead of crashing the map view.
  const rawGm = asRec.groundMarkers
  const rawPm = asRec.markers
  const cleanGm = sanitizeGroundMarkers(rawGm)
  const cleanPm = sanitizePhotoMarkers(rawPm)
  const rawNoGps = asRec.noGpsPhotos
  // Runs after sanitizePhotoMarkers on purpose — see
  // dropNoGpsPhotosWithMarkers. A photo can be on the map or in the
  // tray, never both; if a session ever carries both, the ghost tray
  // row is otherwise permanent and double-counts in the badge.
  const sanitizedNoGps = sanitizeNoGpsPhotos(rawNoGps)
  const cleanNoGps = dropNoGpsPhotosWithMarkers(sanitizedNoGps, cleanPm)
  if (cleanNoGps.length !== sanitizedNoGps.length) {
    console.warn(
      `[session] Dropped ${sanitizedNoGps.length - cleanNoGps.length} no-GPS entr(ies) that are already placed as photo markers`,
    )
  }
  if (Array.isArray(rawGm) && cleanGm.length !== rawGm.length) {
    console.warn(`[session] Dropped ${rawGm.length - cleanGm.length} invalid ground marker(s) from persisted session`)
  } else if (rawGm !== undefined && !Array.isArray(rawGm)) {
    console.warn('[session] Persisted groundMarkers was not an array, resetting', rawGm)
  }
  if (Array.isArray(rawPm) && cleanPm.length !== rawPm.length) {
    console.warn(`[session] Dropped ${rawPm.length - cleanPm.length} invalid photo marker(s) from persisted session`)
  } else if (rawPm !== undefined && !Array.isArray(rawPm)) {
    console.warn('[session] Persisted markers was not an array, resetting', rawPm)
  }
  // Migrate old `baseStyle: 'streets'|'satellite'` sessions to the
  // new `mapStyleId` field so users don't lose their current pick.
  // Logic extracted to `resolveMapStyleIdFromPersisted` for unit tests.
  const mapStyleId = resolveMapStyleIdFromPersisted(asRec, defaultSession(id).mapStyleId)
  const noGpsTrayOpen = resolveNoGpsTrayOpen(asRec, defaultSession(id).noGpsTrayOpen)
  // The sheet as it was stored is left out first: one that cannot be used must not come back with the spread.
  // The same for the class of ultralights: only a value this version knows is kept.
  const { mapSheet: storedSheet, ulClass, ...known } = asRec
  return withDrawings({
    ...defaultSession(id),
    ...(known as Partial<CorridorsSession>),
    ...(isUlClass(ulClass) ? { ulClass } : {}),
    mapStyleId,
    // A later version may store a discipline this one has no rules for, and asking for them stops the map.
    discipline: isDiscipline(asRec.discipline) ? asRec.discipline : 'rally',
    markers: cleanPm,
    groundMarkers: cleanGm,
    noGpsPhotos: cleanNoGps,
    noGpsTrayOpen,
    setBreakWaypointName: resolveSetBreakWaypointName(asRec),
    originalKmlFile: resolveOriginalKmlFile(asRec),
    ...withSheet(readSheet(storedSheet)),
  }, restoreDrawings(asRec))
}

/** Is `value` something a session can be restored from? */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The raw text of a session file whose content is unusable, or null when it is
 * fine or not there. Valid JSON that is no object (a stored `null`, for example)
 * counts as damaged too: treating it as "no session" is what overwrote it.
 */
function damagedSessionText(read: ReadJSONResult<unknown>): string | null {
  if (read.status === 'unreadable') return read.reason === 'parse' ? read.text : null
  return read.status === 'ok' && !isRecord(read.data) ? JSON.stringify(read.data) : null
}

/** Name for the copy of a damaged session, e.g. `session.damaged-2026-12-23T10-00-00-000Z.json`. */
const damagedCopyName = (now: Date): string =>
  `${DAMAGED_MAP_SESSION_PREFIX}${now.toISOString().replace(/[:.]/g, '-')}.json`

/**
 * Can this environment keep data at all? Tells "the storage failed just now"
 * (retry) from "this browser has no writable storage" (work in memory only).
 */
const canStoreHere = (): boolean =>
  isWindowsApp() ||
  (typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype)

const defaultSession = (id: string): CorridorsSession => ({
  id,
  version: 1,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  // The map with the most Czech names. Without its key another one is drawn, and this
  // stays stored (`useMapStyle`).
  mapStyleId: 'mapy-basic',
  discipline: 'rally',
  use1NmAfterSp: false,
  geojson: null,
  leftSegments: null,
  rightSegments: null,
  gates: null,
  points: null,
  exactPoints: null,
  // Not left out: absent means "written by an older version", which has a KML.
  originalKmlFile: null,
  markers: [],
  groundMarkers: [],
  noGpsPhotos: [],
  noGpsTrayOpen: true,
  setBreakWaypointName: null,
})

export function useCorridorSessionOPFS(competitionId?: string | null) {
  const [session, setSession] = useState<CorridorsSession | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<SessionLoadError | null>(null)
  // True from mount, and again from a retry click until its outcome is known.
  const [isLoading, setIsLoading] = useState(true)
  // Bumped to run the load effect again; see `retryLoad`.
  const [loadAttempt, setLoadAttempt] = useState(0)
  // The user's consent to replace a damaged session. Consumed by the very next
  // load, so it can never apply to another file.
  const discardDamagedRef = useRef(false)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  // Whether the LATEST attempt failed. Kept apart from `saveStatus` so the error
  // stays on screen while a retry is running, instead of flickering.
  const [saveFailed, setSaveFailed] = useState(false)
  const writesInFlightRef = useRef(0)
  const [storageAvailable, setStorageAvailable] = useState<boolean | null>(null)

  const storageRef = useRef<SafeReadStorage | null>(null)
  // State mirror of `storageRef` for consumers that render from it.
  const [storage, setStorage] = useState<SafeReadStorage | null>(null)
  const sessionDirRef = useRef<DirectoryHandle | null>(null)
  // Mirror of `session` for stable setters. Closure-over-`session` would
  // freeze the value seen by `setMarkers` etc. at the render where the
  // setter was created, so a stale setter captured by a long-lived effect
  // (e.g. on visibilitychange) would overwrite the live
  // session with the captured one and silently drop intermediate edits.
  const sessionRef = useRef<CorridorsSession | null>(null)
  useEffect(() => { sessionRef.current = session }, [session])
  // One serial write queue per hook instance. `persistSession` updates memory
  // synchronously and then hands the disk write to this queue, so session.json
  // is written in the order the callers ISSUED their writes rather than in
  // whatever order the storage backend happens to finish them.
  //
  // Why that matters: writeJSON offers no ordering guarantee (see
  // useSerialQueue for the per-backend detail). If an older write lands last,
  // the FILE rolls backwards while `sessionRef` stays correct — a divergence
  // that only surfaces on the next reload, i.e. the worst kind to debug. It is
  // reachable today with no exotic timing: the marker-name field persists the
  // whole session on EVERY keystroke (`onMarkerNameChange` of MapProviderView,
  // handled in markers/useMarkerEdits.ts), so typing "TP1" issues three
  // overlapping writes and the file can settle on "TP".
  //
  // Scope is per hook INSTANCE — not per file, not per directory — because
  // this hook is the only writer of `corridors/session.json`: the desktop main
  // process deliberately never pre-creates it (desktop/lib/competitionLibrary.js) and no
  // other renderer module writes that name. Both of the hook's write sites
  // (the first-run `fresh` write during init and every `persistSession`) share
  // the chain, so a competition switch also drains the old competition's
  // writes before the new one's land. The original KML text stays OFF the queue:
  // `commitRoute` awaits it before it enqueues the session that points at it, and
  // chaining it would let a slow KML write delay unrelated session writes.
  const enqueueSessionWrite = useSerialQueue()
  // Live-ness flag for writes that settle after the component is gone — a
  // queued write can outlive the unmount by design (we still want its bytes on
  // disk), and setting state on a dead tree is at best a no-op. Armed in the
  // effect BODY rather than at declaration so React 19 StrictMode's
  // mount -> unmount -> remount cycle re-arms it; with only a cleanup, the
  // second mount would run with `false` forever and write failures would
  // silently stop reaching the error banner.
  const isMountedRef = useRef(true)
  useEffect(() => {
    isMountedRef.current = true
    return () => { isMountedRef.current = false }
  }, [])
  // Latest session still owed to disk. The queue guarantees ORDER; this
  // collapses the redundant middle of a burst. Every write carries a complete
  // snapshot, so when three keystrokes queue three writes, the first task can
  // simply write the newest payload and the other two have nothing left to do
  // — one write instead of three, each of which would otherwise serialize a
  // whole session (geojson, corridors, gates, points included).
  const pendingWriteRef = useRef<{ dir: DirectoryHandle; session: CorridorsSession } | null>(null)
  // `originalKmlFile` of the session that is ON DISK, which can differ from the
  // one in memory after a failed save. Decides which file a new KML may replace.
  const storedKmlFileRef = useRef<OriginalKmlFile | null | undefined>(undefined)
  // Photos directory for the active competition. Resolved alongside the
  // corridors session dir during init when `competitionId` is provided —
  // otherwise null. Phase 3 of photo-map-culling uses it as the write
  // target for imported photo bytes + thumbnails (see ADR-005 storage
  // layout: `competitions/{compId}/photos/`).
  const [photosDir, setPhotosDir] = useState<DirectoryHandle | null>(null)
  // Ref mirror so `removePhoto` (and any future cleanup action) can do
  // best-effort storage IO without re-binding the callback on every
  // photosDir change — same pattern as storageRef / sessionDirRef.
  const photosDirRef = useRef<DirectoryHandle | null>(null)
  useEffect(() => { photosDirRef.current = photosDir }, [photosDir])
  // Parent of corridors/ and photos/. Where map-picks.json lands
  // (Phase 8 cross-app handoff). Null in the legacy flat-session path.
  const [competitionDir, setCompetitionDir] = useState<DirectoryHandle | null>(null)
  const competitionDirRef = useRef<DirectoryHandle | null>(null)
  useEffect(() => { competitionDirRef.current = competitionDir }, [competitionDir])

  // Where the open competition lives, for the check below.
  const locationRef = useRef<{ root: DirectoryHandle; competitionId: string } | null>(null)
  /**
   * Close the map when its competition was deleted on the start page meanwhile.
   * Called when the user returns to the page and after a failed write: a map left
   * open would go on writing into the emptied folder (2026-12-28).
   */
  const closeIfDeleted = useCallback(async (): Promise<void> => {
    const storage = storageRef.current
    const location = locationRef.current
    if (!storage || !location) return
    if (!(await wasCompetitionDeleted(storage, location.root, location.competitionId))) return
    // Another competition, or a new attempt, was opened during the check.
    if (locationRef.current !== location || !isMountedRef.current) return
    // The write targets first, as in the load effect: nothing may write any more.
    sessionRef.current = null
    storageRef.current = null
    sessionDirRef.current = null
    locationRef.current = null
    pendingWriteRef.current = null
    // Here and not in an effect: whoever waits for this check may write next.
    discardPendingMapPicks()
    setSession(null)
    setPhotosDir(null)
    setCompetitionDir(null)
    setSaveFailed(false)
    setSaveStatus('idle')
    setLoadError({ kind: 'deleted' })
    setIsLoading(false)
  }, [])

  /**
   * Queue one session write and report it in `saveStatus` / `saveFailed`.
   * Resolves with whether `next` (or something newer) reached the storage. Never
   * rejects: most callers are fire-and-forget event handlers, and the visible
   * status is what tells the user.
   */
  const writeSession = useCallback(async (
    storage: SafeReadStorage,
    dir: DirectoryHandle,
    next: CorridorsSession,
  ): Promise<boolean> => {
    // Publish the payload BEFORE enqueueing, so a task already waiting in
    // line picks up this newer snapshot rather than writing a stale one.
    //
    // Tagged with the directory it belongs to. The queue lives on the HOOK
    // INSTANCE, so it spans a competition switch, while `dir` is captured per
    // call — an untagged payload let a task enqueued for competition A read a
    // payload published by competition B and write it into A's file, then
    // clear the ref so B's own task found nothing owed and skipped. That is
    // cross-competition corruption plus a lost write, which is exactly what
    // the `sessionRef.current = null` guard above prevents on the other side.
    pendingWriteRef.current = { dir, session: next }
    writesInFlightRef.current += 1
    setSaveStatus('saving')
    let saved = false
    try {
      // Awaiting the queue now also waits for writes queued BEFORE ours. The
      // UI never pays for that — the state update above already happened;
      // only callers that explicitly await the persist do, and they are the
      // ones that care that the bytes are down (import, KML load, export).
      // A prior write that FAILED does not block ours: the queue continues
      // past rejections and hands each caller only its own outcome.
      //
      // Every caller still enqueues a task, even though earlier tasks may
      // have already written its payload. That is deliberate: it preserves
      // "when my await resolves, the file is at least as fresh as what I
      // asked for", which the import and export flushes depend on. Skipping
      // the enqueue when a write was already pending would return before the
      // bytes were down.
      await enqueueSessionWrite(async () => {
        const pending = pendingWriteRef.current
        if (pending && pending.dir !== dir) {
          // A newer payload is owed to a DIFFERENT competition. Ours is still
          // owed to this one, so write our own snapshot and leave theirs
          // untouched — consuming it here would both corrupt our file and
          // swallow their write.
          await storage.writeJSON(dir, 'session.json', next)
          return
        }
        // Already written by an earlier task in this burst — nothing owed.
        if (!pending) return
        await storage.writeJSON(dir, 'session.json', pending.session)
        if (sessionDirRef.current === dir) storedKmlFileRef.current = pending.session.originalKmlFile
        // Cleared only on SUCCESS, so a failed write leaves the payload owed
        // and the next queued task retries it instead of silently dropping
        // it. The identity check keeps a retry from discarding a NEWER
        // payload published while this write was in flight.
        if (pendingWriteRef.current === pending) pendingWriteRef.current = null
      })
      saved = true
    } catch (e) {
      console.error('Failed to persist corridors session', e)
    }
    writesInFlightRef.current -= 1
    // A queued write can settle after this component is gone (window close). The
    // console error is still worth emitting; the React state update is not.
    if (isMountedRef.current) {
      setSaveFailed(!saved)
      // While newer writes are queued the state is still "saving".
      if (writesInFlightRef.current === 0) setSaveStatus(saved ? 'saved' : 'failed')
    }
    if (!saved) await closeIfDeleted()
    return saved
  }, [closeIfDeleted, enqueueSessionWrite])

  useEffect(() => {
    // Drop the live session BEFORE anything awaits. Partway through this effect
    // `sessionDirRef.current` is repointed at the NEW competition's directory,
    // but `sessionRef.current` still holds the PREVIOUS competition's session —
    // so a setter firing in that window read the old competition's data and
    // wrote it into the new competition's file. Every setter (and
    // `getExistingContentHashes`) early-returns on a null ref, so clearing it
    // here turns that window into a no-op instead of cross-contamination.
    //
    // Synchronously, not inside the async IIFE: an `await` before this line
    // would leave exactly the gap it exists to close.
    //
    // The trade is that an edit issued mid-switch is dropped rather than
    // written. That is the right way round — the user is navigating away from
    // that competition, and silently corrupting the one they are opening is
    // far worse than losing a keystroke on the one they are leaving.
    sessionRef.current = null
    // Same for the write targets: until this load has succeeded, nothing may be
    // written to the competition.
    storageRef.current = null
    sessionDirRef.current = null
    locationRef.current = null
    const discardDamaged = discardDamagedRef.current
    discardDamagedRef.current = false
    // Set when a newer load (a retry, another competition) has taken over, so a
    // slow older one cannot publish its result on top.
    let cancelled = false

    /** Report that there is no session to work with. Nothing has been written. */
    const failLoad = (reason: SessionLoadError) => {
      setSession(null)
      setPhotosDir(null)
      setCompetitionDir(null)
      setLoadError(reason)
      setIsLoading(false)
    }

    ;(async () => {
      setStorageAvailable(null)

      const ok = await isStorageAvailable()
      if (cancelled) return

      if (!ok) {
        // A stored competition was opened and its storage did not answer. An
        // empty map here would look like lost data, so this is an error with a
        // retry, not the in-memory mode of a browser without storage.
        if (competitionId && canStoreHere()) {
          console.error('Corridors storage is not available')
          failLoad({ kind: 'unavailable' })
          return
        }
        const id = competitionId ? `corridors-${competitionId}` : loadOrCreateSessionId()
        setStorageAvailable(false)
        setSessionId(id)
        setSession(defaultSession(id))
        setIsLoading(false)
        return
      }
      setStorageAvailable(true)

      try {
        const storage = await initStorage()
        const handles = await storage.init()

        let corridorsDir: DirectoryHandle
        let id: string
        let resolvedPhotosDir: DirectoryHandle | null = null
        let resolvedCompetitionDir: DirectoryHandle | null = null

        if (competitionId) {
          // Scope under competitions/{competitionId}/{corridors,photos}/
          id = `corridors-${competitionId}`
          // Before anything is created: an old bookmark or the Back button would
          // otherwise make a folder and a file for a deleted competition.
          if (await wasCompetitionDeleted(storage, handles.root, competitionId)) {
            if (!cancelled) failLoad({ kind: 'deleted' })
            return
          }
          const competitionsDir = await storage.getDirectoryHandle(handles.root, 'competitions', { create: true })
          const compDir = await storage.getDirectoryHandle(competitionsDir, competitionId, { create: true })
          corridorsDir = await storage.getDirectoryHandle(compDir, 'corridors', { create: true })
          const photos = await storage.getDirectoryHandle(compDir, 'photos', { create: true })
          resolvedPhotosDir = photos
          resolvedCompetitionDir = compDir
        } else {
          // Legacy flat session
          id = loadOrCreateSessionId()
          const sessionsDir = await storage.getDirectoryHandle(handles.root, 'sessions', { create: true })
          corridorsDir = await storage.getDirectoryHandle(sessionsDir, id, { create: true })
        }

        // THE RULE (STO-01, LMC-07, SEC-02): a new session is created only when
        // the file is CONFIRMED missing. "Could not be read" used to look the
        // same and replaced the user's work with an empty session.
        const read = await storage.readJSONResult<unknown>(corridorsDir, 'session.json')
        if (cancelled) return
        if (read.status === 'unreadable' && read.reason === 'io') throw new Error(read.message)

        const damagedText = damagedSessionText(read)
        if (damagedText !== null) {
          if (!discardDamaged) {
            console.error('The corridors session is damaged and was left untouched')
            failLoad({ kind: 'damaged', copyFailed: false })
            return
          }
          try {
            await storage.writeJSON(corridorsDir, damagedCopyName(new Date()), damagedText)
          } catch (e) {
            // Not best effort: without the copy the original must stay.
            console.error('Failed to keep a copy of the damaged session', e)
            if (!cancelled) failLoad({ kind: 'damaged', copyFailed: true })
            return
          }
          if (cancelled) return
        }

        storageRef.current = storage
        sessionDirRef.current = corridorsDir
        locationRef.current = competitionId ? { root: handles.root, competitionId } : null
        setStorage(storage)
        setSessionId(id)

        const stored = read.status === 'ok' && isRecord(read.data) ? read.data : null
        const loaded = stored ? restoreSession(id, stored) : defaultSession(id)
        if (stored) {
          storedKmlFileRef.current = loaded.originalKmlFile
        } else {
          // Through the SAME queue as persistSession, so "every session.json
          // write from this hook is ordered" is an invariant rather than a
          // property of one code path. A failure is reported like any other
          // failed save; the user can still work and retry.
          await writeSession(storage, corridorsDir, loaded)
          // The second: closed as deleted, because that write failed.
          if (cancelled || sessionDirRef.current !== corridorsDir) return
        }
        sessionRef.current = loaded
        setSession(loaded)
        // Publish the per-competition dirs ONLY after the session is in
        // place. Otherwise the App.tsx write effect (which gates on
        // `competitionDir`) can fire with an empty `markers` array between
        // dir-resolution and session-load, blanking map-picks.json on disk.
        setPhotosDir(resolvedPhotosDir)
        setCompetitionDir(resolvedCompetitionDir)
        setLoadError(null)
        setIsLoading(false)
      } catch (e) {
        console.error('Failed to initialize corridors storage', e)
        if (!cancelled) failLoad({ kind: 'unavailable' })
      }
    })()
    return () => { cancelled = true }
    // `writeSession` is stable for the component's lifetime, so listing it
    // satisfies exhaustive-deps without ever re-running init (which would
    // re-read and re-publish the session dirs).
  }, [competitionId, loadAttempt, writeSession])

  /**
   * Open the stored session again after a load error. With `discardDamaged`, a
   * session that is still damaged is copied aside and replaced by an empty one;
   * one that turns out readable is simply opened.
   */
  const retryLoad = useCallback((options?: { discardDamaged?: boolean }) => {
    discardDamagedRef.current = options?.discardDamaged === true
    setIsLoading(true)
    setLoadAttempt(n => n + 1)
  }, [])

  /**
   * Make `next` the live session and store it. Resolves false when storing it
   * failed; callers that report success or delete files must check. Without any
   * storage (see `backendAvailable`) it resolves true: nothing was attempted, and
   * the user is told separately that this browser keeps nothing.
   */
  const persistSession = useCallback(async (next: CorridorsSession): Promise<boolean> => {
    // Update the ref SYNCHRONOUSLY, not just via the effect below. Every setter
    // read-modify-writes the whole session from `sessionRef.current`, so two
    // setters called back-to-back (`await setMarkers(…)` then
    // `await setNoGpsPhotos(…)`, as a mixed photo import does) would both read
    // the pre-import snapshot if React hasn't committed in between — and the
    // second write would silently roll the first one back. The window is only
    // a few milliseconds, which is exactly why it survived so long.
    //
    // That fixes composition IN MEMORY. Ordering ON DISK is the queue's job
    // below: memory is correct the instant this line runs, but each write is a
    // separate async round-trip and nothing in the storage layer makes them
    // land in issue order.
    sessionRef.current = next
    setSession(next)
    const storage = storageRef.current
    const dir = sessionDirRef.current
    return storage && dir ? writeSession(storage, dir, next) : true
  }, [writeSession])

  /**
   * The live session at CALL time, for code that continues after an await and
   * must not use the session of the render it was created in.
   */
  const getLiveSession = useCallback((): CorridorsSession | null => sessionRef.current, [])

  /** Is there an edit that has not reached the storage yet? */
  const hasUnsavedSession = useCallback((): boolean => pendingWriteRef.current !== null, [])

  /**
   * Wait until the live session is stored, retrying a write that failed earlier.
   * Resolves true when nothing is owed any more. Used by "save again" and before
   * leaving the page.
   */
  const flushSession = useCallback(async (): Promise<boolean> => {
    const storage = storageRef.current
    const pending = pendingWriteRef.current
    return storage && pending ? writeSession(storage, pending.dir, pending.session) : true
  }, [writeSession])

  /**
   * Last attempt while the page is being torn down (`pagehide`), which is all the
   * renderer gets when the desktop menu switches apps. It bypasses the queue on
   * purpose: a queued write starts only after the previous one is confirmed, and
   * that confirmation no longer arrives. The payload stays owed, so if the page
   * survives after all, the queue still writes the newest state last.
   */
  const flushSessionOnUnload = useCallback((): void => {
    const pending = pendingWriteRef.current
    if (!pending) return
    storageRef.current?.writeJSON(pending.dir, 'session.json', pending.session).catch((e: unknown) => {
      console.error('Failed to persist corridors session while leaving', e)
    })
  }, [])

  // All setters below read the live session from `sessionRef` rather than
  // closing over `session`. This makes them stable across renders, which
  // matters for long-lived effects that capture them (the bidirectional
  // sync hooks fire on visibilitychange far after their mount-time
  // closure was captured).
  const setMapStyleId = useCallback(async (mapStyleId: string) => {
    const current = sessionRef.current
    if (!current) return false
    return persistSession({ ...current, mapStyleId, version: current.version + 1, updatedAt: new Date().toISOString() })
  }, [persistSession])

  const setDiscipline = useCallback(async (discipline: Discipline, ulClass?: UlClass) => {
    const current = sessionRef.current
    if (!current) return false
    return persistSession({ ...current, discipline, ...(ulClass ? { ulClass } : {}), version: current.version + 1, updatedAt: new Date().toISOString() })
  }, [persistSession])

  const setUse1NmAfterSp = useCallback(async (use1: boolean) => {
    const current = sessionRef.current
    if (!current) return false
    return persistSession({ ...current, use1NmAfterSp: use1, version: current.version + 1, updatedAt: new Date().toISOString() })
  }, [persistSession])

  // Set (or clear, with `null`) the designated set1↔set2 break route turning
  // point, by waypoint name (e.g. "TP4").
  const setSetBreakWaypointName = useCallback(async (name: string | null) => {
    const current = sessionRef.current
    if (!current) return false
    if ((current.setBreakWaypointName ?? null) === name) return true // no-op, no version churn
    return persistSession({ ...current, setBreakWaypointName: name, version: current.version + 1, updatedAt: new Date().toISOString() })
  }, [persistSession])

  // Updaters receive a readonly view so callers can't mutate in place (e.g. prev.push).
  // Returning the same reference (e.g. early-return `prev` on no-op) is also allowed.
  // The break is keyed to a ROUTE turning point, independent of photo flags, so
  // re-categorising/removing a photo never invalidates it (no auto-clear here).
  const setMarkers = useCallback(async (updater: (prev: readonly PhotoMarker[]) => readonly PhotoMarker[]) => {
    const current = sessionRef.current
    if (!current) return false
    const nextMarkers = updater(current.markers)
    return persistSession({
      ...current,
      markers: nextMarkers,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    })
  }, [persistSession])

  const setGroundMarkers = useCallback(async (updater: (prev: readonly GroundMarker[]) => readonly GroundMarker[]) => {
    const current = sessionRef.current
    if (!current) return false
    return persistSession({ ...current, groundMarkers: updater(current.groundMarkers || []), version: current.version + 1, updatedAt: new Date().toISOString() })
  }, [persistSession])

  const setNoGpsTrayOpen = useCallback(async (open: boolean) => {
    const current = sessionRef.current
    if (!current) return false
    return persistSession({ ...current, noGpsTrayOpen: open, version: current.version + 1, updatedAt: new Date().toISOString() })
  }, [persistSession])

  // Setter for the no-GPS tray entries. Caller passes an updater (mirrors
  // setMarkers) so atomic add/remove can read-modify-write in one shot
  // without losing concurrent edits to siblings on the same session.
  const setNoGpsPhotos = useCallback(async (updater: (prev: readonly NoGpsPhoto[]) => readonly NoGpsPhoto[]) => {
    const current = sessionRef.current
    if (!current) return false
    return persistSession({ ...current, noGpsPhotos: updater(current.noGpsPhotos || []), version: current.version + 1, updatedAt: new Date().toISOString() })
  }, [persistSession])

  /**
   * Snapshot the content hashes already imported into this competition, read
   * from the LIVE session (`sessionRef`) at CALL time.
   *
   * Exists so callers physically cannot build the ADR-020 dedup set from a React
   * render closure. The photo import used to do exactly that, and the set
   * it captured belonged to the render that created the callback — so a second
   * drop arriving while the first import was still hashing files saw the
   * PRE-import lists, found no duplicates, and re-imported every file under a
   * fresh random `pm-` id (second blob, second thumb, second marker). Photo ids
   * are `pm-${crypto.randomUUID()}`, so nothing downstream can recover from it.
   *
   * Stable identity (empty deps), matching every setter above: a getter that
   * changed on each session write would drag `importPhotos` — and every drop
   * handler closing over it — into being re-created on every marker edit.
   */
  const getExistingContentHashes = useCallback((): ReadonlySet<string> => {
    return collectContentHashes(sessionRef.current)
  }, [])

  /**
   * Commit one photo import in a SINGLE session write: append the GPS-tagged
   * photos as markers and the rest as no-GPS tray entries at the same time.
   *
   * Same reasoning as `placeNoGpsPhoto` below — two sequential whole-session
   * writes are not safe. Here the failure was worse than a duplicate: the
   * second write rebuilt the session from a snapshot taken before the first,
   * so importing a folder where even one photo lacked GPS could discard the
   * entire marker batch, leaving the organizer with only the tray entry.
   * Both lists move together or neither does. Resolves false when they could not
   * be stored, so the caller must not report the import as done (PAR-MC-N11).
   */
  const commitImportedPhotos = useCallback(async (
    newMarkers: readonly PhotoMarker[],
    newNoGps: readonly NoGpsPhoto[],
  ): Promise<boolean> => {
    if (newMarkers.length === 0 && newNoGps.length === 0) return true
    const current = sessionRef.current
    if (!current) return false
    return persistSession({
      ...current,
      markers: [...current.markers, ...newMarkers],
      noGpsPhotos: [...(current.noGpsPhotos || []), ...newNoGps],
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    })
  }, [persistSession])

  // Atomic placement of a no-GPS photo onto the map: in one persistSession
  // call, append the new PhotoMarker AND remove the photo from noGpsPhotos.
  // Replaces the previous two-await sequence which could leave the photo
  // duplicated in both lists if the second write failed (quota, transient
  // I/O). Returns true on success, false when the entry isn't found.
  const placeNoGpsPhoto = useCallback(async (photoId: string, lng: number, lat: number, flag: PhotoFlag | null = 'pick-track'): Promise<boolean> => {
    const current = sessionRef.current
    if (!current) return false
    const entry = (current.noGpsPhotos || []).find(p => p.photoId === photoId)
    if (!entry) return false
    const marker: PhotoMarker = {
      id: photoId,
      photoId,
      lng,
      lat,
      name: entry.filename,
      // Carry the custom name across so dragging a renamed tray photo onto
      // the map keeps its label (and still preserves the original filename).
      ...(entry.displayName ? { displayName: entry.displayName } : {}),
      // Carry the import-time content hash across so a placed no-GPS photo stays
      // covered by re-import dedup (ADR-020) — otherwise re-importing the same
      // file would create a duplicate marker (matches markers.ts contentHash doc).
      ...(entry.contentHash ? { contentHash: entry.contentHash } : {}),
      // Phase 14 — caller may commit straight to a chosen category (provisional
      // placement). `null` = neutral, so omit the flag field. Tray drag-drop
      // defaults to 'pick-track' (the common case; re-categorize via the popup).
      ...(flag ? { flag } : {}),
    }
    await persistSession({
      ...current,
      markers: [...current.markers, marker],
      noGpsPhotos: (current.noGpsPhotos || []).filter(p => p.photoId !== photoId),
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    })
    return true
  }, [persistSession])

  // Remove a photo from this corridor session entirely. Mirrors the X
  // affordance on photo-helper grid tiles — a single click destroys the
  // selection, no confirmation (speed matters during flying-competition
  // review). The photo is filtered out of BOTH `markers` and
  // `noGpsPhotos` in one persistSession call; in practice only one of
  // the two contains the id, but filtering both costs nothing and
  // survives transitional states (`placeNoGpsPhoto` window).
  //
  // Storage cleanup is best-effort and runs after the state write. A
  // failed unlink leaves orphaned bytes under `photos/` (or `thumbs/`)
  // that the next session reload simply doesn't surface — preferable to
  // keeping the photo visible because of an unrelated quota / FS hiccup.
  //
  // The file is deleted only when Photo Editor does not need it (STO-12, LPH-06,
  // 2026-12-29). Otherwise the editor deletes it, once it lets the photo go. Asked
  // after our own save: whichever app comes second then sees that the other is done.
  const removePhoto = useCallback(async (photoId: string): Promise<void> => {
    const current = sessionRef.current
    if (!current) return
    const hadMarker = current.markers.some(m => m.photoId === photoId)
    const hadNoGps = (current.noGpsPhotos || []).some(p => p.photoId === photoId)
    if (!hadMarker && !hadNoGps) return
    const saved = await persistSession({
      ...current,
      markers: hadMarker
        ? current.markers.filter(m => m.photoId !== photoId)
        : current.markers,
      noGpsPhotos: hadNoGps
        ? (current.noGpsPhotos || []).filter(p => p.photoId !== photoId)
        : (current.noGpsPhotos || []),
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    })
    // The stored session still refers to this photo, so its bytes must stay:
    // after a reload the marker would come back without an image (STO-N08). A
    // retry that succeeds later leaves the file behind unused, which is harmless.
    if (!saved) return
    const storage = storageRef.current
    const dir = photosDirRef.current
    const competition = competitionDirRef.current
    if (storage && dir && competition && await readEditorHolding(storage, competition, photoId) === 'none') {
      storage.deletePhotoFile(dir, photoId).catch((err: unknown) => {
        console.warn('[corridor session] photo file cleanup failed', photoId, err)
      })
      deletePhotoThumb(storage, dir, photoId).catch((err: unknown) => {
        console.warn('[corridor session] photo thumb cleanup failed', photoId, err)
      })
    }
  }, [persistSession])

  /** Where Photo Editor has the photo now, for the question before it is deleted. */
  const findInEditor = useCallback(async (photoId: string): Promise<EditorHoldingAnswer> => {
    const storage = storageRef.current
    const competition = competitionDirRef.current
    return storage && competition ? readEditorHolding(storage, competition, photoId) : 'unknown'
  }, [])

  /**
   * Set a photo's custom display name (`displayName`) without touching the
   * original `marker.name` / `noGpsPhoto.filename`. Walks BOTH collections so
   * a single call handles either origin without the caller disambiguating.
   *
   * The OPFS file under `photos/{photoId}` is untouched — only the
   * user-facing label changes. The custom name flows downstream:
   *  - KML export emits `displayName (originalFilename)` so the camera file is
   *    still identifiable.
   *  - `buildMapPickEntry` writes `entry.filename = displayName ?? name` so
   *    Photo Helper's candidate tile shows the custom name on the next sync.
   * Ordering everywhere stays keyed on the original filename, so a rename
   * never reorders the list.
   *
   * Caller is expected to pre-trim / validate (see `normalizeRename` in
   * PhotoListPanel); the no-op + clear-on-original rules live in
   * `computeRenamedPhoto`.
   */
  const renamePhoto = useCallback(async (photoId: string, newName: string): Promise<void> => {
    const current = sessionRef.current
    if (!current) return
    const patch = computeRenamedPhoto(current, photoId, newName)
    if (!patch) return
    await persistSession({
      ...current,
      markers: patch.markers,
      noGpsPhotos: patch.noGpsPhotos,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    })
  }, [persistSession])

  /**
   * Replace the route: its original KML text and everything computed from it, as
   * one step (see `ORIGINAL_KML_FILES`). `originalKml` is null for a file that is
   * not KML, which leaves the route without an export base.
   *
   * Call it only with a route that has already been parsed and built; calls must
   * not overlap (`useRouteImport` queues them).
   *
   * `extras` go into the same write, so the course, its drawing, the split into sets and
   * the names of photos are stored together or not at all. They are applied to the photos
   * there are at that moment: no list of photos is ever taken from the caller.
   */
  const commitRoute = useCallback(async (
    computed: ComputedRoute,
    originalKml: string | null,
    { drawing, draft, split, renames = {}, onRenamed }: RouteExtras = {},
  ): Promise<CommitRouteOutcome> => {
    if (!sessionRef.current) return 'rejected'
    const storage = storageRef.current
    const dir = sessionDirRef.current
    let originalKmlFile: OriginalKmlFile | null = null
    if (originalKml !== null && storage && dir) {
      const [first, second] = ORIGINAL_KML_FILES
      // `undefined` (an older session) means the first file is in use. So it does
      // for a new session: the file may belong to the damaged one it replaced.
      const inUse = storedKmlFileRef.current ?? first
      originalKmlFile = inUse === first ? second : first
      try {
        // Store KML text as JSON wrapper (works for both OPFS and Electron)
        await storage.writeJSON(dir, originalKmlFile, { text: originalKml })
      } catch (e) {
        console.error('Failed to save original KML text', e)
        return 'rejected'
      }
    }
    // Read again after the await: markers may have been edited meanwhile, and
    // another competition may have been opened.
    const current = sessionRef.current
    if (!current || sessionDirRef.current !== dir) return 'rejected'
    const { markers, noGpsPhotos, applied } = applyPhotoRenames(current, renames)
    const stillSplit = split !== undefined && (current.setBreakWaypointName ?? null) === split.from
    const stillDraft = draft !== undefined && (current.drawingDraft ?? null) === draft.from
    const saving = persistSession(withDrawings({
      ...current,
      ...computed,
      originalKmlFile,
      markers,
      noGpsPhotos,
      ...(stillSplit ? { setBreakWaypointName: split.to } : {}),
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    }, {
      drawing: drawingOfCourse(drawing, computed.geojson),
      drawingDraft: stillDraft ? draft.to : current.drawingDraft,
    }))
    // Now and not after the write: the names are already changed on the map.
    onRenamed?.(applied)
    const saved = await saving
    return saved ? 'saved' : 'not-saved'
  }, [persistSession])

  /**
   * The original KML of the current route. `expected` tells whether there should
   * be one: `text: null` with it means that the file is lost or damaged, without
   * it that the route never had a KML (a GPX, or no route at all).
   */
  const loadOriginalKml = useCallback(async (): Promise<{ text: string | null; expected: boolean }> => {
    const storage = storageRef.current
    const dir = sessionDirRef.current
    const current = sessionRef.current
    const file = current?.originalKmlFile
    if (!storage || !dir || !current?.geojson || file === null) return { text: null, expected: false }
    const read = await storage.readJSONResult<{ text?: unknown } | null>(dir, file ?? ORIGINAL_KML_FILES[0])
    const text = read.status === 'ok' ? read.data?.text : undefined
    // Versions before the `originalKmlFile` field stored an empty text for a GPX.
    if (file === undefined && text === '') return { text: null, expected: false }
    return { text: typeof text === 'string' && text !== '' ? text : null, expected: true }
  }, [])

  /**
   * The course as it is now, with all that `commitRoute` replaces. Null without a session.
   * Call it in the same queue as `commitRoute`: that one writes the files of the KML in turns.
   */
  const getRouteSnapshot = useCallback(async (): Promise<RouteSnapshot | null> => {
    const { text, expected } = await loadOriginalKml()
    // Read after the wait: a step in the drawing or another start of set 2 made during it would
    // be missing after going back. The course itself cannot change meanwhile, see the queue.
    const current = sessionRef.current
    if (!current) return null
    const { geojson, leftSegments, rightSegments, gates, points, exactPoints } = current
    return {
      route: { geojson, leftSegments, rightSegments, gates, points, exactPoints },
      originalKml: text,
      originalKmlLost: expected && text === null,
      drawing: current.drawing ?? null,
      draft: current.drawingDraft ?? null,
      setBreakWaypointName: current.setBreakWaypointName ?? null,
    }
  }, [loadOriginalKml])

  /**
   * Store the unfinished drawing, or remove it with null. The course stays as it is. Resolves
   * whether it is stored, also for a draft that did not change but could not be saved before.
   */
  const saveDrawingDraft = useCallback(async (draft: CourseDrawing | null): Promise<boolean> => {
    const current = sessionRef.current
    if (!current) return false
    const drawingDraft = draft && !isBlankDrawing(draft) ? draft : null
    if ((current.drawingDraft ?? null) === drawingDraft) return flushSession()
    return persistSession(withDrawings({
      ...current,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    }, { drawing: current.drawing, drawingDraft }))
  }, [flushSession, persistSession])

  /**
   * Store what the current course was drawn from, with `drawingDraft` as the unfinished drawing
   * (null for none). For new rules of a course that stays exactly as it is. Nothing else is
   * written: going through `commitRoute` meant reading the original KML and storing it again,
   * and one failed read took the file away for good (2026-12-31). Resolves whether it is
   * stored; if not, it stays owed like any other edit.
   */
  const saveDrawing = useCallback(async (drawing: CourseDrawing, drawingDraft: CourseDrawing | null): Promise<boolean> => {
    const current = sessionRef.current
    if (!current) return false
    return persistSession(withDrawings({
      ...current,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    }, { drawing: drawingOfCourse(drawing, current.geojson), drawingDraft }))
  }, [persistSession])

  /**
   * Store the map sheet, or remove it with null. Nothing else changes. Resolves whether it is
   * stored, also for a sheet that did not change but could not be saved before; if not, it
   * stays owed like any other edit.
   */
  const saveMapSheet = useCallback(async (sheet: MapSheet | null): Promise<boolean> => {
    const current = sessionRef.current
    if (!current) return false
    if (isSameSheet(current.mapSheet ?? null, sheet)) return flushSession()
    // Without the field first: a sheet that was removed leaves no `mapSheet: null` behind.
    const rest = { ...current }
    delete rest.mapSheet
    return persistSession({ ...rest, ...withSheet(sheet), version: current.version + 1, updatedAt: new Date().toISOString() })
  }, [flushSession, persistSession])

  // Kept, because it reads the whole course: the session changes with every edit of a photo,
  // and the draft with every edit of the drawing. Undefined without a draft.
  const draftBegunWith = session?.drawingDraft?.course
  const geojson = session?.geojson
  const draftIsOutdated = useMemo(
    () => draftBegunWith !== undefined && isDraftOutdated(draftBegunWith, geojson),
    [draftBegunWith, geojson],
  )

  const setComputedData = useCallback(async (payload: ComputedRoute) => {
    const current = sessionRef.current
    if (!current) return false
    return persistSession({
      ...current,
      ...payload,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    })
  }, [persistSession])

  return {
    // state
    session,
    sessionId,
    isLoading,
    loadError,
    saveStatus,
    saveFailed,
    backendAvailable: storageAvailable,
    storage,
    photosDir,
    competitionDir,
    // actions
    setMapStyleId,
    setDiscipline,
    setUse1NmAfterSp,
    setSetBreakWaypointName,
    setMarkers,
    setGroundMarkers,
    setNoGpsPhotos,
    setNoGpsTrayOpen,
    getExistingContentHashes,
    commitImportedPhotos,
    placeNoGpsPhoto,
    removePhoto,
    findInEditor,
    renamePhoto,
    setComputedData,
    commitRoute,
    loadOriginalKml,
    getRouteSnapshot,
    saveDrawing,
    saveDrawingDraft,
    saveMapSheet,
    /** The course was changed since the draft was begun; say so before going on with it. */
    draftIsOutdated,
    // loading and saving
    retryLoad,
    flushSession,
    flushSessionOnUnload,
    hasUnsavedSession,
    getLiveSession,
    closeIfDeleted,
  }
}

/** The open competition with everything that edits, stores and loads it. */
export type CorridorSessionStore = ReturnType<typeof useCorridorSessionOPFS>
