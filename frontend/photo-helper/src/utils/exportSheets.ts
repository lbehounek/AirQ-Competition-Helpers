import type { ApiPhotoSession } from '../types/api';
import { competitionService } from '../services/competitionService';
import { buildPdfSets } from './buildPdfSets';
import type { LabelCheckInput } from './findLabelProblems';
import { kindsIn, sessionShowing, type PdfContents } from './pdfContents';
import { shownLabels, type PointWords } from './pointWords';
import { shownTitles } from './shownTitles';
import { generateJointPDF, generatePDF, type PdfPart, type PdfProgress } from './pdfGenerator';
import { computeSheetLabels } from './sheetLabels';
import { photoIdsMissingUrl } from './switchSessionMode';

export interface ExportSheetsOptions {
  competitionId: string | undefined;
  isPrecision: boolean;
  /** What the labels of a session are computed from; the same rule as on screen. */
  labelsInputOf: (session: ApiPhotoSession) => LabelCheckInput;
  /** What the points are called on paper; the same as on screen. */
  words: PointWords;
  aspectRatio: number;
  layoutMode: 'landscape' | 'portrait';
  t: (key: string) => string;
  onProgress: (progress: PdfProgress) => void;
}

/**
 * Make and store one PDF of `session`. Resolves to the name of the file, or to null when
 * the user closed the window for saving. It rejects when anything cannot be rendered, and
 * then no file exists, not even with the sheets that went well.
 *
 * Asks nothing: the checks before the PDF are up to the caller.
 */
export async function exportSheets(
  session: ApiPhotoSession, contents: PdfContents,
  { competitionId, isPrecision, labelsInputOf, words, aspectRatio, layoutMode, t, onProgress }: ExportSheetsOptions,
): Promise<string | null> {
  /** The sheets of one kind with the labels that are printed. */
  const partOf = (kind: ApiPhotoSession['mode'], urls?: ReadonlyMap<string, string>): PdfPart => {
    const shown = sessionShowing(session, kind, isPrecision, urls);
    const { set1, set2 } = shown.sets;
    const titles = shownTitles({ set1: set1.title, set2: set2.title }, words.names);
    const { set1WithLabels, set2WithLabels } = buildPdfSets({
      isPrecision,
      set1: { ...set1, title: titles.set1 },
      set2: { ...set2, title: titles.set2 },
      labels: shownLabels(computeSheetLabels(labelsInputOf(shown)), words),
    });
    return { mode: kind, set1: set1WithLabels, set2: set2WithLabels, onScreen: kind === session.mode };
  };

  if (contents !== 'all') {
    const { set1, set2 } = partOf(contents);
    return generatePDF(set1, set2, session.id, aspectRatio, session.competition_name, layoutMode, t, contents, competitionId, { onProgress });
  }

  // Photos the map has sent to the sheets not on screen get their picture only when those
  // sheets are shown, so here they need one for the time of the export.
  const missing = kindsIn(contents).filter(kind => kind !== session.mode).flatMap(kind => photoIdsMissingUrl(session, kind));
  const urls = missing.length > 0 && competitionId
    ? await competitionService.loadPhotoUrls(competitionId, missing)
    : new Map<string, string>();
  try {
    return await generateJointPDF(kindsIn(contents).map(kind => partOf(kind, urls)), {
      aspectRatio, layoutMode, t, competitionId, onProgress, competitionName: session.competition_name,
    });
  } finally {
    urls.forEach(url => URL.revokeObjectURL(url));
  }
}
