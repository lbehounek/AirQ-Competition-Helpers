import { PM_PHOTO_ID_PREFIX } from '@airq/shared-handoff';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { findLabelProblems, type LabelCheckInput, type LabelProblems } from './findLabelProblems';
import { allWaitingTrack, findWaitingTrackPhotos, type WaitingTrackPhotos } from './findWaitingTrackPhotos';
import { findWaitingTurningPhotos, type WaitingTurningPhotos } from './findWaitingTurningPhotos';
import { getGridCapacity } from './getGridCapacity';
import { trayWithoutOtherKind } from './mapWaiting';
import { computeSheetLabels } from './sheetLabels';

/** Free cells on the first sheet although the second one is in use. */
export interface FreeCells {
  count: number;
}

/** A photo on a sheet as the user can find it: the label tells which cell it is. */
export interface PrintedPhoto {
  photo: ApiPhoto;
  /** As computed, see `PointWords.shown`; may be `''`. */
  label: string;
}

/** A title that still has the placeholder in it. */
export interface UnfinishedTitle {
  setKey: 'set1' | 'set2';
  title: string;
}

/**
 * Everything the user is asked about before a PDF, in one question.
 *
 * Two weights. `turning`, `track` and `labels` are contradictions between the sheets and
 * the map or the answer sheet: they are asked before every PDF. `tray`, `freeCells`, `titles`
 * and `uncircled` may well be on purpose, so once accepted they are not asked again until they
 * change; a question that always comes is a question that is clicked away.
 */
export interface PdfCheck {
  /** Turning points that are missing or that the map does not know; null = nothing. */
  turning: WaitingTurningPhotos | null;
  /** Track photos of the map that are missing; null = nothing. */
  track: WaitingTrackPhotos | null;
  labels: LabelProblems | null;
  /** Other photos in Candidates that this PDF will not have. */
  tray: ApiPhoto[];
  freeCells: FreeCells | null;
  titles: UnfinishedTitle[];
  /**
   * Track photos without a circle around the object. Only by the rules of LAA ČR, which say
   * that it should be there (art. 2.8.7(a)); always empty in other disciplines.
   */
  uncircled: PrintedPhoto[];
}

/** What stands in a new competition for the point where the route is split. */
const TITLE_PLACEHOLDER = /\bTPX\b/i;
/** The same where turning points are also called OB. */
const LAA_TITLE_PLACEHOLDER = /\b(?:TPX|OBX)\b/i;

/** What to fill in in these titles, each of it once: `TPX`, in ultralights `OBX` or both. */
export const placeholdersIn = (titles: readonly string[]): string =>
  [...new Set(titles.flatMap(title => LAA_TITLE_PLACEHOLDER.exec(title)?.[0].toUpperCase() ?? []))].join(', ');

/** Ids of all photos the part about turning points is about. */
const questionedTurning = ({ ids, onTrackSheets, removed, unreadable, unmarked }: WaitingTurningPhotos): string[] =>
  [...ids, ...onTrackSheets, ...removed, ...unreadable.map(p => p.id), ...unmarked];

/**
 * Photos in Candidates that nobody has decided about: neither put aside by hand (marked
 * as rejected, or a photo of the map taken off a sheet of this kind), nor listed already
 * as missing, nor meant for the other kind of sheet, whose PDF is still to come.
 */
function leftInTray(session: ApiPhotoSession, listed: ReadonlySet<string>): ApiPhoto[] {
  return trayWithoutOtherKind(session, session.mode)
    .filter(p => p.flag !== 'reject' && p.keptOff !== session.mode && !listed.has(p.id));
}

/**
 * Empty cells in the middle of the printed route. Cells after the last photo are normal;
 * the first sheet followed by a used second one is where a photo was probably forgotten.
 * When the map has split the photos between the sheets, the gap is its decision.
 */
