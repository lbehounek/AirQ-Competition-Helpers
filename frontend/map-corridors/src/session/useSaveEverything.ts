import { useCallback } from 'react'
import { buildCourseMatcher, corridorConfig, measurableMarkers, resolveSetBreakName } from '@airq/shared-route-core'
import type { Discipline } from '@airq/shared-discipline'
import { flushPendingMapPicks, scheduleWriteMarkers } from '../handoff/mapPicksWriter'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import type { CourseVariantsStore } from '../hooks/useCourseVariants'

/**
 * Store the session, the variants of the course and the picks for the editor. The returned
 * function resolves true once all three files hold the live state, false when a write failed.
 */
export function useSaveEverything({
  storage, competitionDir, closeIfDeleted, flushSession, getLiveSession, hasUnsavedSession, flushVariants, hasUnsavedVariants,
  discipline,
}: Pick<CorridorSessionStore,
  'storage' | 'competitionDir' | 'closeIfDeleted' | 'flushSession' | 'getLiveSession' | 'hasUnsavedSession'>
  & Pick<CourseVariantsStore, 'flushVariants' | 'hasUnsavedVariants'>
  & { discipline: Discipline },
): () => Promise<boolean> {
  return useCallback(async (): Promise<boolean> => {
    // The map stays usable during the waits below, so an edit may arrive
    // meanwhile. Repeat until a pass ends with nothing newer than what it stored.
    for (;;) {
      // Another tab may have deleted the competition; then the map closes here.
      await closeIfDeleted()
      const sessionSaved = await flushSession()
      // Also after a failed session: a full disk may still have room for the smaller file.
      const variantsSaved = await flushVariants()
      // Read AFTER the wait. The markers of the render that handled the click would
      // replace a photo selected meanwhile with the older list, and the editor
      // would open without it (review, 2026-12-23).
      const live = getLiveSession()
      // Closed or never opened: there is nothing to store and nobody to ask.
      if (!live) return true
      try {
        // Write the CURRENT picks here, THEN flush — don't rely on the debounced
        // [markers] effect having already scheduled the latest snapshot. A photo
        // placed immediately before clicking (typically a no-GPS photo just dragged
        // from the tray, the last action before sending) can be one render behind
        // the pending write, so the flushed file would miss it even though the
        // footer counts it: the "18 selected, 17 arrived" bug. Re-scheduling here
        // makes the handoff file authoritative over the visible count;
        // flushPendingMapPicks immediately drains this write.
        if (storage && competitionDir) {
          const liveCourse = buildCourseMatcher(live, corridorConfig(discipline, !!live.use1NmAfterSp))
          scheduleWriteMarkers(storage, competitionDir, live.markers, {
            waypoints: liveCourse.waypoints,
            // Stamp each pick with its TP set-break sheet here too — this write must
            // agree with the debounced [markers] effect, else a break toggled just
            // before sending would be dropped from the authoritative handoff file.
            // `resolveSetBreakName` applies the precision→no-break rule.
            breakWaypointName: resolveSetBreakName(discipline, live.setBreakWaypointName),
            trackMatchById: liveCourse.match(measurableMarkers(live.markers)),
          })
        }
        await flushPendingMapPicks()
      } catch (err) {
        console.error('Storing map-picks.json failed:', err)
        return false
      }
      if (!sessionSaved || !variantsSaved) return false
      if (getLiveSession() === live && !hasUnsavedSession() && !hasUnsavedVariants()) return true
    }
  }, [closeIfDeleted, flushSession, getLiveSession, hasUnsavedSession, flushVariants, hasUnsavedVariants, storage, competitionDir, discipline])
}
