import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage'
import { isEditorSession } from '@airq/shared-handoff'

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null

/** The titles of both sheets of one kind. */
const titlesOf = (sets: unknown): string[] =>
  isObject(sets) ? [sets.set1, sets.set2].flatMap(set => (isObject(set) && typeof set.title === 'string' ? [set.title] : [])) : []

/**
 * The titles printed on the sheets of Photo Editor, each once, in order to say when one names
 * a turning point that has another number now. They are only read: the editor may be open in
 * another tab, and what a title should say is up to the user.
 *
 * Never rejects, and an unreadable session gives none: the course can change without them.
 */
export async function readSheetTitles(
  storage: Pick<SafeReadStorage, 'readJSONResult'>,
  competitionDir: DirectoryHandle,
): Promise<string[]> {
  try {
    const read = await storage.readJSONResult<unknown>(competitionDir, 'session.json')
    if (read.status !== 'ok' || !isEditorSession(read.data) || !isObject(read.data)) return []
    const { mode, sets, setsTrack, setsTurning } = read.data
    // `sets` is what is open in the editor; the copy of the same kind may be older.
    const sheets = mode === 'turningpoint' ? [setsTrack, sets] : [sets, setsTurning]
    return [...new Set(sheets.flatMap(titlesOf).filter(title => title.trim() !== ''))]
  } catch (err) {
    console.warn('[course] the titles of the sheets could not be read', err)
    return []
  }
}
