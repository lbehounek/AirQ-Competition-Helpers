import { useCallback, useState } from 'react'
import type { PhotoMarker } from '@airq/shared-route-core'
import type { DirectoryHandle, StorageInterface } from '@airq/shared-storage'
import type { AppMessage } from '../components/MessageSnackbar'
import { useI18n } from '../contexts/I18nContext'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import { reportPhotoImport } from '../usageReports'
import { importMessage } from './importMessage'
import { importPhotosInChunks } from './importPhotosInChunks'
import { createImportQueue, type ImportProgress } from './importQueue'
import { toSessionPhotos } from './toSessionPhotos'
import type { ImportedPhoto } from './types'

/**
 * Import of photos into the open competition, one batch after another, with the
 * progress of all queued batches. The result of each batch goes to `showMessage`,
 * which has to be stable. `onTrouble` is called when a file was not imported, which the
 * user has to read. Not when photos were only not saved: saving is tried again and has a
 * message of its own. `onImported` gets the new photos that have a place on the map.
 */
export function usePhotoImport({ storage, photosDir, getExistingContentHashes, commitImportedPhotos, showMessage, onTrouble, onImported }:
  Pick<CorridorSessionStore, 'storage' | 'photosDir' | 'getExistingContentHashes' | 'commitImportedPhotos'>
  & { showMessage: (message: AppMessage) => void; onTrouble: () => void; onImported: (photos: readonly PhotoMarker[]) => void },
) {
  const { t, locale } = useI18n()
  // Drives the LinearProgress bar; null = idle.
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null)
  // One serialized import queue per mounted App. Lazy `useState` initializer
  // rather than `useRef(createImportQueue(...))` so the queue is constructed
  // exactly once — the ref form would allocate (and throw away) a queue on every
  // render. It drives `importProgress` directly; `setImportProgress` is a stable
  // setState, so capturing it once here is safe. See `createImportQueue` for why
  // a second drop must be QUEUED rather than run in parallel or dropped.
  const [importQueue] = useState(() => createImportQueue(setImportProgress))

  /**
   * Record freshly stored photos in the session.
   *
   * ONE session write for both lists. As two sequential writes, the second
   * rebuilt the session from a snapshot taken before the first, so a mixed batch
   * (any photo lacking GPS) could discard the entire marker batch and leave only
   * the tray entries. Resolves false when that write failed.
   */
  const recordImportedPhotos = useCallback((photos: readonly ImportedPhoto[]): Promise<boolean> => {
    const { markers, noGpsPhotos } = toSessionPhotos(photos)
    return commitImportedPhotos(markers, noGpsPhotos)
  }, [commitImportedPhotos])

  /**
   * Run ONE photo-import batch to completion. ALWAYS resolves — every failure is
   * turned into a message here — because the import queue chains the next batch
   * on this promise and a rejection would also surface as an unhandled rejection
   * inside the React drop handler.
   *
   * Never call directly: `importPhotos` below is the entry point that
   * serializes batches. `storage` / `photosDir` arrive as parameters (already
   * null-checked by the caller) so this callback does not have to re-run every
   * time those handles are re-published by the session hook.
   *
   * `report(done)` is the queue's progress sink for THIS batch; the queue turns
   * it into the burst-wide aggregate shown on the bar.
   */
  const runPhotoImport = useCallback(async (
    storage: StorageInterface,
    photosDir: DirectoryHandle,
    files: File[],
    report: (done: number) => void,
  ): Promise<void> => {
    try {
      const result = await importPhotosInChunks(storage, photosDir, files, {
        // The queue owns the bar and aggregates across queued batches, so it only
        // needs this batch's running count — it already knows the batch size.
        report,
        // ADR-020 re-import dedup: the content hashes already in this competition
        // (placed markers + no-GPS tray), so that re-importing the same photo is
        // skipped and leaves the original (and its placement / flag / edits)
        // untouched.
        //
        // Read at RUN time from the session hook's live ref — NEVER from this
        // component's render closure. The closure snapshot is frozen at the render
        // that created the callback, so a drop arriving while an earlier import was
        // still hashing captured a set that predated that import's commit: no
        // duplicate was detected and every file was imported a second time under a
        // fresh random `pm-` id.
        getExistingContentHashes,
        commit: recordImportedPhotos,
      })
      reportPhotoImport(result)
      showMessage(importMessage(result, files.length, t, locale))
      const { markers } = toSessionPhotos(result.ok)
      if (markers.length > 0) onImported(markers)
      if (result.failed.length > 0) onTrouble()
    } catch (err) {
      // importPhotosToStorage shouldn't throw — per-file failures land in
      // result.failed. A top-level throw means something foundational broke
      // (storage init, etc.). Surface it generically.
      // Deliberately swallowed and not rethrown: the queue has to keep draining,
      // and the batches the user dropped behind this one must still import.
      console.error('photo import failed:', err)
      showMessage({ severity: 'error', text: err instanceof Error ? err.message : String(err) })
      onTrouble()
    }
    // No `finally { setImportProgress(null) }` any more — the queue owns the bar
    // and clears it only once EVERY queued batch has drained. Clearing it here
    // would blank the bar the moment the first of two queued imports finished,
    // leaving the second running with no visible feedback at all.
  }, [t, locale, recordImportedPhotos, getExistingContentHashes, showMessage, onTrouble, onImported])

  /**
   * Entry point for every photo import (drag-drop, file picker, bundled sample).
   *
   * QUEUES the batch instead of running it immediately. The dropzone
   * (`useFileDrop`) and the hidden file input both stay live during an import,
   * so a second drop lands here while the first is still hashing — and used to
   * run fully concurrently, with both runs reading a dedup set built before
   * either had committed. Queueing rather than rejecting the second drop is
   * deliberate: discarding it would trade a duplicate for a silent data loss,
   * the worse failure for an organizer who just dropped 200 photos and gets no
   * error to explain the missing ones.
   *
   * Returns a promise settling when THIS batch has finished, so the existing
   * `Promise.all` call sites (mixed KML+photo drop, file input, `loadSample`)
   * still learn when the photos are actually committed.
   */
  const importPhotos = useCallback((files: File[]): Promise<void> => {
    if (files.length === 0) return Promise.resolve()
    if (!storage || !photosDir) {
      showMessage({ severity: 'warning', text: t('photo.import.noCompetition') })
      return Promise.resolve()
    }
    return importQueue.enqueue(files.length, (report) => runPhotoImport(storage, photosDir, files, report))
  }, [storage, photosDir, t, importQueue, runPhotoImport, showMessage])

  /** Whether a batch is queued or running right now, not only in the last render. */
  const isImportingPhotos = useCallback(() => importQueue.pending > 0, [importQueue])

  return { importProgress, importPhotos, isImportingPhotos, whenPhotosImported: importQueue.whenIdle }
}
