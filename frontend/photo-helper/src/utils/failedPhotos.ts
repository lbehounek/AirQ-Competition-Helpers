import type { ApiPhotoSession } from '../types/api';
import { bucketOf } from './placeFromTray';
import { kindsIn, type PdfContents } from './pdfContents';

/** Ids of the photos a failed PDF could not draw, as the generator adds them to its error. */
export const failedPhotoIds = (error: unknown): ReadonlySet<string> => {
  const failures = (error as { renderFailures?: unknown } | null)?.renderFailures;
  return new Set(Array.isArray(failures) ? failures.map((f: { photoId: string }) => f.photoId) : []);
};

/**
 * Names of these photos with the kind of sheet they are on: in a PDF with both kinds the
 * photo may be on the sheets that are not on screen, and a number alone did not say where
 * to look (2027-01-01). One that is on both kinds is named twice, because it has to be put
 * right on both.
 */
export function describeFailedPhotos(
  session: ApiPhotoSession, contents: PdfContents, ids: ReadonlySet<string>, describe: (name: string, kind: ApiPhotoSession['mode']) => string,
): string[] {
  return kindsIn(contents).flatMap(kind => {
    const sheets = kind === session.mode ? session.sets : session[bucketOf(kind)];
    return [...(sheets?.set1.photos ?? []), ...(sheets?.set2.photos ?? [])]
      .filter(p => ids.has(p.id))
      .map(p => describe(p.filename, kind));
  });
}
