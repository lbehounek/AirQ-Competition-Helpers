import { useCallback, useMemo, useState } from 'react'
import type { GeoJSON } from 'geojson'
import type { DisciplineConfig } from '@airq/shared-route-core'
import { drawingToGeojson, isSameCourse, type CourseDrawing, type SettledDrawing } from '@airq/shared-route-network'
import type { DrawingModeProps } from '../drawing'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import { drawingOfSession, drawingToOpen, newDrawingBeside } from './currentCourse'
import { prepareCourse } from './prepareRoute'
import type { useCourseChange } from './useCourseChange'

/** What an open drawing started from. */
interface Opened {
  initial: CourseDrawing
  /** The course the drawing changes, null for the first one. */
  geojson: GeoJSON | null
  /** The drawing of that course; null when nothing can be taken over from it. */
  current: CourseDrawing | null
}

/** Whether using `drawing` would change nothing, not even the rules it is checked against. */
const isUnchanged = (drawing: CourseDrawing, current: CourseDrawing | null): boolean =>
  current !== null && isSameCourse(drawing, current) && JSON.stringify(drawing.rules) === JSON.stringify(current.rules)

/**
 * Drawing the course over the map: opening it, storing the draft with every change, and
 * using the result. It closes by itself as soon as the course under it is another one.
 */
export function useCourseDrawing({
  session, config, changeCourse, commitRoute, getRouteSnapshot, getLiveSession, saveDrawingDraft,
}: Pick<CorridorSessionStore, 'session' | 'commitRoute' | 'getRouteSnapshot' | 'getLiveSession' | 'saveDrawingDraft'>
  & Pick<ReturnType<typeof useCourseChange>, 'changeCourse'>
  & { config: DisciplineConfig }) {
  const [opened, setOpened] = useState<Opened | null>(null)
  const geojson = session?.geojson ?? null

  const openDrawing = useCallback(() => {
    const live = getLiveSession()
    if (!live) return
    setOpened({ initial: drawingToOpen(live, config), geojson: live.geojson ?? null, current: drawingOfSession(live, config) })
  }, [getLiveSession, config])
  const closeDrawing = useCallback(() => setOpened(null), [])

  // The drawing was used, or a file dropped on it has replaced the course. A draft nobody
  // agreed to lose is still there, so this never throws work away.
  const isStale = opened !== null && opened.geojson !== geojson
  // Not only hidden: going back brings the same course, and it would open again by itself.
  if (isStale) setOpened(null)

  const onDraft = useCallback(async (drawing: CourseDrawing): Promise<boolean> => {
    // The last search may end just after the course was replaced; its draft is no longer wanted.
    if (!opened || (getLiveSession()?.geojson ?? null) !== opened.geojson) return true
    // Taking every step back leaves nothing to go on with.
    return saveDrawingDraft(isUnchanged(drawing, opened.current) ? null : drawing)
  }, [opened, getLiveSession, saveDrawingDraft])

  /** Use the drawing as the course. Rejects when it cannot be; the drawing then goes on. */
  const onApply = useCallback(async (drawing: SettledDrawing): Promise<void> => {
    const outcome = await changeCourse(async () => {
      const live = getLiveSession()
      if (!live) throw new Error('No competition is open')
      const current = drawingOfSession(live, config)
      if (current && isSameCourse(drawing, current)) {
        // The course stays exactly as it is, with its file. Only the rules may be new.
        const kept = isUnchanged(drawing, current) ? null : await getRouteSnapshot()
        if (kept) await commitRoute(kept.route, kept.originalKml, { drawing, draft: null })
        else if (live.drawingDraft) await saveDrawingDraft(null)
        return null
      }
      const replaced = live.geojson ? { geojson: live.geojson, drawing: current ?? newDrawingBeside(live.geojson) } : null
      const { geojson: drawn, leftOutLines } = drawingToGeojson(drawing, replaced)
      const prepared = prepareCourse(drawn, config, { isDrawn: true })
      if (!prepared.ok) throw prepared.error
      // Without an original the KML export contains the corridors, like for a GPX.
      return { source: 'drawing', route: prepared.route, drawing, originalKml: null, leftOutLines }
    })
    if (outcome === 'rejected') throw new Error('The course could not be stored')
    // `not-saved` is on the map, and the banner with the retry says the rest.
    if (outcome !== 'cancelled') closeDrawing()
  }, [changeCourse, getLiveSession, config, getRouteSnapshot, commitRoute, saveDrawingDraft, closeDrawing])

  /** What `DrawingMode` needs of all this; null while the photo map is shown. */
  const drawing = useMemo((): Pick<DrawingModeProps, 'initial' | 'behind' | 'onDraft' | 'onApply' | 'onClose'> | null => (
    opened && !isStale ? {
      initial: opened.initial,
      // A line without a start or turning points: the only way is to draw over it.
      behind: opened.current ? null : opened.geojson,
      onDraft, onApply, onClose: closeDrawing,
    } : null
  ), [opened, isStale, onDraft, onApply, closeDrawing])

  return { drawing, openDrawing }
}
