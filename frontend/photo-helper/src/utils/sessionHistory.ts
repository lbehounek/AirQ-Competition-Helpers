/**
 * Undo and redo of what the user does with the sheets and Candidates (2026-12-31).
 *
 * WHY: the red X deleted a photo for good, "Shuffle" and "Apply to all" could not be
 * taken back, and Ctrl+Z did nothing.
 *
 * Each step remembers the session on its other side: for undo the one before the edit,
 * for redo the one after it. Sessions are never changed in place and share all the photos
 * an edit did not touch, so a remembered one costs almost nothing.
 *
 * Only the parts the user edits come back (`EDITED_PARTS`). The name of the competition
 * and what the map said about its letters stay as they are now.
 *
 * A change from the map ends the history (`afterForeignChange`): an older state would undo
 * a newer decision made there, and the next sync would do it again.
 *
 * Pure. `useSessionHistory` holds the state; `removedPhotoFiles` looks after the files.
 */
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { sameSetting, type CanvasState } from './canvasStatePatch';
import { withPlacedMarked } from './mapWaiting';

/** What was done. Each has a name for the user, `undo.step.<kind>` in the locales. */
export type StepKind =
  | 'add' | 'move' | 'swap' | 'place' | 'toSheet' | 'placeAll' | 'toTurning' | 'toTrack' | 'toTray' | 'delete' | 'deleteUnused'
  | 'noPhoto' | 'removeNoPhoto' | 'returnRemoved' | 'shuffle' | 'layout' | 'mode' | 'title'
  | 'edit' | 'applyToAll';

export interface HistoryStep {
  kind: StepKind;
  /** How many photos it was about, for the message. */
  count?: number;
  /** The kind of sheets photos were sent to, which may not be the one on screen. */
  mode?: ApiPhotoSession['mode'];
  /** For the message as well: the sheet it was about, and photos that stayed behind. */
  sheet?: 'set1' | 'set2';
  /** There was no free place for them. */
  left?: number;
  /** They were on the sheets of the other kind already. */
  already?: number;
  /** Steps with the same key made right after each other are one, see `MERGE_WITHIN_MS`. */
  mergeKey?: string;
}

export interface HistoryEntry extends HistoryStep {
  /** Unique in the page, so that a message can tell whether its step is still the last one. */
  id: number;
  /** When it was made, or last extended. */
  at: number;
  /** The session on the other side of the step. */
  session: ApiPhotoSession;
}

export interface SessionHistory {
  /** Oldest first; the last one is undone next. */
  undo: readonly HistoryEntry[];
  /** The last one is redone next. */
  redo: readonly HistoryEntry[];
}

export const EMPTY_HISTORY: SessionHistory = { undo: [], redo: [] };

/** Steps kept. The files of removed photos wait for as many, so it is not endless. */
export const HISTORY_LIMIT = 50;

/**
 * Edits of one photo by the same control closer than this are one step: a slider moved
 * by the keyboard stores a value with every press of the arrow.
 */
export const MERGE_WITHIN_MS = 1000;

/**
 * The parts of a session that come back. `mapPicks` is among them, because placing a photo
 * by hand also notes there that the wish of the map was answered.
 */
const EDITED_PARTS = [
  'sets', 'setsTrack', 'setsTurning', 'candidates', 'removedMapPhotos', 'mode', 'layoutMode', 'mapPicks',
] as const;

/** Add a step that led from `before` to the present. Whatever could be redone is gone. */
export function recordStep(
  history: SessionHistory, step: HistoryStep, before: ApiPhotoSession, id: number, now: number,
): SessionHistory {
  const last = history.undo.at(-1);
  // After an undo, the last step is an older one the user has already come back to.
  const continues = step.mergeKey !== undefined && last?.mergeKey === step.mergeKey
    && history.redo.length === 0 && now - last.at < MERGE_WITHIN_MS;
  const undo = continues
    ? [...history.undo.slice(0, -1), { ...last, at: now }]
    : [...history.undo, { ...step, id, at: now, session: before }].slice(-HISTORY_LIMIT);
  return { undo, redo: [] };
}

