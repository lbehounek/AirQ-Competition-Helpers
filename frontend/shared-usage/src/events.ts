// The closed list of what the web apps may report. docs/analytics.md explains
// each entry and the question it answers; a test keeps the two in step.
//
// Rules for a new entry:
//  - it records a DECISION or an OUTCOME, not every click;
//  - every value is a literal from a closed union, counts are buckets. `string`
//    and `number` are not allowed here, so a competition name, a file name, an
//    id, a coordinate or an error message cannot be passed by accident;
//  - values are lower-case words joined by `_`: the relay drops anything else.
//
// Which app sent it is known from the page address, so names shared by several
// apps (save_failed, competition_created, ...) carry no "app" key.

import type { CountBucket, SecondsBucket } from './buckets';

/** No data: `track('competition_selected')`. */
type None = undefined;

/** Editing tools of Photo Helper, one per group of controls. */
export type EditTool =
  | 'position' | 'zoom' | 'brightness' | 'contrast' | 'sharpness'
  | 'white_balance' | 'circle' | 'label_position';

/** What was on the map when the user left it. */
type MapContents = {
  photos: CountBucket;
  picked: CountBucket;
  ground_signs: CountBucket;
};

export interface UsageEvents {
  // --- several apps ------------------------------------------------------
  competition_created: { total: CountBucket };
  competition_selected: None;
  competition_deleted: None;
  cleanup_offered: { count: CountBucket };
  cleanup_confirmed: { count: CountBucket; result: 'ok' | 'partial' };
  cleanup_cancelled: { at: 'banner' | 'dialog' };
  save_failed: None;
  save_retried: None;
  save_recovered: None;
  leave_unsaved_choice: { choice: 'stay' | 'leave' | 'retry' };
  /** `auto`: from the offer shown to a new user, `manual`: from the ? button. */
  tour_started: { tour: 'main' | 'editor' | 'drawing'; start: 'auto' | 'manual' };
  tour_finished: { tour: 'main' | 'editor' | 'drawing' };
  /** `seen`: how many steps had been shown when the user closed the tour. */
  tour_skipped: { tour: 'main' | 'editor' | 'drawing'; seen: CountBucket };

  // --- start page --------------------------------------------------------
  language_changed: { language: 'cz' | 'en' };
  app_opened: { app: 'photo_helper' | 'map_corridors'; discipline: DisciplineName };
  discipline_changed: { discipline: DisciplineName };
  recovery_shown: { cause: 'damaged' | 'missing'; count: CountBucket };
  list_load_failed: None;
  competition_action_failed: { action: 'create' | 'select' | 'delete' | 'discipline' };
  browser_unsupported: None;

  // --- Map Corridors -----------------------------------------------------
  route_imported: { format: 'kml' | 'gpx' | 'other'; warnings: CountBucket };
  route_refused: {
    format: 'kml' | 'gpx' | 'other';
    reason: 'read' | 'app' | 'damaged' | 'no_track' | 'build' | 'storage';
  };
  map_style_changed: {
    style:
      | 'esri_streets' | 'esri_satellite' | 'mapbox_streets' | 'mapbox_satellite'
      | 'mapy_basic' | 'mapy_aerial';
  };
  marker_added: { kind: 'photo' | 'ground' };
  ground_sign_changed: { sign: GroundSign };
  map_photos_added: { count: CountBucket; without_gps: CountBucket };
  map_photos_refused: { count: CountBucket; reason: 'heic' | 'corrupt' | 'unsupported' | 'storage' | 'read' };
  map_photo_flagged: { flag: 'track' | 'turning' | 'reject' };
  map_sent_to_editor: MapContents;
  map_closed: MapContents;
  variants_compared: { count: CountBucket };
  set_break_changed: { state: 'set' | 'cleared' };
  first_mile_option_changed: { state: 'on' | 'off' };
  map_exported: { kind: 'kml' | 'map_print' | 'answer_sheet'; result: 'ok' | 'failed' };
  session_load_failed: { kind: 'damaged' | 'unavailable' };
  session_load_choice: { choice: 'retry' | 'start_empty' };

  // --- Photo Helper ------------------------------------------------------
  photos_added: { source: 'import' | 'paste' | 'drop' | 'tray' | 'map'; count: CountBucket; to: 'set' | 'tray' };
  mode_changed: { mode: 'track' | 'turning' };
  layout_changed: { layout: 'landscape' | 'portrait' };
  sets_shuffled: None;
  set_overfilled: { sets: CountBucket };
  photo_edited: { tool: EditTool };
  setting_applied_to_all: { tool: EditTool };
  pdf_export_started: {
    mode: 'track' | 'turning' | 'both';
    layout: 'landscape' | 'portrait';
    format: 'four_three' | 'three_two' | 'sixteen_nine';
    sets: CountBucket;
    photos: CountBucket;
  };
  pdf_export_finished: { sets: CountBucket; photos: CountBucket; seconds: SecondsBucket };
  pdf_export_failed: { reason: 'overfilled' | 'app' | 'photos' | 'other' };
  editor_start_failed: { kind: 'not_found' | 'unreadable' | 'unsupported' | 'storage' };
  editor_start_retried: None;
}

/** The three disciplines, as `Discipline` of shared-discipline names them. */
export type DisciplineName = 'rally' | 'precision' | 'ul';

/** Ground signs of the FAI rules and of the LAA catalogue for ultralights, as Map Corridors stores them, in lower case. */
export type GroundSign =
  | 'letter_a' | 'letter_c' | 'letter_e' | 'letter_f' | 'letter_g' | 'letter_i'
  | 'letter_k' | 'letter_l' | 'letter_o' | 'letter_p' | 'letter_r' | 'letter_s'
  | 'parallelogram' | 'pi' | 'crossed_legs' | 'triangle' | 'square_diagonal'
  | 'split_rect' | 'figure_8' | 'small_triangle' | 'three_bars'
  | 'triangle_on_line' | 'perpendicular' | 'wang' | 'slanted_cross' | 'hook'
  | 'letter_m' | 'letter_n' | 'letter_v' | 'letter_z' | 'hash';
