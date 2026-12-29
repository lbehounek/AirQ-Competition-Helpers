/**
 * The label printed on every photo of both sheets. The ONLY place that decides
 * it: the grid, the edit dialog and the PDF all take the result of
 * `computeSheetLabels`. Until 2026-12-29 each had its own rule, so the screen
 * showed `A B C` while the PDF printed the letters of the map (UX-N02, LPH-07).
 */

import {
  PHOTO_LABELS_LETTERS,
  PHOTO_LABELS_NUMBERS,
  type LabelingMode,
} from '@airq/shared-discipline';
import { PM_PHOTO_ID_PREFIX } from '@airq/shared-handoff';
import { generateTurningPointLabels } from './imageProcessing';
import type { ApiPhoto, ApiPhotoSet } from '../types/api';

export interface SheetLabelsInput {
  mode: 'track' | 'turningpoint';
  /** Precision prints one sheet; whatever the second set still holds is ignored. */
  isPrecision: boolean;
  set1: ApiPhotoSet;
  set2: ApiPhotoSet;
  /** Letters or numbers, as chosen in the editor. Applies while the map gave none. */
  chosen: LabelingMode;
  /** What the map labels photos with; follows from the discipline. */
  onMap: LabelingMode;
  /** `session.mapLabels`: letters in use on the map, also by photos not on the sheets. */
  mapLabels?: readonly string[];
}

export interface SheetLabels {
  /**
   * One label per cell of the sheet: the photos first, then the empty cells, which
   * show what a photo dropped there would get. No entry or `''` = no label.
   */
  set1: string[];
  set2: string[];
  /** The map gave a letter to at least one photo of these sheets. */
  usesMapLetters: boolean;
}

const ALPHABET: Record<LabelingMode, readonly string[]> = {
  letters: PHOTO_LABELS_LETTERS,
  numbers: PHOTO_LABELS_NUMBERS,
};

/** The letter the map gave the photo, `''` when none. Only map photos can have one. */
export function mapLetterOf(photo: ApiPhoto): string {
  // `?.`: sessions of old versions may lack the key.
  return photo.id.startsWith(PM_PHOTO_ID_PREFIX) ? photo.label?.trim() ?? '' : '';
}

/**
 * Labels of both sheets.
 *
 * Turning points are purely positional (SP, TP1 ... FP). That is deliberate: they
 * name the place in the sequence, not the photo, and a letter from the map would
 * break the numbering around it.
 *
 * Track, no letters from the map: positional, set 2 continues after set 1.
 *
 * Track with letters from the map: such a letter always wins, because the answer
 * sheet of the judges is printed from it. The other photos get, in sheet order,
 * the next label the map does NOT use. That includes letters of photos which are
 * not on these sheets: they have a line in the answer sheet too, and a photo added
 * here by hand would be judged by it. Empty cells then promise nothing, since the
 * label depends on which photo comes there.
 *
 * Past the end of the alphabet the label is `''`; `findLabelProblems` reports it.
 */
export function computeSheetLabels(input: SheetLabelsInput): SheetLabels {
  const photos1 = input.set1.photos;
  const photos2 = input.isPrecision ? [] : input.set2.photos;

  if (input.mode === 'turningpoint') {
    return { ...generateTurningPointLabels(photos1.length, photos2.length), usesMapLetters: false };
  }

  const lettersOnSheets = [...photos1, ...photos2].map(mapLetterOf).filter(letter => letter !== '');
  if (lettersOnSheets.length === 0) {
    const alphabet = ALPHABET[input.chosen];
    /** Labels from `offset` on: at least one per photo, then for the empty cells. */
    const cells = (count: number, offset: number): string[] =>
      Array.from({ length: Math.max(count, alphabet.length - offset) }, (_, i) => alphabet[offset + i] ?? '');
    return {
      set1: cells(photos1.length, 0),
      set2: input.isPrecision ? [] : cells(photos2.length, photos1.length),
      usesMapLetters: false,
    };
  }

  const taken = new Set([...lettersOnSheets, ...(input.mapLabels ?? [])]);
  const free = ALPHABET[input.onMap].filter(label => !taken.has(label));
  let used = 0;
  const labelOf = (photo: ApiPhoto): string => mapLetterOf(photo) || (free[used++] ?? '');
  // Set 1 first: the free labels are handed out in the order of the sheets.
  const set1 = photos1.map(labelOf);
  const set2 = photos2.map(labelOf);
  return { set1, set2, usesMapLetters: true };
}
