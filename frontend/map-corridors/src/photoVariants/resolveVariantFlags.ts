// Phase 12 (photo variants): pure reducer for "pick a winner" in the
// side-by-side comparison. The winner becomes a pick, every loser is rejected,
// all other markers keep their identity.
//
// Extracted from App.tsx so this can be pinned by a unit test without OPFS.

import type { PhotoFlag, PhotoLabel, PhotoMarker } from '../types/markers'
import { isMeasurablePhoto } from '../corridors/measurableMarkers'
import { applyPhotoFlag, assignLabel, heldLabel } from '../photoLabels/photoLabels'

/**
 * Markers after the comparison.
 *
 * The losers release their letters, as every rejected photo does. The variants
 * show the same place, so the letter belongs to the place rather than to the
 * shot: a winner without a letter takes over the released one. Only when exactly
 * one was released; with two the choice is the user's, and a guess would print a
 * wrong answer sheet.
 *
 * And only when the winner ends as a photo that is measured. A turning-point photo
 * has no turning point and no distance in the answer sheet, so handing it the letter
 * printed an empty line and kept the letter from the track photo that needs it
 * (2026-12-29). The letter is then free, as after any other rejection.
 */
export function resolveVariantFlags(
  markers: readonly PhotoMarker[],
  winnerId: string,
  loserIds: readonly string[],
  now: string,
): readonly PhotoMarker[] {
  const losers = new Set(loserIds)
  losers.delete(winnerId)
  const released = new Set<PhotoLabel>()
  for (const m of markers) {
    const label = losers.has(m.id) ? heldLabel(m) : undefined
    if (label) released.add(label)
  }

  // Losers first: only then are their letters free for the winner.
  let next = markers
  for (const id of losers) next = applyPhotoFlag(next, id, 'reject', now)

  // Read from the markers as they were: a rejected photo of an old session may
  // store a letter it does not hold, and must count as having none.
  const winner = markers.find(m => m.id === winnerId)
  if (!winner) return next
  // Keep an existing turning-point category; otherwise default to track (the
  // user can change it in the popup).
  const winnerFlag: PhotoFlag = winner.flag === 'pick-turning' ? 'pick-turning' : 'pick-track'
  next = applyPhotoFlag(next, winnerId, winnerFlag, now)

  const [letter] = released
  const takesOver = released.size === 1 && !heldLabel(winner) && isMeasurablePhoto(winnerFlag)
  // `assignLabel` refuses a letter somebody outside the comparison holds.
  return takesOver ? assignLabel(next, winnerId, letter, now) : next
}
