/**
 * Check of the track sheets before the PDF is made: would a label be printed
 * twice, not at all, or without a line in the answer sheet of the judges?
 * The app used to print all three without a word (LPH-N04, UX-N03, 2026-12-29).
 */

import {
  PHOTO_LABELS_LETTERS,
  PHOTO_LABELS_NUMBERS,
} from '@airq/shared-discipline';
import { PM_PHOTO_ID_PREFIX } from '@airq/shared-handoff';
import type { ApiPhoto } from '../types/api';
import { computeSheetLabels, mapLetterOf, type SheetLabelsInput } from './sheetLabels';

/** One photo on a sheet, as the user can find it. */
export interface SheetPlace {
  setKey: 'set1' | 'set2';
  /** 1-based position on the sheet. */
  position: number;
  filename: string;
  /** What is printed on it; may be `''`. */
  label: string;
}

export interface LabelProblems {
  /** The same label on two or more photos, one entry per label. */
  duplicates: Array<{ label: string; places: SheetPlace[] }>;
  /** Photos printed without any label. */
  unlabelled: SheetPlace[];
  /**
   * Photos from the map without a letter the answer sheet has a line for. Always
   * empty while the letters of the map are not used at all: then the labels are
   * assigned here and there is nothing to disagree with.
   */
  notInAnswerSheet: SheetPlace[];
}

/** The problems of these sheets, or `null` when there is none to report. */
export function findLabelProblems(input: SheetLabelsInput): LabelProblems | null {
  // SP, TP1 ... FP cannot be missing or repeated, and turning-point photos are
  // not measured, so the answer sheet has no distance for them.
  if (input.mode === 'turningpoint') return null;

  const labels = computeSheetLabels(input);
  const mapUsesLetters = labels.usesMapLetters || (input.mapLabels?.length ?? 0) > 0;
  const lines: readonly string[] = input.onMap === 'numbers' ? PHOTO_LABELS_NUMBERS : PHOTO_LABELS_LETTERS;

  const byLabel = new Map<string, SheetPlace[]>();
  const unlabelled: SheetPlace[] = [];
  const notInAnswerSheet: SheetPlace[] = [];
  const check = (setKey: SheetPlace['setKey'], photos: readonly ApiPhoto[], printed: readonly string[]) => {
    photos.forEach((photo, index) => {
      const label = printed[index] ?? '';
      const place: SheetPlace = { setKey, position: index + 1, filename: photo.filename, label };
      if (label) byLabel.set(label, [...(byLabel.get(label) ?? []), place]);
      else unlabelled.push(place);
      if (mapUsesLetters && photo.id.startsWith(PM_PHOTO_ID_PREFIX) && !lines.includes(mapLetterOf(photo))) {
        notInAnswerSheet.push(place);
      }
    });
  };
  check('set1', input.set1.photos, labels.set1);
  if (!input.isPrecision) check('set2', input.set2.photos, labels.set2);

  const duplicates = [...byLabel]
    .filter(([, places]) => places.length > 1)
    .map(([label, places]) => ({ label, places }));
  return duplicates.length + unlabelled.length + notInAnswerSheet.length > 0
    ? { duplicates, unlabelled, notInAnswerSheet }
    : null;
}
