// The tour of the screen where the course is drawn. The main tour (mapCorridorsTour.ts) is
// about photos, and started from the drawing it pointed at tools that are not there (2026-12-31).

import type { Discipline } from '@airq/shared-discipline'
import type { ShellLocale } from '@airq/shared-shell/texts'
import type { TourStart } from '@airq/shared-usage'
import type { DriveStep } from 'driver.js'
import { textsFor, type DrawingTexts, type TextKey } from '../drawing/texts'
import { loadDriver, onTourFailure, runTour } from './mapCorridorsTour'
import './tourTouch.css'

/** What a step points at, by its `data-tour` in the drawing, in the order the work is done. Where a side has no room, driver.js takes another. */
const STEPS = [
  { key: 'points', at: 'draw-add', side: 'bottom', align: 'start' },
  { key: 'map', at: 'draw-map', side: 'right', align: 'center' },
  { key: 'legs', at: 'draw-list', side: 'left', align: 'center' },
  { key: 'use', at: 'draw-use', side: 'bottom', align: 'end' },
] as const

/** The steps in the words for a finger or a mouse, whichever `t` is for. */
export const buildDrawingTourSteps = (t: DrawingTexts['t']): DriveStep[] => STEPS.map(({ key, at, side, align }) => ({
  element: `[data-tour="${at}"]`,
  popover: { title: t(`tour.${key}.title` satisfies TextKey), description: t(`tour.${key}.body` satisfies TextKey), side, align },
}))

/** Start it now. `t` is the translator of the app, which has the words of the buttons; the discipline says what the points are called. */
export function startDrawingTour(t: (key: string) => string, locale: ShellLocale, start: TourStart = 'manual', discipline?: Discipline): void {
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches ?? false
  void loadDriver()
    .then((driver) => runTour(driver, { tour: 'drawing', steps: buildDrawingTourSteps(textsFor(locale, isTouch, discipline).t), t, locale, start, popoverClass: 'airq-tour' }))
    .catch(onTourFailure)
}
