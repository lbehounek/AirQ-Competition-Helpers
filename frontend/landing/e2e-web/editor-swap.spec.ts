import { test, expect, type Locator, type Page } from '@playwright/test'
import { NAMES, inTray, message, names, onSheets, openWithPhotos } from './support/editorPage'

// 2026-12-31: two photos could change places only through an empty cell or the unplaced
// photos, and every photo had to be moved on its own. Real drags, real keys, real taps.

// Both sheets in sight: the mouse of the test cannot scroll while it drags.
test.use({ viewport: { width: 1280, height: 2000 } })

const [A, B, C, D] = NAMES
const tools = (page: Page) => page.getByTestId('selection-bar')

/** Four photos on the first sheet, by the time they were taken. */
async function openWithSheet(page: Page, baseURL: string) {
  await openWithPhotos(page, baseURL)
  await page.getByRole('button', { name: 'Rozmístit na listy' }).click()
  await expect.poll(() => names(page)).toEqual(NAMES)
}

/** Drag `from` over `to` at `part` of its width, look at the hint there, and drop. */
async function drag(page: Page, from: Locator, to: Locator, part: number, hint: string) {
  const [start, end] = [(await from.boundingBox())!, (await to.boundingBox())!]
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  // The browser begins to drag only after a few pixels, and the page learns of a place by moves on it.
  await page.mouse.move(start.x + start.width / 2 + 12, start.y + start.height / 2 + 6, { steps: 3 })
  await page.mouse.move(end.x + end.width * part, end.y + end.height / 2, { steps: 6 })
  // The first event on a cell says only that the drag has come; a real mouse repeats the next one all the time.
  await page.mouse.move(end.x + end.width * part, end.y + end.height / 2 + 1)
  await expect(page.locator('[data-hint]')).toHaveAttribute('data-hint', hint)
  await page.mouse.up()
}

test('a drop on the middle swaps, on the edge inserts, and the hint says which', async ({ page, baseURL }) => {
  await openWithSheet(page, baseURL!)
  await drag(page, onSheets(page).nth(0), onSheets(page).nth(2), 0.5, 'swap')
  await expect.poll(() => names(page)).toEqual([C, B, A, D])
  await expect(message(page)).toContainText('Fotky jsou prohozené.')
  await page.keyboard.press('Control+z')
  await expect.poll(() => names(page)).toEqual(NAMES)

  await drag(page, onSheets(page).nth(0), onSheets(page).nth(2), 0.93, 'after')
  await expect.poll(() => names(page)).toEqual([B, C, A, D])
  await page.keyboard.press('Control+z')
  await expect.poll(() => names(page)).toEqual(NAMES)
  await drag(page, onSheets(page).nth(3), onSheets(page).nth(1), 0.07, 'before')
  await expect.poll(() => names(page)).toEqual([A, D, B, C])
})

test('selected photos go to the other sheet and back together', async ({ page, baseURL }) => {
  await openWithSheet(page, baseURL!)
  await onSheets(page).nth(1).click({ modifiers: ['ControlOrMeta'] })
  await onSheets(page).nth(3).click({ modifiers: ['Shift'] })
  await expect(tools(page)).toContainText('Vybrané 3 fotky')
  await tools(page).getByRole('button', { name: 'Nezařazené', exact: true }).click()
  await expect(inTray(page)).toHaveCount(3)
  await expect(tools(page)).toHaveCount(0)
  // One action, one step.
  await page.keyboard.press('Control+z')
  await expect.poll(() => names(page)).toEqual(NAMES)

  await onSheets(page).nth(0).click({ modifiers: ['ControlOrMeta'] })
  await onSheets(page).nth(2).click({ modifiers: ['ControlOrMeta'] })
  // Dragging one of them takes the other along; the second sheet is still empty.
  await tools(page).getByRole('button', { name: 'List 2', exact: true }).click()
  await expect.poll(() => names(page)).toEqual([B, D, A, C])
  // Across the sheets: B is on the first one, C on the second.
  await drag(page, onSheets(page).nth(0), onSheets(page).nth(3), 0.5, 'swap')
  await expect.poll(() => names(page)).toEqual([C, D, A, B])
})

test('two photos are swapped by the keyboard alone', async ({ page, baseURL }) => {
  await openWithSheet(page, baseURL!)
  await onSheets(page).first().focus()
  await page.keyboard.press('Control+Space')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await page.keyboard.press('Enter')
  await expect(tools(page).locator('button:focus')).toHaveCount(1)
  while (!(await tools(page).getByRole('button', { name: 'Prohodit' }).evaluate((el) => el === document.activeElement))) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect.poll(() => names(page)).toEqual([C, B, A, D])
  // The keyboard goes on from the photo that was picked first.
  await expect(onSheets(page).nth(2)).toBeFocused()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('"Vybrat" and taps do the same without a keyboard', async ({ page, baseURL }) => {
    await openWithSheet(page, baseURL!)
    // No photo is unplaced now; the button must be there all the same.
    await expect(inTray(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Vybrat', exact: true }).tap()
    await onSheets(page).nth(0).tap()
    await onSheets(page).nth(1).tap()
    await expect(tools(page)).toContainText('Vybrané 2 fotky')
    // Nothing of the bar may be out of the screen.
    const box = (await tools(page).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    await tools(page).getByRole('button', { name: 'Prohodit' }).tap()
    await expect.poll(() => names(page)).toEqual([B, A, C, D])
  })
})
