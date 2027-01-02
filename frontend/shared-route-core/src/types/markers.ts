// Photos, points and ground markers of the map: their types, the checks of stored
// ones, and how a photo is called on each surface.

import { ALL_PHOTO_LABELS, type PhotoLabel } from '@airq/shared-discipline'

// `lng/lat` is the subject (answer-sheet) location; `capturedAt` is the optional EXIF source. See docs/photo-map-culling/implementation-plan.md Phase 0.
// `flag` is a Phase-5 intermediate — until Phase 8 (map-picks.json), the
// flag persists on the marker. Phase 8 makes map-picks.json the source
// of truth and the marker.flag becomes a render-time projection.
// `pick` was split into two categories so the cross-app handoff can route a
// photo into the editor's track vs turning-point print sets (A3, 2026-05-30).
// A legacy persisted `flag: 'pick'` migrates to `pick-track` — see
// `migrateLegacyPhotoFlag`.
export type PhotoFlag = 'pick-track' | 'pick-turning' | 'reject'
export type PhotoMarker = Readonly<{
  id: string
  lng: number
  lat: number
  /**
   * Original camera filename (e.g. `DSC_0123.JPG`), assigned at import and
   * NEVER overwritten. It is the stable sort key (list/tray order by filename)
   * and the secondary part of the exported KML name. Renaming writes
   * `displayName`, not this. See `computeRenamedPhoto`.
   */
  name: string
  /**
   * Optional user-supplied workflow label (e.g. `TP1`). When set it is shown
   * as the primary name everywhere (list row, marker popup, KML `<name>`,
   * Photo Helper tile) while `name` is preserved underneath for ordering and
   * identification. `undefined` = no custom name, fall back to `name`.
   * User feedback 2026-05-17 (Martin Hrivna).
   */
  displayName?: string
  label?: PhotoLabel
  capturedAt?: Readonly<{
    lng: number
    lat: number
    altitude?: number
    timestamp?: string
  }>
  photoId?: string
  flag?: PhotoFlag
  // When the letter the photo holds last changed, ISO 8601. Goes to the editor
  // with the letter; nothing is decided by it, the map owns the letters.
  labelUpdatedAt?: string
  /**
   * SHA-1 hex of the original file bytes (ADR-020). Assigned at import and
   * carried across `placeNoGpsPhoto`. Lets a re-import of the same photo be
   * rejected so a duplicate never overwrites the original. Optional — absent on
   * pre-ADR-020 sessions and on KML/click-placed markers.
   */
  contentHash?: string
}>

// Ground marker types — FAI precision flying canvas shapes (12 letters + 14 symbols) and
// those the LAA catalogue for ultralights (art. 2.8.7(e)) has on top of them.
// Single source of truth: the union is derived from the array so the two can't drift.
// What a discipline offers is in `signs/catalogue.ts`.
export const GROUND_MARKER_TYPES = [
  // Letters (FAI canvas uses a restricted set — J, M, N, Q, T are intentionally omitted)
  'LETTER_A', 'LETTER_C', 'LETTER_E', 'LETTER_F', 'LETTER_G', 'LETTER_I',
  'LETTER_K', 'LETTER_L', 'LETTER_O', 'LETTER_P', 'LETTER_R', 'LETTER_S',
  // Symbols
  'PARALLELOGRAM', 'PI', 'CROSSED_LEGS', 'TRIANGLE', 'SQUARE_DIAGONAL',
  'SPLIT_RECT', 'FIGURE_8', 'SMALL_TRIANGLE', 'THREE_BARS',
  'TRIANGLE_ON_LINE', 'PERPENDICULAR', 'WANG', 'SLANTED_CROSS', 'HOOK',
  // Only in the LAA catalogue. An older app drops a sign it does not know, which is why a
  // project file with one of these has its own format version (shared-project-file).
  'LETTER_M', 'LETTER_N', 'LETTER_V', 'LETTER_Z', 'HASH',
] as const
export type GroundMarkerType = (typeof GROUND_MARKER_TYPES)[number]

export const DEFAULT_GROUND_MARKER_TYPE: GroundMarkerType = 'LETTER_A'

