// Who holds which answer-sheet letter.
//
// The map OWNS the letters: the Photo Editor only prints what it reads from
// here, and the answer sheet is built from the same markers. So "is this letter
// taken" must have one answer everywhere. Before 2026-12-29 a rejected photo
// kept its letter, which blocked the letter for the photo that replaced it and
// left a line of the answer sheet belonging to a photo nobody prints
// (UX-N03, LMC-05).
//
// Rule: A REJECTED PHOTO HOLDS NO LETTER. New rejections remove it. Sessions
// saved before the rule may still store one, so nothing here may read
// `marker.label` directly: `heldLabel` ignores such a leftover instead of a
// migration deleting it on load.
//
// Pure functions, so the rule can be tested without the App.

import type { PhotoLabel } from '@airq/shared-discipline'
import type { PhotoFlag, PhotoMarker } from '../types/markers'

/** The letter the marker really holds; `undefined` for none and for a rejected photo. */
export function heldLabel(marker: Pick<PhotoMarker, 'label' | 'flag'>): PhotoLabel | undefined {
  return marker.flag === 'reject' ? undefined : marker.label
}

/**
 * Letter -> the marker that holds it. The answer sheet prints its lines from
 * this map and the pickers grey out its keys, so the two cannot disagree.
 */
export function labelHolders(markers: readonly PhotoMarker[]): ReadonlyMap<PhotoLabel, PhotoMarker> {
  const holders = new Map<PhotoLabel, PhotoMarker>()
  for (const marker of markers) {
    const label = heldLabel(marker)
    if (label) holders.set(label, marker)
  }
  return holders
}

/** True when a marker other than `ownId` holds `label`. */
function isTaken(markers: readonly PhotoMarker[], label: PhotoLabel, ownId: string): boolean {
  return markers.some(m => m.id !== ownId && heldLabel(m) === label)
}

/**
 * Copy of `marker` with this flag and letter; `null`/`undefined` remove the field.
 * `labelUpdatedAt` moves only when the letter the marker HOLDS changed, so a mere
 * flag change does not pretend to be a letter change.
 */
function withFlagAndLabel(
  marker: PhotoMarker,
  flag: PhotoFlag | null,
  label: PhotoLabel | undefined,
  now: string,
): PhotoMarker {
  // Deleted rather than set to undefined: both fields are absent when unset.
  const rest: { -readonly [K in keyof PhotoMarker]: PhotoMarker[K] } = { ...marker }
  delete rest.flag
  delete rest.label
  const changed = heldLabel(marker) !== label
  return {
    ...rest,
    ...(flag ? { flag } : {}),
    ...(label ? { label } : {}),
    ...(changed ? { labelUpdatedAt: now } : {}),
  }
}

/**
 * Give `label` to the marker `id`. Returns the same array when nothing may
 * change: unknown marker, rejected photo (it would hold a letter nobody sees),
 * or the letter is held by another marker.
 */
export function assignLabel(
  markers: readonly PhotoMarker[],
  id: string,
  label: PhotoLabel,
  now: string,
): readonly PhotoMarker[] {
  const target = markers.find(m => m.id === id)
  if (!target || target.flag === 'reject') return markers
  if (isTaken(markers, label, id)) return markers
  return markers.map(m => (m.id === id ? { ...m, label, labelUpdatedAt: now } : m))
}

/**
 * Set or clear (`null`) the category of one photo.
 *
 * Rejecting releases the letter. Taking the rejection back does not return it:
 * by then it may belong to another photo. The only letter that can come back is
 * a leftover of an old session, and only while nobody holds it.
 */
export function applyPhotoFlag(
  markers: readonly PhotoMarker[],
  id: string,
  flag: PhotoFlag | null,
  now: string,
): readonly PhotoMarker[] {
  return markers.map(m => {
    if (m.id !== id) return m
    // Only a photo coming back from the rejected ones has to ask whether its
    // letter is still free; any other photo holds it already.
    const mayKeep = flag !== 'reject' && !!m.label && (m.flag !== 'reject' || !isTaken(markers, m.label, id))
    return withFlagAndLabel(m, flag, mayKeep ? m.label : undefined, now)
  })
}
