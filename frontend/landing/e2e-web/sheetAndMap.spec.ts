import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test'
import { writeGpsJpeg } from '../../desktop/e2e/gpsPhoto'
import { button, clickMap } from '../../map-corridors/e2e/support/drawing'
import { createCompetition, prepare } from './support'

// The sheet of a phone lies over the lower half of the map. Once, on a busy computer, a tap on
// the map just after the sheet had been folded was lost (2027-01-01).

const openOnPhone = async (context: BrowserContext, baseURL: string) => {
  const page = await context.newPage()
  await prepare(context, baseURL)
  await createCompetition(page)
  return page
}

/**
 * Fold the open sheet and say, before the browser gets to anything else, how many pixels of
 * the map under it do not take a tap (the canvas has whole pixels, its place need not). A test that only taps quickly would pass on a fast computer.
 */
const deafAfterFolding = (page: Page, mapSelector: string) => page.evaluate(async (selector) => {
  const handle = document.querySelector<HTMLElement>('[data-testid="sheet-handle"]')!
  while (handle.getAttribute('aria-expanded') === 'true') {
    handle.click()
    await Promise.resolve()
  }
  const map = document.querySelector(`${selector} .maplibregl-map`)!
  return map.getBoundingClientRect().height - map.querySelector('canvas')!.getBoundingClientRect().height
}, mapSelector)

test.describe('the map takes taps in all of its room as soon as the sheet is folded', () => {
  test('while drawing', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
    const page = await openOnPhone(context, baseURL!)
    await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
    await page.locator('[data-tour="draw-map"] canvas').waitFor()
    for (const [x, y] of [[0.3, 0.3], [0.7, 0.45]] as const) await clickMap(page, x, y)
    await page.getByTestId('sheet-handle').click()
    await expect(page.getByTestId('sheet-handle')).toHaveAttribute('aria-expanded', 'true')
    await page.waitForTimeout(500)
    expect(Math.abs(await deafAfterFolding(page, '[data-tour="draw-map"]'))).toBeLessThan(1)
    await context.close()
  })

  test('with photos', async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
    const page = await openOnPhone(context, baseURL!)
    await page.getByTestId('map-tools').locator('input[type="file"]')
      .setInputFiles([writeGpsJpeg(testInfo.outputPath('kostel.jpg'), { dateTimeOriginal: '2026:07:20 10:00:10', lng: 15.34, lat: 49.51 })])
    await expect(page.getByTestId('photo-pin')).toHaveCount(1)
    await page.getByTestId('sheet-handle').click()
    await expect(page.getByTestId('sheet-handle')).toHaveAttribute('aria-expanded', 'true')
    await page.waitForTimeout(500)
    expect(Math.abs(await deafAfterFolding(page, '.map-surface'))).toBeLessThan(1)
    await context.close()
  })
})
