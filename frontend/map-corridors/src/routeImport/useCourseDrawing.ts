import { useCallback, useMemo, useRef, useState } from 'react'
import type { GeoJSON } from 'geojson'
import type { DisciplineConfig } from '@airq/shared-route-core'
import { isSameCourse, type CourseDrawing, type SettledDrawing } from '@airq/shared-route-network'
import type { DrawingModeProps } from '../drawing'
import type { DrawingStore } from '../drawing/drawingStore'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import type { CourseVariantsStore } from '../hooks/useCourseVariants'
import { courseOfDrawing } from './courseOfDrawing'
import { draftBeside, drawingOfSession, drawingToOpen, isSameDrawing, isSameWork, newDrawingBeside } from './currentCourse'
import { historyFor, overCourse, type KeptHistory } from './drawingHistory'
import type { useCourseChange } from './useCourseChange'

/** What an open drawing started from. */
interface Opened {
  initial: CourseDrawing
  /** The course the drawing changes, null for the first one. */
  geojson: GeoJSON | null
  /** The drawing of that course; null when nothing can be taken over from it. */
  current: CourseDrawing | null
  /** The drawing with its steps, also those from before it was closed the last time. */
  history: DrawingStore
}

/**
 * Drawing the course over the map: opening it, storing the draft with every change, and
 * using the result. It closes by itself as soon as the course under it is another one.
 *
 * The steps that can be taken back live here and not on the screen, so that they outlive it:
 * looking at the photos, or using the course, is no reason to lose them (2027-01-01).
 */
export function useCourseDrawing({
  session, config, competitionId, variants: { getVariants, restore }, changeCourse, getLiveSession, saveDrawing, saveDrawingDraft,
}: Pick<CorridorSessionStore, 'session' | 'getLiveSession' | 'saveDrawing' | 'saveDrawingDraft'>
  & Pick<ReturnType<typeof useCourseChange>, 'changeCourse'>
  & { config: DisciplineConfig; competitionId: string | null | undefined; variants: Pick<CourseVariantsStore, 'getVariants' | 'restore'> }) {
  const [opened, setOpened] = useState<Opened | null>(null)
  const geojson = session?.geojson ?? null
  const kept = useRef<KeptHistory | null>(null)

  const openDrawing = useCallback(() => {
    const live = getLiveSession()
    if (!live) return
    const initial = drawingToOpen(live, config), course = live.geojson ?? null
    kept.current = historyFor(kept.current, { drawing: initial, course, competition: competitionId }, getVariants(), (next) => void restore(next))
    setOpened({ initial, geojson: course, current: drawingOfSession(live, config), history: kept.current.store })
  }, [getLiveSession, config, competitionId, getVariants, restore])
  const closeDrawing = useCallback(() => setOpened(null), [])

  // The drawing was used, or a file dropped on it has replaced the course. A draft nobody
  // agreed to lose is still there, so this never throws work away.
  const isStale = opened !== null && opened.geojson !== geojson
  // Not only hidden: going back brings the same course, and it would open again by itself.
  if (isStale) setOpened(null)

  const onDraft = useCallback(async (drawing: CourseDrawing): Promise<boolean> => {
    const live = getLiveSession()
    // The last search may end just after the course was replaced; its draft is no longer wanted.
    if (!opened || (live?.geojson ?? null) !== opened.geojson) return true
    // Taking every step back leaves nothing to go on with. Beside a line without a start that
    // is an empty drawing: it names that line, so it does not look empty to the storage.
    const untouched = opened.current ?? newDrawingBeside(opened.geojson)
    if (!isSameWork(drawing, untouched)) return saveDrawingDraft(drawing)
    // The way a leg has already, chosen by the user: no change of the course to be used or thrown
    // away, so it goes right to the drawing of the course. The newest one, because `untouched`
    // is from the opening and may lack a choice stored since then.
    const isChoiceNew = opened.current !== null && !isSameDrawing(drawing, live?.drawing ?? opened.current)
    return isChoiceNew ? saveDrawing(drawing, null) : saveDrawingDraft(null)
  }, [opened, getLiveSession, saveDrawing, saveDrawingDraft])

  /** Use the drawing as the course. Rejects when it cannot be; the drawing then goes on. */
  const onApply = useCallback(async (drawing: SettledDrawing): Promise<void> => {
    /** The course this drawing becomes; the steps go on over it. */
    const became: { course: GeoJSON | null } = { course: null }
    const outcome = await changeCourse(async () => {
      const live = getLiveSession()
      if (!live) throw new Error('No competition is open')
      const current = drawingOfSession(live, config)
      if (current && isSameCourse(drawing, current)) {
        // The course stays exactly as it is, with its file. Only the rules and the legs chosen
        // by the user may be new. What could not be stored is still in the session and the map says so, as after any other edit.
        const newer = draftBeside(live.drawingDraft, drawing)
        if (!isSameDrawing(drawing, current)) await saveDrawing(drawing, newer)
        else if (live.drawingDraft && !newer) await saveDrawingDraft(null)
        return null
      }
      const replaced = live.geojson ? { geojson: live.geojson, drawing: current ?? newDrawingBeside(live.geojson) } : null
      const { prepared, leftOutLines } = courseOfDrawing(drawing, replaced, config)
      if (!prepared.ok) throw prepared.error
      became.course = prepared.route.geojson
      // Without an original the KML export contains the corridors, like for a GPX.
      return { source: 'drawing', route: prepared.route, drawing, originalKml: null, leftOutLines }
    })
    if (outcome === 'rejected') throw new Error('The course could not be stored')
    if (kept.current && became.course && outcome !== 'cancelled') kept.current = overCourse(kept.current, became.course)
    // `not-saved` is on the map, and the banner with the retry says the rest.
    if (outcome !== 'cancelled') closeDrawing()
  }, [changeCourse, getLiveSession, config, saveDrawing, saveDrawingDraft, closeDrawing])

  /** What `DrawingMode` needs of all this; null while the photo map is shown. */
  const drawing = useMemo((): Pick<DrawingModeProps, 'initial' | 'used' | 'history' | 'behind' | 'corridorConfig' | 'onDraft' | 'onApply' | 'onClose'> | null => (
    opened && !isStale ? {
      initial: opened.initial,
      used: opened.current,
      history: opened.history,
      // A line without a start or turning points: the only way is to draw over it.
      behind: opened.current ? null : opened.geojson,
      corridorConfig: config,
      onDraft, onApply, onClose: closeDrawing,
    } : null
  ), [opened, isStale, config, onDraft, onApply, closeDrawing])

  return { drawing, openDrawing }
}