// GroundMarker has no `name` field (unlike PhotoMarker) — ground markers are
// identified by their FAI shape (`type`) which serves as the visible label.
export type GroundMarker = Readonly<{
  id: string
  lng: number
  lat: number
  type: GroundMarkerType
}>

// Runtime guards for deserialization / untrusted input (OPFS session files, KML imports).
// Keep these narrow: validate only what downstream code assumes.

const GROUND_MARKER_TYPE_SET: ReadonlySet<string> = new Set<string>(GROUND_MARKER_TYPES)
const PHOTO_LABEL_SET: ReadonlySet<string> = new Set<string>(ALL_PHOTO_LABELS)

/** Whether both are finite degrees in range. */
function isValidLngLat(lng: unknown, lat: unknown): boolean {
  return (
    typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180 &&
    typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90
  )
}

/** Whether an untrusted value is a ground marker with a known sign and a usable place. */
export function isGroundMarker(value: unknown): value is GroundMarker {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    typeof v.id === 'string' && v.id.length > 0 &&
    isValidLngLat(v.lng, v.lat) &&
    typeof v.type === 'string' && GROUND_MARKER_TYPE_SET.has(v.type)
  )
}

/** Whether the place from the photo file is absent, or complete and usable. */
function isValidCapturedAt(value: unknown): boolean {
  if (value === undefined) return true
  if (!value || typeof value !== 'object') return false
  const c = value as Record<string, unknown>
  if (!isValidLngLat(c.lng, c.lat)) return false
  if (c.altitude !== undefined && !(typeof c.altitude === 'number' && Number.isFinite(c.altitude))) return false
  if (c.timestamp !== undefined && typeof c.timestamp !== 'string') return false
  return true
}

const PHOTO_FLAG_SET: ReadonlySet<string> = new Set<string>(['pick-track', 'pick-turning', 'reject'])

/** Whether an untrusted value is a photo on the map. Run `migrateLegacyPhotoFlag` first. */
export function isPhotoMarker(value: unknown): value is PhotoMarker {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    typeof v.id === 'string' && v.id.length > 0 &&
    isValidLngLat(v.lng, v.lat) &&
    typeof v.name === 'string' &&
    (v.displayName === undefined || typeof v.displayName === 'string') &&
    (v.label === undefined || (typeof v.label === 'string' && PHOTO_LABEL_SET.has(v.label))) &&
    isValidCapturedAt(v.capturedAt) &&
    (v.photoId === undefined || (typeof v.photoId === 'string' && v.photoId.length > 0)) &&
    (v.flag === undefined || (typeof v.flag === 'string' && PHOTO_FLAG_SET.has(v.flag))) &&
    (v.labelUpdatedAt === undefined || typeof v.labelUpdatedAt === 'string') &&
    (v.contentHash === undefined || typeof v.contentHash === 'string')
  )
}

/** The usable ground markers of an untrusted list; anything else is left out. */
export function sanitizeGroundMarkers(input: unknown): GroundMarker[] {
  if (!Array.isArray(input)) return []
  return input.filter(isGroundMarker)
}

/** The usable photos of an untrusted list, old flags and unusable names repaired. */
export function sanitizePhotoMarkers(input: unknown): PhotoMarker[] {
  if (!Array.isArray(input)) return []
  // Migrate legacy `flag: 'pick'` → `pick-track` BEFORE the guard runs:
  // `pick` is no longer in PHOTO_FLAG_SET, so an un-migrated marker would
  // fail isPhotoMarker and a v1 session's picks would be silently dropped.
  // Keep the photo even if its label is illegal — just strip the bad
  // displayName rather than .filter()-evicting the whole marker.
  return input.map(migrateLegacyPhotoFlag).filter(isPhotoMarker).map(m => {
    const displayName = normalizeDisplayName(m.displayName, m.name)
    return displayName === m.displayName ? m : { ...m, displayName }
  })
}

