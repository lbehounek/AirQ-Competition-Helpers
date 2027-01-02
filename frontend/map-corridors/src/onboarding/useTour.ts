import { useEffect, useState } from 'react'
import type { Discipline } from '@airq/shared-discipline'
import type { TourStart } from '@airq/shared-usage'
import { useI18n } from '../contexts/I18nContext'
import { markTourSeen, scheduleAutoStartTour, startMapCorridorsTour } from './mapCorridorsTour'

/** The tour of the drawing screen, loaded when it is asked for: its texts come with the drawing only. */
const startDrawingTour = (discipline: Discipline | undefined, ...[t, locale, start]: Parameters<typeof startMapCorridorsTour>) => {
  void import('./drawingTour')
    .then((tour) => tour.startDrawingTour(t, locale, start, discipline))
    .catch((error) => console.error('[onboarding] the tour of the drawing did not start:', error))
}

/**
 * Onboarding tour. On the first visit it is only OFFERED: it used to start by
 * itself and dim the page before the user had seen it (2026-12-28).
 *
 * `isDrawing`: the course is being drawn. The steps of the main tour point at tools which
 * are not there then, so the "?" button shows the few of the drawing (2026-12-31).
 * `discipline` gives its steps the names of the points; without it they are SP and FP.
 */
export function useTour(isDrawing = false, discipline: Discipline = 'rally') {
  const { t: plain, locale } = useI18n()
  // A competition of ultralights has its own wording for a few steps (numbers instead of
  // letters, VBT and KBT); the rest of the tour is the same. A step without its own text is
  // told by getting the key back.
  const t: typeof plain = discipline !== 'ul' ? plain : (key, params) => {
    const ownKey = key.replace(/^app\.tour\./, 'app.tourUl.'), own = plain(ownKey, params)
    return own === ownKey ? plain(key, params) : own
  }
  const [tourOffered, setTourOffered] = useState(false)
  // Mount-once, with "seen" marked only when the offer really appears; see
  // `scheduleAutoStartTour`.
  useEffect(() => scheduleAutoStartTour(() => setTourOffered(true)), [])
  /** `auto` = from the offer, `manual` = from the "?" button. */
  const startTour = (start: TourStart) => {
    // This says nothing about the photos, so the main tour is still to be offered.
    if (isDrawing) return startDrawingTour(discipline, plain, locale, start)
    // The offer would lie over the tour and offer what is already running.
    setTourOffered(false)
    markTourSeen()
    startMapCorridorsTour(t, locale, start)
  }
  return { tourOffered, dismissTourOffer: () => setTourOffered(false), startTour }
}
