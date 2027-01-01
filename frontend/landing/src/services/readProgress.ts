import { hasVariants, VARIANTS_FILE } from '@airq/competitions'
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage'
import { editorProgress, isEmptyCompetition, mapProgress, type EditorProgress, type MapProgress } from './progress'

/** What the start page shows about the open competition. Null: could not be read. */
export interface CompetitionProgress {
  map: MapProgress | null
  editor: EditorProgress | null
  /** Small pictures of the first photos on the sheets, as many as could be read. */
  thumbs: Blob[]
  /** Known to hold neither a route, nor a variant of one, nor a photo; false also when that is not certain. */
  isEmpty: boolean
}

/**
 * How far a competition is, from the files both apps keep in its folder. Works on
 * either storage, because the files are the same on the web and in the Windows app.
 * Never rejects: the summary is a help on the way to an app, not a condition for
 * opening it.
 */
export async function readProgress(
  storage: SafeReadStorage,
  competitionsDir: DirectoryHandle,
  id: string,
): Promise<CompetitionProgress> {
  const folder = (parent: DirectoryHandle, name: string) => storage.getDirectoryHandle(parent, name, { create: false })
  /** `missing` is a competition in which that app was not opened yet, hence `{}`. Null: could not be read. */
  const read = async (path: string[], file = 'session.json', ifMissing: unknown = {}): Promise<unknown> => {
    try {
      const dir = await path.reduce(async (parent, name) => folder(await parent, name), folder(competitionsDir, id))
      const result = await storage.readJSONResult<unknown>(dir, file)
      return result.status === 'ok' ? result.data : result.status === 'missing' ? ifMissing : null
    } catch (e) {
      return (e as { name?: string } | null)?.name === 'NotFoundError' ? ifMissing : null
    }
  }
  /** The small pictures the apps have already made; photos without one are skipped. */
  const readThumbs = async (photoIds: string[]): Promise<Blob[]> => {
    if (photoIds.length === 0) return []
    try {
      const photos = await folder(await folder(competitionsDir, id), 'photos')
      const thumbs = await Promise.all(photoIds.map((photoId) => storage.getPhotoThumb(photos, photoId).catch(() => null)))
      return thumbs.filter((blob): blob is Blob => blob !== null)
    } catch {
      return []
    }
  }

  const [mapSession, editorSession] = await Promise.all([read(['corridors']), read([])])
  const editor = editorProgress(editorSession)
  // Read only when nothing else says that there is work: drawings are large.
  const isEmpty = isEmptyCompetition(mapSession, editorSession)
    && !hasVariants(await read(['corridors'], VARIANTS_FILE, { variants: [] }))
  return {
    map: mapProgress(mapSession),
    editor,
    thumbs: await readThumbs(editor?.photoIds ?? []),
    isEmpty,
  }
}