// Phase 6 of photo-map-culling — no-GPS photo tray entries.
// These photos live in this list (not in `markers`) until the user drags
// one onto the map, at which point a `PhotoMarker` is created at the drop
// coords and the entry leaves this list. ADR-012 — they never receive
// synthetic coordinates while in the tray.
export type NoGpsPhoto = Readonly<{
  photoId: string
  /**
   * Original camera filename — the immutable sort key for the tray and the
   * right-side list's no-GPS group. Renaming writes `displayName`, not this.
   */
  filename: string
  /**
   * Optional user-supplied workflow label (e.g. `TP1`). Mirrors
   * `PhotoMarker.displayName`: shown as the primary name, `filename` preserved
   * underneath. Carried onto the created `PhotoMarker.displayName` when the
   * photo is dragged onto the map (`placeNoGpsPhoto`).
   */
  displayName?: string
  /** ISO 8601 EXIF DateTimeOriginal; used for tray sort order. Optional — some cameras don't set it. */
  timestamp?: string
  /** SHA-1 hex of the original file bytes (ADR-020) — re-import dedup. See `PhotoMarker.contentHash`. */
  contentHash?: string
}>

/** Whether an untrusted value is a photo waiting in the tray. */
export function isNoGpsPhoto(value: unknown): value is NoGpsPhoto {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    typeof v.photoId === 'string' && v.photoId.length > 0 &&
    typeof v.filename === 'string' && v.filename.length > 0 &&
    (v.displayName === undefined || typeof v.displayName === 'string') &&
    (v.timestamp === undefined || typeof v.timestamp === 'string') &&
    (v.contentHash === undefined || typeof v.contentHash === 'string')
  )
}

/**
 * Effective display name for a photo marker: the user's custom `displayName`
 * if set, otherwise the original camera filename. Single source of truth so
 * the list row, marker popup, KML export, and map-picks all agree.
 */
export function photoMarkerDisplayName(m: Pick<PhotoMarker, 'name' | 'displayName'>): string {
  return m.displayName ?? m.name
}

/** Effective display name for a no-GPS tray entry. See {@link photoMarkerDisplayName}. */
export function noGpsPhotoDisplayName(p: Pick<NoGpsPhoto, 'filename' | 'displayName'>): string {
  return p.displayName ?? p.filename
}

/**
 * Normalise a deserialized `displayName` against its original filename. A
 * `displayName` is only meaningful when non-empty (after trim) and distinct
 * from the original — `computeRenamedPhoto` guarantees that on write, but a
 * hand-edited / format-drifted session file could carry an empty or redundant
 * value. Those are dangerous because the read paths DISAGREE on them: the
 * `?? name` helpers yield `''` for an empty string, while the truthy checks in
 * the KML/popup composition fall back to `name` — so the same record renders
 * blank in the list but as the filename in the export. Stripping the illegal
 * value here (on the deserialization boundary) keeps every surface consistent.
 *
 * Uses exact (case-sensitive) equality, matching the clear-on-original rule in
 * `computeRenamedPhoto`: a case-only difference is a deliberate custom name.
 * Returns the TRIMMED value to keep (so the stored form matches what the write
 * path produces — `computeRenamedPhoto` always stores `newName.trim()`), or
 * `undefined` to drop the field.
 */
export function normalizeDisplayName(displayName: string | undefined, original: string): string | undefined {
  if (displayName === undefined) return undefined
  const trimmed = displayName.trim()
  return trimmed.length > 0 && trimmed !== original ? trimmed : undefined
}

/**
 * Compose the KML `<name>` for a photo marker. Single source of truth for the
 * export label so the parenthesised-original and label-prefix rules can be unit
 * tested instead of living inline in the export callback:
 *  - custom name set      → `TP1 (DSC_0123.JPG)` (original kept identifiable)
 *  - no custom name       → `DSC_0123.JPG`
 *  - competition label    → prefixed: `A - TP1 (DSC_0123.JPG)` / `A - DSC_0123.JPG`
 *
 * A blank or redundant (`=== name`) `displayName` is treated as absent — the
 * "is this a real custom name" rule routes through {@link normalizeDisplayName}
 * so the list row, KML export and loader can never drift — so we never emit
 * `DSC_0123.JPG (DSC_0123.JPG)`. Returns the raw text; XML escaping happens
 * downstream at the serializer (`textContent`).
 *
 * Deliberately NOT harmonised with {@link buildPhotoMarkerPrintLabel}: a photo
 * that is labelled but never renamed prints as a bare `A` on paper yet still
 * exports as `A - DSC_0123.JPG` here. The two surfaces have different jobs —
 * Google Earth is the traceability surface, where a pin must always lead back
 * to a file on disk, while the printed sheet is read at arm's length in a
 * cockpit and pays for every extra character in pill width. Do not "simplify"
 * the two into one composer; `markersDisplay.test.ts` pins both forms.
 */
