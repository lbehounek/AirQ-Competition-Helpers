import { useEffect, useState } from 'react'
import type { TourStart } from '@airq/shared-usage'
import { useI18n } from '../contexts/I18nContext'
import { markTourSeen, scheduleAutoStartTour, startMapCorridorsTour } from './mapCorridorsTour'

/**
 * Onboarding tour. On the first visit it is only OFFERED: it used to start by
 * itself and dim the page before the user had seen it (2026-12-28).
 */
export function useTour() {
  const { t, locale } = useI18n()
  const [tourOffered, setTourOffered] = useState(false)
  // Mount-once, with "seen" marked only when the offer really appears; see
  // `scheduleAutoStartTour`.
  useEffect(() => scheduleAutoStartTour(() => setTourOffered(true)), [])
  /** `auto` = from the offer, `manual` = from the "?" button. */
  const startTour = (start: TourStart) => {
    // The offer would lie over the tour and offer what is already running.
    setTourOffered(false)
    markTourSeen()
    startMapCorridorsTour(t, locale, start)
  }
  return { tourOffered, dismissTourOffer: () => setTourOffered(false), startTour }
}
