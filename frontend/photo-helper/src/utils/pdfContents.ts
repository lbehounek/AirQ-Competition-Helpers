import type { ApiPhotoSession } from '../types/api';
import { switchSessionMode } from './switchSessionMode';

type Kind = ApiPhotoSession['mode'];

/** What one PDF has in it: the sheets of one kind, or of both (2026-12-31). */
export type PdfContents = Kind | 'all';

/** The kinds in a PDF, in the order they are printed: the track photos come first. */
export const kindsIn = (contents: PdfContents): readonly Kind[] =>
  (contents === 'all' ? ['track', 'turningpoint'] : [contents]);

/**
 * The session as if the sheets of `kind` were on screen, without touching the screen. All
 * rules of the PDF read the sheets on screen, so this is how they see the other ones too.
 * `urls` are pictures for photos of the hidden sheets that have none yet.
 */
export const sessionShowing = (
  session: ApiPhotoSession, kind: Kind, isPrecision: boolean, urls: ReadonlyMap<string, string> = new Map(),
): ApiPhotoSession => switchSessionMode(session, kind, { isPrecision, urls });
