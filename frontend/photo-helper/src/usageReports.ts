// Translates what Photo Helper knows into the values the statistics accept. The
// values themselves are closed unions in @airq/shared-usage: a file name, a
// title or an error message does not type-check there.

import { countBucket, secondsBucket, track, type EditTool, type UsageEvents } from '@airq/shared-usage';
import type { StartupFailure } from './hooks/useCompetitionSystem';
import { DEFAULT_CANVAS_STATE, type CanvasSetting, type CanvasState } from './utils/canvasStatePatch';

type AddedPhotos = UsageEvents['photos_added'];
type SheetMode = UsageEvents['mode_changed']['mode'];

const MODES: Record<'track' | 'turningpoint', SheetMode> = { track: 'track', turningpoint: 'turning' };

/** Tool behind each setting that can be applied to all photos at once. */
const SETTING_TOOLS: Record<CanvasSetting, EditTool> = {
  scale: 'zoom',
  brightness: 'brightness',
  contrast: 'contrast',
  sharpness: 'sharpness',
  'whiteBalance.temperature': 'white_balance',
  'whiteBalance.tint': 'white_balance',
};

/** Tool behind each stored field of a photo's edit. */
const FIELD_TOOLS: Record<keyof CanvasState, EditTool> = {
  position: 'position',
  scale: 'zoom',
  brightness: 'brightness',
  contrast: 'contrast',
  sharpness: 'sharpness',
  whiteBalance: 'white_balance',
  labelPosition: 'label_position',
  circle: 'circle',
};

/** Photos arrived; nothing is sent when every file was a duplicate. */
export function reportPhotosAdded(source: AddedPhotos['source'], count: number, to: AddedPhotos['to']): void {
  if (count > 0) track('photos_added', { source, count: countBucket(count), to });
}

/** The user switched between track and turning-point sheets. */
export function reportMode(mode: 'track' | 'turningpoint'): void {
  track('mode_changed', { mode: MODES[mode] });
}

/** No competition could be opened when the editor started. */
export function reportStartFailure(failure: StartupFailure): void {
  track('editor_start_failed', { kind: failure === 'not-found' ? 'not_found' : failure });
}

/** One setting, or the label corner, was copied to every photo. */
export function reportAppliedToAll(setting: CanvasSetting | 'labelPosition'): void {
  track('setting_applied_to_all', { tool: setting === 'labelPosition' ? 'label_position' : SETTING_TOOLS[setting] });
}

/** The answer to "your work is not saved, leave anyway?". */
export function reportLeaveChoice(choice: 'stay' | 'leave'): void {
  track('leave_unsaved_choice', { choice });
}

/** What the user did with the photos left over after an export. */
export function reportLeftovers(choice: 'delete' | 'keep', count: number): void {
  track('leftovers_choice', { choice, count: countBucket(count) });
}

/** Whether two stored values are the same; a missing one equals `null`. */
const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Tools whose stored value `patch` really changes, compared with `before`.
 *
 * The editor often saves the whole state although one value moved, so the keys
 * of a patch say nothing. A photo saved by an old version may lack a field;
 * writing its default is no edit. Zooming can also shift the picture, and that
 * shift is not reported as a move.
 *
 * Going back to the default is no edit either, by a slider or by a reset: it
 * throws a result away, and Reset would count as a use of every tool at once.
 */
export function editedTools(before: Partial<CanvasState>, patch: Partial<CanvasState>): EditTool[] {
  const known = { ...DEFAULT_CANVAS_STATE, ...before };
  const changed = (Object.keys(patch) as (keyof CanvasState)[]).filter(
    (field) => field in FIELD_TOOLS && !isSame(patch[field], known[field]),
  );
  return changed
    // Asked of all changes, before resets are left out: a zoom back to 100 %
    // shifts the picture, too.
    .filter((field) => field !== 'position' || !changed.includes('scale'))
    .filter((field) => !isSame(patch[field], DEFAULT_CANVAS_STATE[field]))
    .map((field) => FIELD_TOOLS[field]);
}

/** A tool was used on a photo; the caller sends each at most once per editing session. */
export function reportEdit(tool: EditTool): void {
  track('photo_edited', { tool });
}

/** `AspectRatioOption.id` in the form the statistics accept. */
const FORMATS: Readonly<Record<string, UsageEvents['pdf_export_started']['format']>> = {
  '4:3': 'four_three',
  '3:2': 'three_two',
  '16:9': 'sixteen_nine',
};

/**
 * Report one PDF export from start to end. Call it when the export really
 * starts, then exactly one of the two returned functions with its outcome.
 */
export function reportPdfExport(options: {
  mode: 'track' | 'turningpoint';
  layout: 'landscape' | 'portrait';
  ratioId: string;
  /** Number of photos on each sheet; an empty sheet is not printed. */
  sheets: readonly number[];
}): { finished: () => void; failed: (reason: UsageEvents['pdf_export_failed']['reason']) => void } {
  const startedAt = performance.now();
  const size = {
    sets: countBucket(options.sheets.filter((photos) => photos > 0).length),
    photos: countBucket(options.sheets.reduce((sum, photos) => sum + photos, 0)),
  };
  track('pdf_export_started', {
    mode: MODES[options.mode],
    layout: options.layout,
    format: FORMATS[options.ratioId] ?? 'four_three',
    ...size,
  });
  return {
    finished: () => track('pdf_export_finished', { ...size, seconds: secondsBucket(performance.now() - startedAt) }),
    failed: reportPdfFailure,
  };
}

/** An export was refused or broke off. The error's own text is never sent. */
export function reportPdfFailure(reason: UsageEvents['pdf_export_failed']['reason']): void {
  track('pdf_export_failed', { reason });
}