function findFreeCells(session: ApiPhotoSession, isPrecision: boolean): FreeCells | null {
  if (isPrecision) return null; // Has one sheet only.
  const { set1, set2 } = session.sets;
  const splitByHand = set2.photos.some(p => !p.id.startsWith(PM_PHOTO_ID_PREFIX));
  const count = getGridCapacity(session, isPrecision) - set1.photos.length;
  return splitByHand && count > 0 ? { count } : null;
}

/** The photos on the printed sheets of `session` with their labels, sheet 1 first. */
function printedPhotos({ sets }: ApiPhotoSession, isPrecision: boolean, input: LabelCheckInput): PrintedPhoto[] {
  const labels = computeSheetLabels(input);
  return (isPrecision ? ['set1'] as const : ['set1', 'set2'] as const).flatMap(setKey =>
    sets[setKey].photos.map((photo, i) => ({ photo, label: labels[setKey][i] ?? '' })));
}

/** Whether the circle is drawn on the photo. The same condition as in the PDF. */
const hasCircle = ({ canvasState }: ApiPhoto): boolean => Boolean(canvasState?.circle?.visible);

/**
 * The whole check of `session` as it would be printed now; `input` is what its labels come
 * from. `laaRules` adds what only the rules of LAA ČR ask for.
 */
export function checkBeforePdf(session: ApiPhotoSession, isPrecision: boolean, input: LabelCheckInput, laaRules = false): PdfCheck {
  const turningPoints = session.mode === 'turningpoint';
  const turning = turningPoints ? findWaitingTurningPhotos(session, isPrecision) : null;
  const track = turningPoints ? null : findWaitingTrackPhotos(session, isPrecision);
  const turningIds = turning ? questionedTurning(turning) : [];
  const placeholder = laaRules ? LAA_TITLE_PLACEHOLDER : TITLE_PLACEHOLDER;
  const trackIds = track ? allWaitingTrack(track).map(p => p.id) : [];
  return {
    turning: turningIds.length > 0 ? turning : null,
    track: trackIds.length > 0 ? track : null,
    labels: findLabelProblems(input),
    tray: leftInTray(session, new Set([...turningIds, ...trackIds])),
    freeCells: findFreeCells(session, isPrecision),
    // An empty sheet is not printed, and precision has no second one.
    titles: (isPrecision ? ['set1'] as const : ['set1', 'set2'] as const)
      .filter(key => session.sets[key].photos.length > 0 && placeholder.test(session.sets[key].title))
      .map(setKey => ({ setKey, title: session.sets[setKey].title })),
    uncircled: laaRules && !turningPoints
      ? printedPhotos(session, isPrecision, input).filter(({ photo }) => !photo.isPlaceholder && !hasCircle(photo))
      : [],
  };
}

/**
 * One key per thing in the check. An answer agrees to these keys and nothing beyond them,
 * so whatever turns up later is asked about again.
 * `notes` are the keys that stay agreed to for the next PDF, `warnings` the others.
 */
export function keysOfCheck(check: PdfCheck, session: Pick<ApiPhotoSession, 'id' | 'mode'>): { warnings: string[]; notes: string[] } {
  const note = (what: string) => `${session.id}/${session.mode}/${what}`;
  return {
    warnings: [
      ...(check.turning ? questionedTurning(check.turning).map(id => `turning/${id}`) : []),
      ...(check.track ? allWaitingTrack(check.track).map(p => `track/${p.id}`) : []),
      // As a whole: agreed to a list of labels that is no longer the same, ask again. Plain
      // data built by one function, so the order of its keys is always the same.
      ...(check.labels ? [`labels/${session.mode}/${JSON.stringify(check.labels)}`] : []),
    ],
    notes: [
      // Whoever agreed that a photo of the map stays in Candidates has agreed to the photo:
      // when the map stops sending it, it is an ordinary one there and no news.
      ...[...check.tray.map(p => p.id), ...(check.turning?.ids ?? []), ...(check.track?.inTray ?? []).map(p => p.id)]
        .map(id => note(`tray/${id}`)),
      ...(check.freeCells ? [note(`free/${check.freeCells.count}`)] : []),
      ...check.titles.map(({ setKey, title }) => note(`title/${setKey}/${title}`)),
      ...check.uncircled.map(({ photo }) => note(`circle/${photo.id}`)),
    ],
  };
}

