// Wire-format type definitions. Anything not declared here SHOULD NOT
// appear in either handoff JSON file — if it does, the reader's guard
// will drop the offending entry.
//
// Keep these types narrow and forward-compatible:
//   - "Optional" fields use `?:` rather than `T | null` so the JSON
//     stays clean (no explicit nulls).
//   - `label` is intentionally typed as `string`, NOT as the project's
//     PhotoLabel union, so a future addition to the label set doesn't
//     break readers running on an older bundle.
//   - `flag` is a closed `WireFlag` union — the cross-app vocabulary
//     must agree, so a typo in one app must compile-fail in the other.

/**
 * Closed enum of valid flag values on the wire.
 *
 * Bare `pick` is RETAINED for backward compatibility with `map-picks.json`
 * files written before the pick/track split — a v1 file's `flag: 'pick'`
 * must still validate. New writes emit the categorized `pick-track` /
 * `pick-turning`; the reader normalizes a legacy bare `pick` to `pick-track`.
 */
export type WireFlag = 'pick' | 'pick-track' | 'pick-turning' | 'neutral' | 'reject';

/**
 * One row in `map-picks.json` — photo-map-culling's outgoing handoff
 * from map-corridors. The `photoId` is `pm-` prefixed by construction
 * (see PM_PHOTO_ID_PREFIX); the reader on the photo-helper side filters
 * by this prefix and never touches photo-helper-owned candidates.
 */
export interface MapPickEntry {
  photoId: string;
  filename: string;
  /**
   * 'neutral' is materialized at write time (PhotoMarker stores flag
   * only for 'pick'/'reject'; absent flag means neutral). The reader
   * gets an explicit value — simpler than branching on absence.
   */
  flag: WireFlag;
  gps?: {
    capturedAt?: {
      lng: number;
      lat: number;
      altitude?: number;
      timestamp?: string;
    };
    subjectAt?: { lng: number; lat: number };
  };
  /** Letter or number of the photo. The map owns it: absent = the photo has none. */
  label?: string;
  /**
   * ISO 8601: when the label last changed on the map. Informative; the editor
   * always takes the label of the file, so nothing compares these times.
   */
  labelUpdatedAt?: string;
  /**
   * Target print sheet within the photo's discipline, when the user has
   * designated a "set break" turning point in map-corridors. `set1` = photo
   * belongs before the break in route order; `set2` = from it on. The editor
   * routes the photo into that sheet (overflow → candidate tray) instead of
   * its default `set1 → set2 → tray` capacity fill. Absent = no break chosen,
   * precision (single-set), or a photo whose set is not known (a turning-point
   * photo whose name does not say its point) → editor uses the default fill. See
   * docs/photo-map-culling/set-split-suggestion-plan.md.
   */
  set?: 'set1' | 'set2';
  /**
   * Turning-point photos only: which waypoint of the route the photo is filed under by
   * its name, 0 = SP. The editor puts the photo at its place on the page by it, because
   * the labels SP, TP1 … FP go by the place (2026-12-30: the alphabet, in which `fp`
   * comes before `sp`, shifted all of them). Absent = the name does not say it, or the
   * file is older. Never read from where the photo was taken (docs/RALLY_TP_PHOTOS.md).
   */
  point?: number;
  /**
   * The label printed for that waypoint when every point has its photo: `SP`, `TP4`, `FP`.
   * Sent and not worked out from `point`, because a route can hold other points too.
   */
  pointLabel?: string;
}

export interface MapPicksFile {
  version: 1;
  updatedAt: string;
  picks: MapPickEntry[];
  /**
   * Labels of map photos that are not in `picks` (neutral ones), photoId -> label.
   * The editor may still have such a photo on a sheet. When the field is there, a
   * photo found neither here nor in `picks` has no label; files written before
   * 2026-12-29 lack the field and say nothing about those photos.
   */
  otherLabels?: Record<string, string>;
  /**
   * Labels of markers WITHOUT a photo (placed by a click or imported). They have a
   * line in the answer sheet like any photo, so the editor has to know them; until
   * 2026-12-29 it printed the same letters on other photos without a word. Absent
   * in older files, which means "not known", not "none".
   */
  markerLabels?: string[];
}