export function buildPhotoMarkerKmlName(
  m: Pick<PhotoMarker, 'name' | 'displayName' | 'label'>,
): string {
  const custom = normalizeDisplayName(m.displayName, m.name)
  const namePart = custom ? `${custom} (${m.name})` : m.name
  return m.label && namePart
    ? `${m.label} - ${namePart}`
    : (m.label || namePart || '')
}

/**
 * Enforce the invariant that a photo is EITHER placed on the map (a
 * `PhotoMarker`) OR waiting in the no-GPS tray — never both. Returns the tray
 * list with any entry that already has a marker removed.
 *
 * Nothing should ever produce that state, but when it happens the app has no
 * way out of it: the tray row renders unconditionally and the photo-count badge
 * sums both lists, so the organizer sees a permanent ghost "Bez GPS" duplicate
 * of a photo that is sitting on the map with perfectly good coordinates
 * (client feedback 2026-07-23). Self-healing on load is the cheap fix — the
 * marker is the authoritative record, since it carries the placement.
 *
 * Must run AFTER `sanitizePhotoMarkers`: a photo whose marker was just dropped
 * as invalid has to keep its tray entry, otherwise it vanishes from the app
 * entirely. Provisional placements (a pin but no marker yet) are unaffected —
 * they have no marker, so nothing is dropped.
 */
export function dropNoGpsPhotosWithMarkers(
  noGpsPhotos: readonly NoGpsPhoto[],
  markers: readonly Pick<PhotoMarker, 'photoId'>[],
): NoGpsPhoto[] {
  if (noGpsPhotos.length === 0 || markers.length === 0) return [...noGpsPhotos]
  // Click-placed markers carry no photoId — they are not imported photos and
  // can never correspond to a tray entry, so they must not enter the lookup.
  const placed = new Set(
    markers.map(m => m.photoId).filter((id): id is string => typeof id === 'string' && id.length > 0),
  )
  return noGpsPhotos.filter(p => !placed.has(p.photoId))
}

/**
 * Compose the text drawn next to a photo dot on the printed / exported A4 map.
 * Sibling of {@link buildPhotoMarkerKmlName}, deliberately terser: KML keeps the
 * original filename in parentheses for traceability in Google Earth, but on
 * paper that doubles the width of every pill for no benefit.
 *
 * The rule is "print the most meaningful identifier the photo has", so a dot
 * never prints nothing and never prints redundant noise:
 *  - custom name + label → `A - TP1`
 *  - custom name only    → `TP1`
 *  - label only          → `A`
 *  - neither             → `DSC_0123.JPG`
 *
 * The raw filename is dropped ONLY when a label exists (2026-07-26). Both ends
 * of that rule are load-bearing and pull in opposite directions:
 *  - Keep it when there is nothing else. The client's original complaint
 *    (2026-07-23) was that photo names were MISSING from the export, so an
 *    anonymous dot is the one outcome this function must never produce.
 *  - Drop it once a label is set. `A` is the identifier the competitor reads
 *    off the answer sheet; appending the camera serial number restates nothing
 *    and costs ~300 px of pill width at the print font — on a 20-photo rally
 *    where the organizer labelled but never renamed, that is 20 filename pills
 *    strewn across the track, each one a collision candidate for the packer in
 *    `mapCapture.ts` (`resolveLabelCollisions`).
 *
 * Turning-point photos are treated exactly like track photos — no
 * special-casing — so the rule stays explainable to an organizer.
 *
 * Blank / redundant `displayName`s route through {@link normalizeDisplayName}
 * so the print can never disagree with the list row or the KML about whether a
 * photo has a real custom name.
 */