/** The check of the sheets of one kind, with what the question needs to show it. */
export interface PdfCheckPart {
  kind: ApiPhotoSession['mode'];
  check: PdfCheck;
  keys: ReturnType<typeof keysOfCheck>;
  /** Photos of `check.turning.unmarked` as the user can find them. */
  unmarked: PrintedPhoto[];
}

/** The check of the sheets on screen in `session`; for the other kind pass `sessionShowing`. */
export function checkPart(session: ApiPhotoSession, isPrecision: boolean, input: LabelCheckInput, laaRules = false): PdfCheckPart {
  const check = checkBeforePdf(session, isPrecision, input, laaRules);
  const unknown = new Set(check.turning?.unmarked);
  return {
    kind: session.mode,
    check,
    keys: keysOfCheck(check, session),
    // The label tells which cell it is: a file name is not visible on the sheet.
    unmarked: printedPhotos(session, isPrecision, input).filter(({ photo }) => unknown.has(photo.id)),
  };
}

/**
 * Photos left over in the tray for a PDF with these parts. The tray is one for both kinds
 * of sheets, so a photo missing in both parts is listed once.
 */
export const trayOf = (parts: readonly PdfCheckPart[]): ApiPhoto[] =>
  [...new Map(parts.flatMap(({ check }) => check.tray).map(p => [p.id, p])).values()];

/** Whether something in the check is not among what the user has agreed to. */
export function needsAnswer(keys: ReturnType<typeof keysOfCheck>, agreed: ReadonlySet<string>): boolean {
  return [...keys.warnings, ...keys.notes].some(key => !agreed.has(key));
}

/**
 * What of `agreed` still holds in `session`: a note of this kind of sheets that is not
 * there any more is forgotten, so that it is asked about when it comes back, for example
 * by an undo. Notes of the other kind stay, they cannot be seen from here.
 * Returns the same set when nothing goes, so that it can be compared.
 */
export function stillAgreed(
  agreed: ReadonlySet<string>, notes: readonly string[], session: Pick<ApiPhotoSession, 'id' | 'mode'>,
): ReadonlySet<string> {
  const here = `${session.id}/${session.mode}/`;
  const now = new Set(notes);
  const kept = [...agreed].filter(key => now.has(key) || !key.startsWith(here));
  return kept.length === agreed.size ? agreed : new Set(kept);
}

/** Where "Add them" leads: to Candidates when something waits there, else to the sheets. */
export function placeToFix({ turning, track, tray }: PdfCheck): 'tray' | 'sheets' {
  return tray.length > 0 || Boolean(track?.inTray.length) || Boolean(turning?.ids.length) ? 'tray' : 'sheets';
}

/**
 * The same for a PDF with several parts: also which sheets to show. The ones on screen
 * when there is something to do on them, else those with the finding. Leftovers in the
 * tray belong to no kind and move nobody away from his sheets.
 */
export function whereToFix(
  parts: readonly PdfCheckPart[], onScreen: PdfCheckPart['kind'],
): { kind: PdfCheckPart['kind']; place: ReturnType<typeof placeToFix> } {
  const found = parts.filter(({ check }) => check.turning || check.track || check.labels || check.freeCells || check.titles.length > 0 || check.uncircled.length > 0);
  const part = found.find(({ kind }) => kind === onScreen) ?? found[0];
  if (!part) return { kind: onScreen, place: 'tray' };
  return { kind: part.kind, place: placeToFix(part.check) };
}

/** True when nothing is missing and the user can only correct what is on the sheets. */
export const isOnlyToCorrect = ({ turning, track, tray, freeCells }: PdfCheck): boolean =>
  track === null && tray.length === 0 && freeCells === null
  && (turning === null || turning.ids.length + turning.onTrackSheets.length + turning.removed.length + turning.unreadable.length === 0);
