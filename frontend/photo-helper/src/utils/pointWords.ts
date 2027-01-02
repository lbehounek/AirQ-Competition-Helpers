/**
 * What the points of a course are called on the screen and in the PDF. Labels are computed,
 * compared and stored as SP, TP n and FP in every discipline; a Czech user of the ultralight
 * discipline reads VBT, OB n and KBT (`shownPointName`). Translated here, at the very end.
 *
 * WHY not in `computeSheetLabels`: its labels are compared with the names the map sends
 * (`findLabelProblems`) and with what was printed before (`mapChanges`). Translated ones would
 * differ there after a mere change of the language.
 */
import { shownPointName, type Discipline } from '@airq/shared-discipline';
import type { ShellLocale } from '@airq/shared-shell/texts';
import type { SheetLabels } from './sheetLabels';

/** `{{sp}}`, `{{tp}}` and `{{fp}}` of texts that speak about the points in general. */
export type PointNames = Record<'sp' | 'tp' | 'fp', string>;

export interface PointWords {
  /** The label to show for a computed one. Numbers and letters of track photos stay. */
  shown: (label: string) => string;
  names: PointNames;
}

/** The words for a discipline and a language; the stored ones everywhere but in Czech ultralights. */
export function pointWordsOf(discipline: Discipline, locale: ShellLocale): PointWords {
  const shown = (label: string) => shownPointName(label, discipline, locale === 'cz' ? 'cs' : 'en');
  return { shown, names: { sp: shown('SP'), tp: shown('TP1').slice(0, -1), fp: shown('FP') } };
}

/** The labels of both sheets as they are printed. */
export const shownLabels = ({ set1, set2 }: Pick<SheetLabels, 'set1' | 'set2'>, { shown }: PointWords) =>
  ({ set1: set1.map(shown), set2: set2.map(shown) });
