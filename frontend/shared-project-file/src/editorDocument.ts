/** Between `session.json` of the Photo Editor and `editor.json`. */
import { storedEditorSession, type EditorDocument, type EditorPhoto } from './documents';
import type { ReadNotes } from './shapes';

/** The session of the editor as the document. Throws `ShapeError` when it is damaged. */
export const editorDocumentFromSession = (session: unknown, notes: ReadNotes): EditorDocument =>
  storedEditorSession.read(session, '', notes);

type Sheets = EditorDocument['sets'];

/**
 * The document as the session of a new competition. Every photo gets the id of the new
 * session, as if it had been added there: the cache of pictures is keyed by both ids.
 */
export function editorSessionFromDocument(document: EditorDocument, { sessionId, name, now }: NewEditorSession) {
  const photo = (p: EditorPhoto) => ({ ...p, sessionId, url: '' });
  const sheets = (pair: Sheets) => ({
    set1: { ...pair.set1, photos: pair.set1.photos.map(photo) },
    set2: { ...pair.set2, photos: pair.set2.photos.map(photo) },
  });
  const { sets, setsTrack, setsTurning, candidates, removedMapPhotos, ...rest } = document;
  return {
    createdAt: now,
    updatedAt: now,
    ...rest,
    id: sessionId,
    version: 1,
    competition_name: name,
    sets: sheets(sets),
    ...(setsTrack ? { setsTrack: sheets(setsTrack) } : {}),
    ...(setsTurning ? { setsTurning: sheets(setsTurning) } : {}),
    ...(candidates ? { candidates: { photos: candidates.photos.map(photo) } } : {}),
    ...(removedMapPhotos ? { removedMapPhotos: removedMapPhotos.map(photo) } : {}),
  };
}

export interface NewEditorSession {
  sessionId: string;
  /** The name the competition has in the list. */
  name: string;
  /** For a document without dates, which is one of a very old session. */
  now: string;
}

/**
 * An editor nobody has worked in yet, for a file with the map only. The same content
 * as a new competition gets (`landingStorage.ts`): without its session the editor
 * would not open the competition at all.
 */
export function emptyEditorDocument(): EditorDocument {
  const sheets = (first: string, second: string): Sheets => ({
    set1: { title: first, photos: [] },
    set2: { title: second, photos: [] },
  });
  return {
    mode: 'track',
    sets: sheets('SP - TPX', 'TPX - FP'),
    setsTrack: sheets('SP - TPX', 'TPX - FP'),
    setsTurning: sheets('', ''),
  };
}

/**
 * Every photo entry of the document; one photo can be there several times. The removed
 * ones belong to it: the user can return them, so their pictures have to be in the file.
 */
export const editorPhotos = (document: EditorDocument): EditorPhoto[] => [
  ...[document.sets, document.setsTrack, document.setsTurning].flatMap((pair) =>
    pair ? [...pair.set1.photos, ...pair.set2.photos] : []),
  ...(document.candidates?.photos ?? []),
  ...(document.removedMapPhotos ?? []),
];
