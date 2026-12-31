import { editorMayRestore, isEditorSession, whereEditorHolds, type EditorHolding } from '@airq/shared-handoff'
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage'

/** Where Photo Editor has a photo; `none` = nowhere, `unknown` = could not be found out. */
export type EditorHoldingAnswer = EditorHolding | 'none' | 'unknown'

/**
 * Ask the stored session of Photo Editor whether it still needs a photo of the map.
 * Never rejects.
 *
 * WHY: both apps use one file per photo. Deleting it with the marker left a photo on
 * the editor's sheet without its picture, and the PDF failed (STO-12, LPH-06,
 * 2026-12-29). A missing or unreadable session proves nothing, so it is `unknown` and
 * the caller must keep the file: one kept in vain only takes up space.
 */
export async function readEditorHolding(
  storage: Pick<SafeReadStorage, 'readJSONResult'>,
  competitionDir: DirectoryHandle,
  photoId: string,
): Promise<EditorHoldingAnswer> {
  try {
    const read = await storage.readJSONResult<unknown>(competitionDir, 'session.json')
    if (read.status !== 'ok' || !isEditorSession(read.data)) return 'unknown'
    return whereEditorHolds(read.data, photoId) ?? (editorMayRestore(read.data, photoId) ? 'removed' : 'none')
  } catch (err) {
    console.warn('[corridor session] the editor session could not be read', err)
    return 'unknown'
  }
}
