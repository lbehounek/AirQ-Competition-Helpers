// 2026-12-31: the "?" button over the course drawing showed the 12 steps of the photo map,
// and most of them pointed at nothing.

import { describe, expect, it, vi } from 'vitest'
import { drawingLocales, textsFor } from '../drawing/texts'
import { buildDrawingTourSteps } from '../onboarding/drawingTour'

vi.mock('driver.js/dist/driver.css', () => ({}))

const drawingSources = Object.values(import.meta.glob('../drawing/*.tsx', { query: '?raw', import: 'default', eager: true })).join('\n')
const words = (locale: 'cz' | 'en', isTouch: boolean) =>
  buildDrawingTourSteps(textsFor(locale, isTouch).t).map(({ popover }) => `${popover!.title} ${popover!.description}`).join('\n')

describe('the tour of the drawing', () => {
  it('has four steps and each points at something the drawing has', () => {
    const steps = buildDrawingTourSteps(textsFor('cz', false).t)
    expect(steps).toHaveLength(4)
    for (const { element } of steps) {
      const anchor = /^\[data-tour="(.+)"\]$/.exec(String(element))![1]
      expect(drawingSources).toContain(`data-tour="${anchor}"`)
    }
  })

  it('speaks of taps and no keys to a finger', () => {
    expect(words('cz', false)).toMatch(/kliknutí.*Enter/)
    expect(words('cz', true)).toMatch(/klepnutí/)
    expect(words('cz', true)).not.toMatch(/klik|klávesa|Enter|Esc|Delete|najetí/i)
    expect(words('en', true)).not.toMatch(/click|Enter|Esc|Delete/i)
  })

  it('and no other text of the drawing tells a finger to click', () => {
    for (const locale of ['cz', 'en'] as const) {
      const { t } = textsFor(locale, true)
      const shown = (Object.keys(drawingLocales.cz) as (keyof typeof drawingLocales.cz)[])
        // Those for a mouse themselves (they have a twin), and tooltips, which only a mouse sees.
        .filter((key) => !['map.insertHere', 'bar.addHint'].includes(key)).map((key) => t(key))
      expect(shown.filter((text) => /klikn|klikej|\bclick/i.test(text))).toEqual([])
    }
  })
})
