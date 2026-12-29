// Phase 1c of photo-map-culling: pipeline orchestrator.
// See docs/photo-map-culling/implementation-plan.md.

import { PHOTO_HEAD_BYTES, claimsToBeHeic, claimsToBePhoto, sniffPhotoFormat } from '@airq/shared-storage'
import { extractExif } from './extractExif'
import { generateThumb } from './generateThumb'
import type {
  ImportedPhoto,
  ImportFailure,
  ImportResult,
} from './types'
import { HeicNotSupportedError, isUnreadableFileError } from './types'

export interface ImportPhotoFilesOpts {
  /** Max parallel files. Default 8 per ADR-014. */
  concurrency?: number
  /** Called after each file completes (success or failure). */
  onProgress?: (done: number, total: number) => void
}

/**
 * Why `file` cannot be a photo, or null when it may be one. A JPG with a nonstandard
 * type (`image/pjpeg`) or with none at all, as from a network share, is recognised by
 * its name or its content (LMC-17, 2026-12-29). PNG is included because some
 * screenshot pipelines write GPS as a sidecar; we still try to extract EXIF from it.
 */
async function refusalOf(file: File): Promise<'heic' | 'unsupported' | null> {
  if (claimsToBePhoto(file)) return null
  // An unreadable start says nothing; then only the name is left to judge by.
  const head = await file.slice(0, PHOTO_HEAD_BYTES).arrayBuffer().catch(() => new ArrayBuffer(0))
  const format = sniffPhotoFormat(new Uint8Array(head))
  if (format === 'heic' || (!format && claimsToBeHeic(file))) return 'heic'
  return format ? null : 'unsupported'
}

function makePhotoId(): string {
  // `pm-` prefix marks the photo as map-originated per ADR-005. Photo-helper
  // uses the prefix to decide whose canonical record an entry belongs to.
  return `pm-${crypto.randomUUID()}`
}

// `Uint8Array<ArrayBuffer>` (not the default `ArrayBufferLike`) because
// `crypto.subtle.digest` refuses a view that might sit on a SharedArrayBuffer.
async function computeContentHash(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-1', bytes)
  const digest = new Uint8Array(hash)
  let hex = ''
  for (let i = 0; i < digest.length; i++) hex += digest[i].toString(16).padStart(2, '0')
  return hex
}

/**
 * Classify a failure raised AFTER the file's bytes were successfully read.
 *
 * Deliberately has no read-failure branch: an unreadable file is caught at the
 * one place it can actually happen (the `arrayBuffer()` call in `worker`), so
 * the reason is known by origin rather than inferred from the exception class.
 * Inferring it was wrong — `createImageBitmap` rejects with a `DOMException`
 * (`InvalidStateError`) for an image it cannot DECODE, which is the corrupt
 * case, so a truncated JPEG was being reported as "could not be opened, check
 * it is still available and import it again" — advice that can never work.
 */
function classifyFailure(err: unknown): ImportFailure['reason'] {
  if (err instanceof HeicNotSupportedError) return 'heic'
  return 'corrupt'
}

/**
 * Import a batch of files. Concurrency-limited at `opts.concurrency`
 * (default 8). Failures are isolated per file — one corrupt JPEG does
 * not abort the rest of the batch (ADR-013).
 *
 * Unsupported MIME types and HEIC content are reported as failures with
 * distinct `reason` codes so the caller can show targeted toasts.
 */
export async function importPhotoFiles(
  files: File[],
  opts: ImportPhotoFilesOpts = {},
): Promise<ImportResult> {
  const concurrency = Math.max(1, opts.concurrency ?? 8)
  const ok: ImportedPhoto[] = []
  const failed: ImportFailure[] = []
  let done = 0

  const reportProgress = () => {
    done++
    opts.onProgress?.(done, files.length)
  }

  // Cooperative worker pool. Each worker pulls the next index until the
  // batch drains. JS single-threadedness makes `nextIdx++` atomic.
  let nextIdx = 0
  async function worker(): Promise<void> {
    while (true) {
      const idx = nextIdx++
      if (idx >= files.length) return
      const file = files[idx]

      const refusal = await refusalOf(file)
      if (refusal) {
        failed.push({ filename: file.name, reason: refusal, message: `Unsupported file type: ${file.type || file.name}` })
        reportProgress()
        continue
      }

      // Read the bytes ONCE, here. This is the only point where a failure
      // unambiguously means "these bytes could not be read" (file moved or
      // locked mid-import, card pulled, network drive blip) — everything after
      // it operates on bytes already in memory, so a later throw is always a
      // decode/parse problem. It also removes a duplicate full read: EXIF and
      // the content hash previously each read the whole file.
      let bytes: Uint8Array<ArrayBuffer>
      try {
        bytes = new Uint8Array(await file.arrayBuffer())
      } catch (err) {
        failed.push({
          filename: file.name,
          reason: isUnreadableFileError(err) ? 'read' : 'corrupt',
          message: err instanceof Error ? err.message : String(err),
        })
        reportProgress()
        continue
      }

      try {
        const [exif, thumbnail, contentHash] = await Promise.all([
          extractExif(file, bytes),
          // Keeps the File: createImageBitmap needs a Blob to decode.
          generateThumb(file),
          computeContentHash(bytes),
        ])
        ok.push({
          photoId: makePhotoId(),
          file,
          thumbnail,
          exif,
          contentHash,
        })
      } catch (err) {
        failed.push({
          filename: file.name,
          reason: classifyFailure(err),
          message: err instanceof Error ? err.message : String(err),
        })
      } finally {
        reportProgress()
      }
    }
  }

  const workerCount = Math.min(concurrency, files.length)
  if (workerCount === 0) return { ok, failed }

  const workers = Array.from({ length: workerCount }, () => worker())
  await Promise.all(workers)
  return { ok, failed }
}
