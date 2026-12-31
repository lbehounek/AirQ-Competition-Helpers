import { useCallback } from 'react'
import type { usePhotoImport } from '../photoImport/usePhotoImport'
import type { useCourseChange } from '../routeImport/useCourseChange'

/**
 * Finishing everything the page has begun, and storing it: before leaving, before loading the
 * page anew, before the competition is written to a file or given to another tab.
 *
 * The page stays usable during the wait, which can take minutes, so more files may come. They
 * are taken in like at any other time, and the wait goes on until nothing runs at all. Waiting
 * for one kind of import after the other lost a course that began during the wait for photos
 * (review, 2026-12-31).
 */
export function useFinishWork({ whenCourseChanged, isChangingCourse, whenPhotosImported, isImportingPhotos, saveEverything }:
  Pick<ReturnType<typeof useCourseChange>, 'whenCourseChanged' | 'isChangingCourse'>
  & Pick<ReturnType<typeof usePhotoImport>, 'whenPhotosImported' | 'isImportingPhotos'>
  & { saveEverything: () => Promise<boolean> },
) {
  /** Resolves false when something could not be stored; what still runs then goes on by itself. */
  const finish = useCallback(async (questions: 'wait' | 'close'): Promise<boolean> => {
    for (;;) {
      await whenCourseChanged(questions)
      await whenPhotosImported()
      if (isChangingCourse()) continue
      const isSaved = await saveEverything()
      // Storing takes a while as well, and a file may have come during it.
      if (!isSaved || (!isChangingCourse() && !isImportingPhotos())) return isSaved
    }
  }, [whenCourseChanged, isChangingCourse, whenPhotosImported, isImportingPhotos, saveEverything])

  /** For a page the user still sees: a question about the course waits for the answer. */
  const finishAndSave = useCallback(() => finish('wait'), [finish])
  /** For a page covered by "open in another tab": nobody could answer, so a question is closed. */
  const finishUnseen = useCallback(() => finish('close'), [finish])
  return { finishAndSave, finishUnseen }
}
