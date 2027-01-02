/**
 * Titles of the track sheets as they are shown and printed.
 *
 * A title is stored and printed as it was typed, with one exception: a default title nobody
 * has touched. It is stored as `SP - TPX` in every discipline and language, and a Czech user
 * of the ultralight discipline reads it as `VBT - OBX`.
 *
 * WHY not stored in his words: the start page creates competitions as well, and the language
 * and the discipline can change later. An untouched title then always follows both, nothing
 * stored has to be rewritten, and what the user typed is never mistaken for a default.
 */
import {
  DEFAULT_TRACK_SET1_TITLE_PRECISION, DEFAULT_TRACK_SET1_TITLE_RALLY, DEFAULT_TRACK_SET2_TITLE_RALLY, type TrackSetTitles,
} from './defaultTrackSetTitles';
import type { PointNames } from './pointWords';

/** One title in the words of the reader: only an untouched `SP - TPX` or `TPX - FP` changes. */
export function shownTitle(title: string, { sp, tp, fp }: PointNames): string {
  if (title === DEFAULT_TRACK_SET1_TITLE_RALLY) return `${sp} - ${tp}X`;
  if (title === DEFAULT_TRACK_SET2_TITLE_RALLY) return `${tp}X - ${fp}`;
  return title;
}

/**
 * Titles of both sheets in the words of the reader. `SP - FP` is the default of precision
 * flying, which a competition keeps when its discipline is changed. Somebody may also type it,
 * so it counts as untouched only with the empty second title it was created with.
 */
export function shownTitles({ set1, set2 }: TrackSetTitles, names: PointNames): TrackSetTitles {
  return set1 === DEFAULT_TRACK_SET1_TITLE_PRECISION && set2 === ''
    ? { set1: `${names.sp} - ${names.fp}`, set2 }
    : { set1: shownTitle(set1, names), set2: shownTitle(set2, names) };
}
