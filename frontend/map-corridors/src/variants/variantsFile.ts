// The file `corridors/variants.json` of one open competition: reading it, and writing it in the
// order the changes were made. It is a file of its own so that a damaged one cannot take the
// course with it, and so that moving a photo does not write all variants again.
//
// One object belongs to one folder for good. What is still being written when another
// competition is opened can therefore not end in that one.

import { isOutOfSpace, type DirectoryHandle, type ReadJSONResult, type SafeReadStorage } from '@airq/shared-storage'
import {
  NO_VARIANTS, NOTHING_LOST, readStoredVariants, storedVariants, VARIANTS_FILE, type CourseVariants, type LostVariants,
} from '@airq/shared-project-file/variants'
import { createSerialQueue } from '../utils/serialQueue'

/**
 * What the file holds.
 * - `ready`        the variants. `lost` names those that were damaged and left out
 * - `damaged`      nothing of it can be read
 * - `newer`        a later version of the app wrote it. It is never written over
 * - `unavailable`  the storage did not answer, so nothing is known about the file
 */
export type VariantsRead =
  | { readonly status: 'ready'; readonly variants: CourseVariants; readonly lost: LostVariants }
  | { readonly status: 'damaged' | 'newer' | 'unavailable' }

/** Why variants did not reach the storage. */
export type VariantsSaveProblem = 'no-space' | 'failed'

/** The file of one competition. */
export interface VariantsFile {
  /** Read it. What must not be lost is remembered, and copied before the first write. */
  read: () => Promise<VariantsRead>
  /** Store `variants`. Resolves with null once they, or newer ones, are stored. Never rejects. */
  write: (variants: CourseVariants) => Promise<VariantsSaveProblem | null>
  /** Store what an earlier write did not manage; null also when nothing is owed. */
  flush: () => Promise<VariantsSaveProblem | null>
  /** The last attempt while the page is closing: starts at once, without waiting for its turn. */
  writeOnUnload: () => void
  /** Is there a change that has not reached the storage yet? */
  hasUnsaved: () => boolean
}

/** Name of the copy of a damaged file, like the one of a damaged session. Each gets its own. */
const damagedCopyName = (now: Date): string => `variants.damaged-${now.toISOString().replace(/[:.]/g, '-')}.json`

/** What the answer of the storage means, and what of it has to be kept aside before a write. */
function understood(answer: ReadJSONResult<unknown>): { read: VariantsRead; keep: { content: unknown } | null } {
  if (answer.status === 'missing') return { read: { status: 'ready', variants: NO_VARIANTS, lost: NOTHING_LOST }, keep: null }
  if (answer.status === 'unreadable') {
    return answer.reason === 'parse'
      ? { read: { status: 'damaged' }, keep: { content: answer.text } }
      : { read: { status: 'unavailable' }, keep: null }
  }
  const stored = readStoredVariants(answer.data)
  if (stored.status !== 'ok') {
    console.error(`The variants of the course were not read (${stored.status}): ${stored.problem}`)
    return { read: { status: stored.status }, keep: stored.status === 'damaged' ? { content: answer.data } : null }
  }
  if (stored.problems.length > 0) console.warn('Variants of the course were repaired or left out:', stored.problems)
  const { lost, content } = stored
  return {
    read: { status: 'ready', variants: content, lost },
    // The damaged ones are only in this file, and the next write is without them.
    keep: lost.all || lost.names.length > 0 ? { content: answer.data } : null,
  }
}

/** The file in `dir`, the folder `corridors` of a competition. */
export function createVariantsFile(storage: SafeReadStorage, dir: DirectoryHandle): VariantsFile {
  const enqueue = createSerialQueue()
  // The newest content still owed to the storage. Every write is a complete one, so the
  // first task of a burst writes the newest and the others find nothing to do.
  let owed: CourseVariants | null = null
  let toKeep: { content: unknown } | null = null

  /** Copy aside what would be lost, then write. Without the copy the original stays. */
  const store = async (variants: CourseVariants): Promise<void> => {
    const kept = toKeep
    if (kept) {
      await storage.writeJSON(dir, damagedCopyName(new Date()), kept.content)
      if (toKeep === kept) toKeep = null
    }
    await storage.writeJSON(dir, VARIANTS_FILE, storedVariants(variants))
  }

  const flush = async (): Promise<VariantsSaveProblem | null> => {
    try {
      await enqueue(async () => {
        const content = owed
        if (!content) return
        await store(content)
        // Only after success: a failed one stays owed. A newer one may have come meanwhile.
        if (owed === content) owed = null
      })
      return null
    } catch (error) {
      console.error('The variants of the course were not stored', error)
      return isOutOfSpace(error) ? 'no-space' : 'failed'
    }
  }

  return {
    read: async () => {
      const { read, keep } = understood(await storage.readJSONResult<unknown>(dir, VARIANTS_FILE))
      toKeep = keep
      return read
    },
    write: (variants) => {
      owed = variants
      return flush()
    },
    flush,
    writeOnUnload: () => {
      // Stays owed: if the page survives, the queue still writes the newest state last.
      if (owed) store(owed).catch((error: unknown) => console.error('The variants were not stored while leaving', error))
    },
    hasUnsaved: () => owed !== null,
  }
}
