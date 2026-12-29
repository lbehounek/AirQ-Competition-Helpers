import type { ApiPhoto, ApiPhotoSet } from '../types/api';
import type { SheetLabels } from './sheetLabels';

export type PdfSetsInput = {
  isPrecision: boolean;
  set1: ApiPhotoSet;
  set2: ApiPhotoSet;
  /** Result of `computeSheetLabels` for the same sets, the one the screen shows. */
  labels: Pick<SheetLabels, 'set1' | 'set2'>;
};

export type LabeledPhoto = ApiPhoto & { label: string };
export type LabeledSet = ApiPhotoSet & { photos: LabeledPhoto[] };

export type PdfSetsOutput = {
  set1WithLabels: LabeledSet;
  set2WithLabels: LabeledSet;
};

/**
 * Build the labeled `{set1WithLabels, set2WithLabels}` pair that
 * `generatePDF` consumes. It decides no label itself: a second rule here is how
 * the PDF came to differ from the screen (UX-N02, 2026-12-29).
 *
 * Precision mode drops set2 from the output so a stale set2, e.g. after the user
 * switched discipline mid-session, does not leak into the printed PDF. This is the
 * core competition-artefact correctness guarantee from feedback 2026-04-18.
 *
 * Pure function, no React / session hook dependencies — tests can
 * drive the full behavior matrix directly.
 */
export function buildPdfSets({ isPrecision, set1, set2, labels }: PdfSetsInput): PdfSetsOutput {
  /** Copy of `set` whose photos carry their printed label; `''` prints nothing. */
  const withLabels = (set: ApiPhotoSet, printed: readonly string[]): LabeledSet => ({
    ...set,
    photos: set.photos.map((photo, index) => ({ ...photo, label: printed[index] ?? '' })),
  });
  return {
    set1WithLabels: withLabels(set1, labels.set1),
    set2WithLabels: isPrecision ? { ...set2, photos: [] } : withLabels(set2, labels.set2),
  };
}
