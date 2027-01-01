/**
 * Files of photos the user has removed, while the removal can still be undone.
 *
 * A file goes only when no session on screen or in the history has the photo, and when the
 * session without it is on disk. Until then its id stands in `ApiPhotoSession.
 * unusedPhotoFiles`, written in the same file as the removal itself. So whenever the page
 * ends, a photo is either in its place, or in that list, and the next start deletes the
 * files of the list (2026-12-31).
 *
 * Only listed files are ever deleted. Going through the folder for files nobody knows
 * would also find those the map is just adding.
 *
 * Pure; `useCompetitionSystem` deletes the files.
 */
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { isPhotoReferencedInSession } from './sessionRefs';

/** Every photo of a session; the same one can be there several times. */
export function allPhotosOf(session: ApiPhotoSession): ApiPhoto[] {
  // Sessions of older versions can miss a sheet; an exception here would block every edit.
  const sheets = [session.sets, session.setsTrack, session.setsTurning]
    .flatMap(sets => [...(sets?.set1?.photos ?? []), ...(sets?.set2?.photos ?? [])]);
  return [...sheets, ...(session.candidates?.photos ?? []), ...(session.removedMapPhotos ?? [])];
}

const idsOf = (session: ApiPhotoSession): Set<string> =>
  // A "no photo" cell never had a file.
  new Set(allPhotosOf(session).filter(p => !p.isPlaceholder).map(p => p.id));

/**
 * `after` with the list of unused files brought up to date: plus the photos this edit
 * took away, minus those it brought back and those whose file is `gone`. The same object
 * when the list does not change.
 */
export function withUnusedFiles(
  before: ApiPhotoSession, after: ApiPhotoSession, gone: ReadonlySet<string>,
): ApiPhotoSession {
  const here = idsOf(after);
  const listed = after.unusedPhotoFiles ?? [];
  const unused = [...new Set([...listed, ...idsOf(before)])].filter(id => !here.has(id) && !gone.has(id));
  if (unused.length === listed.length && unused.every((id, i) => id === listed[i])) return after;
  const next = { ...after };
  if (unused.length > 0) next.unusedPhotoFiles = unused;
  else delete next.unusedPhotoFiles;
  return next;
}

/** Files that can go now: listed, and in no session that is open or can be brought back. */
export const filesToDelete = (session: ApiPhotoSession, remembered: readonly ApiPhotoSession[]): string[] =>
  (session.unusedPhotoFiles ?? []).filter(id => ![session, ...remembered].some(s => isPhotoReferencedInSession(s, id)));

/** Links to pictures (`blob:`) in these sessions. */
export const pictureUrlsOf = (sessions: readonly ApiPhotoSession[]): Set<string> =>
  new Set(sessions.flatMap(allPhotosOf).map(p => p.url).filter(url => url?.startsWith('blob:')));
