import type { DirectoryHandle, StorageInterface } from '@airq/shared-storage'
import { importPhotosToStorage } from './importPhotosToStorage'
import type { ImportedPhoto, ImportResult } from './types'

/**
 * How many photos are stored before they are recorded in the session. Small
 * enough that closing the app costs little, large enough that a big import does
 * not rewrite the session for every photo.
 */
const PHOTOS_PER_COMMIT = 20

export interface ImportInChunksOpts {
  /** Read before every chunk, so each one sees what the previous ones added. */
  getExistingContentHashes: () => ReadonlySet<string>
  /** Record stored photos in the session; resolves false when that failed. */
  commit: (photos: readonly ImportedPhoto[]) => Promise<boolean>
  /** Running count of files dealt with, including recording them. */
  report: (done: number) => void
}

export interface ChunkedImportResult extends ImportResult {
  /** How many of `ok` are on the map only, because the session was not stored. */
  notSaved: number
}

/**
 * Import photos and record them in the session chunk by chunk.
 *
 * Recording everything only at the end meant that closing the app near the end
 * of a large import lost all of it, although the bar already showed 100 %
 * (LMC-16). The last file of a chunk therefore counts as done only once the chunk
 * is recorded.
 */
export async function importPhotosInChunks(
  storage: StorageInterface,
  photosDir: DirectoryHandle,
  files: File[],
  { getExistingContentHashes, commit, report }: ImportInChunksOpts,
): Promise<ChunkedImportResult> {
  const total: Required<ImportResult> = { ok: [], failed: [], duplicates: [] }
  let notSaved = 0
  for (let start = 0; start < files.length; start += PHOTOS_PER_COMMIT) {
    const chunk = files.slice(start, start + PHOTOS_PER_COMMIT)
    const result = await importPhotosToStorage(storage, photosDir, chunk, {
      onProgress: (done) => report(start + Math.min(done, chunk.length - 1)),
      existingContentHashes: getExistingContentHashes(),
    })
    // Every session write is a complete snapshot: a successful one also stores the
    // chunks that failed before it, a failed one leaves the earlier ones stored.
    if (result.ok.length > 0) notSaved = (await commit(result.ok)) ? 0 : notSaved + result.ok.length
    total.ok.push(...result.ok)
    total.failed.push(...result.failed)
    total.duplicates.push(...(result.duplicates ?? []))
    report(start + chunk.length)
  }
  return { ...total, notSaved }
}
