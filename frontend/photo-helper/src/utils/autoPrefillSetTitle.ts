/**
 * Auto-prefill rules for the rally track-mode set title pair.
 *
 * The track print-header is a two-set affair where set1 covers the
 * first leg and set2 covers the rest:
 *
 *   ┌──────────────┐  ┌──────────────┐
 *   │  SP – TP3    │  │  TP3 – FP    │
 *   └──────────────┘  └──────────────┘
 *      (set 1)            (set 2)
 *
 * When the user customises set1 to indicate the split TP (e.g. types
 * `SP - TP3`), set2 should auto-fill to `TP3 - FP` so the header is
 * coherent without the user having to update both fields.
 *
 * In turning-point mode the relationship is bidirectional — typing
 * either set re-derives the other.
 *
 * The regex `/^SP\s*-\s*TP(\d+)$/i` matches `SP - TP<N>` (case-
 * insensitive, lenient on inner whitespace). The default placeholder
 * `SP - TPX` deliberately does NOT match (`TPX` is not a digit), so
 * the auto-prefill only fires after the user has chosen a real TP
 * number — it never overwrites the user's edits with TPX → FP garbage.
 *
 * Extracted from `AppApi.tsx:316`, `useCompetitionSystem.ts:679`, and
 * `usePhotoSessionOPFS.ts:355-356` so the contract can be unit-tested
 * once and the three call sites stay in lockstep.
 */

import { DEFAULT_TRACK_SET2_TITLE_RALLY, type TrackSetTitles } from './defaultTrackSetTitles';

/**
 * Match `SP - TP<N>` and capture the TP number, or null if no match.
 * Used by track-mode set1 edits to derive set2.
 */
export function matchSpTpTitle(title: string): string | null {
  const match = title.match(/^\s*SP\s*-\s*TP(\d+)\s*$/i);
  return match ? match[1] : null;
}

/**
 * Match `TP<N> - FP` and capture the TP number, or null if no match.
 * Used by turning-point-mode set2 edits to derive set1.
 */
export function matchTpFpTitle(title: string): string | null {
  const match = title.match(/^\s*TP(\d+)\s*-\s*FP\s*$/i);
  return match ? match[1] : null;
}

/**
 * Given a new set1 title, return the auto-derived set2 title or null
 * when the new title doesn't fit the `SP - TP<N>` pattern.
 *
 *   "SP - TP3"   → "TP3 - FP"
 *   "SP - TPX"   → null  (placeholder, not a real TP number)
 *   "SP-TP10"    → "TP10 - FP"  (lenient on whitespace)
 *   "Custom"     → null
 *
 * Callers should leave set2 untouched when this returns null, so the
 * user's deliberate overrides survive.
 */
export function deriveSet2FromSet1(set1Title: string): string | null {
  const num = matchSpTpTitle(set1Title);
  return num !== null ? `TP${num} - FP` : null;
}

/**
 * Given a new set2 title, return the auto-derived set1 title or null
 * when the new title doesn't fit the `TP<N> - FP` pattern.
 *
 * Used in turning-point mode where the relationship is bidirectional
 * (`usePhotoSessionOPFS.ts:355-372`). Track mode only does set1 → set2.
 */
export function deriveSet1FromSet2(set2Title: string): string | null {
  const num = matchTpFpTitle(set2Title);
  return num !== null ? `SP - TP${num}` : null;
}

/** `SP - TP3` or `VBT - OB 3`, each part in either wording: an ultralight title may use both. */
const LAA_SET1_TITLE = /^\s*(SP|VBT)\s*-\s*((?:TP|OB)\s?\d+)\s*$/i;

/**
 * The second title for a first one typed in the ultralight discipline, in the words it was
 * typed in, whatever the language of the page: `VBT - OB 3` gives `OB 3 - KBT` and `SP - TP3`
 * gives `TP3 - FP`. Null when it names no point, as with `deriveSet2FromSet1`.
 */
export function deriveLaaSet2FromSet1(set1Title: string): string | null {
  const [, start, point] = LAA_SET1_TITLE.exec(set1Title) ?? [];
  return start && point ? `${point.toUpperCase()} - ${start.toUpperCase() === 'VBT' ? 'KBT' : 'FP'}` : null;
}

/** Whether nobody typed the second title: it is the default, empty, or follows from the first one. */
const isAutomatic = ({ set1, set2 }: TrackSetTitles): boolean =>
  set2 === '' || set2 === DEFAULT_TRACK_SET2_TITLE_RALLY || set2 === deriveLaaSet2FromSet1(set1);

/**
 * What to store when the user types a title of a track sheet: that title, and after the first
 * one also the second when it follows from it. `titles` are the stored ones before the edit.
 *
 * By the rules of LAA (`laaRules`) a second title the user typed himself is never rewritten.
 * Rally replaces it, as it always has.
 */
export function titlesAfterEdit(
  titles: TrackSetTitles, setKey: keyof TrackSetTitles, title: string, laaRules = false,
): Partial<TrackSetTitles> {
  if (setKey === 'set2') return { set2: title };
  const derived = !laaRules ? deriveSet2FromSet1(title) : isAutomatic(titles) ? deriveLaaSet2FromSet1(title) : null;
  return { set1: title, ...(derived !== null && { set2: derived }) };
}
