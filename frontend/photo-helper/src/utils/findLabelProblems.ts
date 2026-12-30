/**
 * Check of the sheets before the PDF is made. Track sheets: would a label be printed
 * twice, not at all, or against the wrong or an empty line of the answer sheet?
 * Turning points: does the label say another point than the name of the photo?
 * The app used to print all of it without a word (LPH-N04, UX-N03, 2026-12-29).
 */

import {
  PHOTO_LABELS_LETTERS,
  PHOTO_LABELS_NUMBERS,
} from '@airq/shared-discipline';
import type { ApiPhoto, MapPickMemory } from '../types/api';
import { computeSheetLabels, isMapPhoto, mapLetterOf, type SheetLabelsInput } from './sheetLabels';

export interface LabelCheckInput extends SheetLabelsInput {
  /** `session.mapNotMeasured`: map photos the answer sheet has no distance for. */
  notMeasured?: readonly string[];
  /** `session.mapPicks`: the label the name of a turning point asks for. */
  mapPicks?: readonly MapPickMemory[];
}

/** One photo on a sheet, as the user can find it. */
export interface SheetPlace {
  setKey: 'set1' | 'set2';
  /** 1-based position on the sheet. */
  position: number;
  filename: string;
  /** What is printed on it; may be `''`. */
  label: string;
  /** The label its name asks for, when that is another one. */
  named?: string;
}

export interface LabelProblems {
  /** The same label on two or more photos, one entry per label. */
  duplicates: Array<{ label: string; places: SheetPlace[] }>;
  /**
   * Photos printed without any label: photos of the map that have none there while
   * the map uses labels, and photos past the end of the alphabet.
   */
  unlabelled: SheetPlace[];
  /** Photos whose label from the map has no line in the answer sheet of this discipline. */
  notInAnswerSheet: SheetPlace[];
  /**
   * Photos the map does not measure (any more): turned into a turning-point photo
   * after they had been placed here. The line of their label is empty.
   */
  notMeasured: SheetPlace[];
  /**
   * Photos printed with the label of a map marker that has no photo. Right when it
   * is the photo of that marker, which only the user knows. Reported only when the
   * sheets also hold photos from the map: without them the user labels everything by
   * the order of the sheets, on purpose, and asking each time would teach him to
   * click the question away.
   */
  onMarker: SheetPlace[];
  /**
   * Turning points printed with the label of another point than the one in their name on
   * the map. Labels go by the place, so one photo too many, one missing or one in a wrong
   * place shifts all that follow, and nothing on the sheet looks wrong (2026-12-30).
   *
   * WHY checked here, on the sheets as they are, and not only when a sync changes them:
   * a change can be forgotten (the page is loaded again) or come from the map alone (the
   * photo is renamed there). Only the name counts, never the place where the photo was
   * taken (docs/RALLY_TP_PHOTOS.md); a name that says no point is not reported.
   */
  otherPoint: SheetPlace[];
}

const NO_PROBLEMS: LabelProblems =
  { duplicates: [], unlabelled: [], notInAnswerSheet: [], notMeasured: [], onMarker: [], otherPoint: [] };

/** Turning points whose printed label is not the one their name asks for. */
function findOtherPoints(input: LabelCheckInput): SheetPlace[] {
  const labels = computeSheetLabels(input);
  const named = new Map((input.mapPicks ?? []).flatMap(({ photoId, sent, pointLabel }) =>
    (sent && pointLabel !== undefined ? [[photoId, pointLabel] as const] : [])));
  return (input.isPrecision ? ['set1'] as const : ['set1', 'set2'] as const).flatMap(setKey =>
    input[setKey].photos.flatMap((photo, index) => {
      const label = labels[setKey][index] ?? '';
      const asked = named.get(photo.id);
      return asked === undefined || asked === label
        ? [] : [{ setKey, position: index + 1, filename: photo.filename, label, named: asked }];
    }));
}

/** The problems of these sheets, or `null` when there is none to report. */
export function findLabelProblems(input: LabelCheckInput): LabelProblems | null {
  // SP, TP1 ... FP cannot be missing or repeated, and turning-point photos are
  // not measured, so the answer sheet has no distance for them.
  if (input.mode === 'turningpoint') {
    const otherPoint = findOtherPoints(input);
    return otherPoint.length > 0 ? { ...NO_PROBLEMS, otherPoint } : null;
  }

  const labels = computeSheetLabels(input);
  const lines: readonly string[] = input.onMap === 'numbers' ? PHOTO_LABELS_NUMBERS : PHOTO_LABELS_LETTERS;

  const markerLabels = new Set(labels.usesMapLetters ? input.markerLabels : []);
  const withoutDistance = new Set(input.notMeasured);

  const byLabel = new Map<string, SheetPlace[]>();
  const unlabelled: SheetPlace[] = [];
  const notInAnswerSheet: SheetPlace[] = [];
  const notMeasured: SheetPlace[] = [];
  const onMarker: SheetPlace[] = [];
  const check = (setKey: SheetPlace['setKey'], photos: readonly ApiPhoto[], printed: readonly string[]) => {
    photos.forEach((photo, index) => {
      const label = printed[index] ?? '';
      const place: SheetPlace = { setKey, position: index + 1, filename: photo.filename, label };
      if (label) byLabel.set(label, [...(byLabel.get(label) ?? []), place]);
      else unlabelled.push(place);
      const mapLetter = mapLetterOf(photo);
      if (mapLetter && !lines.includes(mapLetter)) notInAnswerSheet.push(place);
      if (isMapPhoto(photo) && withoutDistance.has(photo.id)) notMeasured.push(place);
      if (markerLabels.has(label)) onMarker.push(place);
    });
  };
  check('set1', input.set1.photos, labels.set1);
  if (!input.isPrecision) check('set2', input.set2.photos, labels.set2);

  const duplicates = [...byLabel]
    .filter(([, places]) => places.length > 1)
    .map(([label, places]) => ({ label, places }));
  const problems: LabelProblems = { duplicates, unlabelled, notInAnswerSheet, notMeasured, onMarker, otherPoint: [] };
  return Object.values(problems).some(list => list.length > 0) ? problems : null;
}

/** True when both list the same photos for the same reasons. */
export function sameLabelProblems(a: LabelProblems | null, b: LabelProblems | null): boolean {
  // Plain data built by the one function above, so the key order is always the same.
  return JSON.stringify(a) === JSON.stringify(b);
}