export function buildPhotoMarkerPrintLabel(
  m: Pick<PhotoMarker, 'name' | 'displayName' | 'label'>,
): string {
  const custom = normalizeDisplayName(m.displayName, m.name)
  // Label branch first: with a label present the filename is never the best
  // identifier available, so it is not even considered as a fallback.
  if (m.label) return custom ? `${m.label} - ${custom}` : m.label
  // No label — the custom name if there is one, else the filename. `name` is
  // '' for click-placed markers, which correctly yields '' (a bare dot; see
  // the `.filter(p => p.text)` guard in mapCapture.ts).
  return custom ?? m.name
}

/**
 * Numeric-aware filename comparator for list/tray ordering. `numeric: true`
 * makes `DSC_0009 < DSC_0010 < DSC_0100` (a plain lexical sort would put
 * `DSC_0010` before `DSC_0009`). `sensitivity: 'base'` keeps the order stable
 * regardless of case. Sorts by the ORIGINAL filename, so a rename
 * (which only touches `displayName`) never reorders the list.
 */
export function compareFilenames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

/**
 * Sort comparator for no-GPS tray entries. Ordered by ORIGINAL camera filename
 * (numeric-aware via {@link compareFilenames}, so `IMG_9` < `IMG_10`), with EXIF
 * timestamp as the tie-break for identical filenames. Sorting by the immutable
 * filename — not the user's `displayName` — keeps a renamed photo from jumping
 * position (user feedback 2026-05-17).
 *
 * Single source of truth: both the off-map tray ({@link NoGpsPhoto} thumbnails)
 * and the right-side list's no-GPS group order through this, so the two surfaces
 * can never disagree on tie-break order. A typo flipping it would otherwise ship
 * silently — see `componentLogic.test.ts`.
 */
export function compareNoGpsPhotos(a: NoGpsPhoto, b: NoGpsPhoto): number {
  const byName = compareFilenames(a.filename, b.filename)
  if (byName !== 0) return byName
  const ta = a.timestamp ?? '￿'
  const tb = b.timestamp ?? '￿'
  return ta < tb ? -1 : ta > tb ? 1 : 0
}

/**
 * Sort comparator for compare-modal variants ({@link PhotoMarker}). Filename-first
 * (numeric-aware via {@link compareFilenames}, so `IMG_9` < `IMG_10`), with EXIF
 * capture time as the tie-break for identical filenames. Sorts by the immutable
 * original `name` — not the user's `displayName` — so a rename never reorders the
 * compare tiles, mirroring {@link compareNoGpsPhotos}. Missing timestamps sort last.
 */
export function comparePhotoMarkers(a: PhotoMarker, b: PhotoMarker): number {
  const byName = compareFilenames(a.name, b.name)
  if (byName !== 0) return byName
  const ta = a.capturedAt?.timestamp ?? '￿'
  const tb = b.capturedAt?.timestamp ?? '￿'
  return ta < tb ? -1 : ta > tb ? 1 : 0
}

/** The usable tray photos of an untrusted list, unusable names repaired. */
export function sanitizeNoGpsPhotos(input: unknown): NoGpsPhoto[] {
  if (!Array.isArray(input)) return []
  // Strip an empty/redundant displayName rather than dropping the photo.
  return input.filter(isNoGpsPhoto).map(p => {
    const displayName = normalizeDisplayName(p.displayName, p.filename)
    return displayName === p.displayName ? p : { ...p, displayName }
  })
}

/** v1 stored a bare `flag: 'pick'`; the flag was split into pick-track /
 *  pick-turning. A legacy `pick` becomes `pick-track`. MUST run BEFORE the
 *  isPhotoMarker guard on load or previously-picked photos get dropped. */
export function migrateLegacyPhotoFlag(m: unknown): unknown {
  if (m && typeof m === 'object' && (m as { flag?: unknown }).flag === 'pick') {
    return { ...(m as object), flag: 'pick-track' }
  }
  return m
}