/**
 * `live` with the edited parts of `remembered`, as one more edit. Map photos this takes off
 * a sheet into Candidates are marked, see `withPlacedMarked`.
 */
export function restoreSession(live: ApiPhotoSession, remembered: ApiPhotoSession): ApiPhotoSession {
  const next: ApiPhotoSession = { ...live, version: live.version + 1, updatedAt: new Date().toISOString() };
  for (const part of EDITED_PARTS) {
    // Absent and `undefined` are not the same on disk, see `withoutTrayKeys`.
    if (remembered[part] === undefined) delete next[part];
    else Object.assign(next, { [part]: remembered[part] });
  }
  return withPlacedMarked(live, next);
}

/**
 * Take the last step back (`undo`), or make it again (`redo`). Null when there is none.
 * The step goes over to the other side with the session of now.
 */
export function takeStep(
  history: SessionHistory, direction: 'undo' | 'redo', live: ApiPhotoSession,
): { history: SessionHistory; session: ApiPhotoSession; step: HistoryEntry } | null {
  const step = history[direction].at(-1);
  if (!step) return null;
  const rest = history[direction].slice(0, -1);
  // Without the key: a step made again must not swallow the next edit.
  const crossed: HistoryEntry = { ...step, mergeKey: undefined, session: live };
  return {
    history: direction === 'undo'
      ? { undo: rest, redo: [...history.redo, crossed] }
      : { undo: [...history.undo, crossed], redo: rest },
    session: restoreSession(live, step.session),
    step,
  };
}

type Sheets = ApiPhotoSession['sets'] | undefined;

/** The same photo objects in the same order. */
const samePhotos = (a: readonly ApiPhoto[] = [], b: readonly ApiPhoto[] = []): boolean =>
  a === b || (a.length === b.length && a.every((photo, i) => photo === b[i]));

const sameSheets = (a: Sheets, b: Sheets): boolean =>
  a === b || (['set1', 'set2'] as const).every(key =>
    samePhotos(a?.[key]?.photos, b?.[key]?.photos) && (a?.[key]?.title ?? '') === (b?.[key]?.title ?? ''));

/** Whether the sheets, Candidates and the removed photos are the same in both. */
export function sameContent(a: ApiPhotoSession, b: ApiPhotoSession): boolean {
  return a.mode === b.mode && a.layoutMode === b.layoutMode
    && sameSheets(a.sets, b.sets) && sameSheets(a.setsTrack, b.setsTrack) && sameSheets(a.setsTurning, b.setsTurning)
    && samePhotos(a.candidates?.photos, b.candidates?.photos) && samePhotos(a.removedMapPhotos, b.removedMapPhotos);
}

/**
 * The history after a change the user did not make here. When it touched a photo, there is
 * none any more. When the map only noted what it wants, the note goes into every step, or
 * an undo would bring back the old one and the next sync would act on it.
 */
export function afterForeignChange(
  history: SessionHistory, before: ApiPhotoSession, after: ApiPhotoSession,
): SessionHistory {
  if (history.undo.length === 0 && history.redo.length === 0) return history;
  if (!sameContent(before, after)) return EMPTY_HISTORY;
  if (before.mapPicks === after.mapPicks) return history;
  const noted = (entry: HistoryEntry): HistoryEntry =>
    ({ ...entry, session: { ...entry.session, mapPicks: after.mapPicks } });
  return { undo: history.undo.map(noted), redo: history.redo.map(noted) };
}

/** All sessions an undo or a redo can bring back. */
export const rememberedSessions = (history: SessionHistory): ApiPhotoSession[] =>
  [...history.undo, ...history.redo].map(entry => entry.session);

/** The settings of a photo an edit really changes, in a fixed order; none = nothing to undo. */
export function changedSettings(before: CanvasState | undefined, patch: Partial<CanvasState>): string[] {
  return (Object.keys(patch) as Array<keyof CanvasState>)
    .filter(key => !sameSetting(before?.[key], patch[key]))
    .sort();
}
