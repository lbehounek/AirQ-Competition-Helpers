/**
 * Drawing a course as a user does it, for the tests of the web and of the Windows app.
 * Only types come from Playwright: each of the two runs its own copy, and a third one
 * loaded from here would refuse to work.
 */
import type { Locator, Page } from '@playwright/test'

export const button = (page: Page | Locator, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
/** The map with its tools. The canvas inside has the same name for a screen reader. */
export const map = (page: Page) => page.locator('div[aria-label^="Mapa pro kreslení trati"]')
/** The head of a leg or of a point in the list. */
export const row = (page: Page, name: string) =>
  page.getByRole('list', { name: 'Body a úseky trati' }).locator('button[aria-expanded]').filter({ hasText: name }).first()
export const question = (page: Page) => page.getByRole('dialog').filter({ has: page.getByTestId('course-changes') })

/** Click the map at a part of its width and height. */
export async function clickMap(page: Page, x: number, y: number): Promise<void> {
  const box = (await map(page).boundingBox())!
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y)
}

/** From the empty map to four points, 10 to 20 km apart. */
export async function drawFourPoints(page: Page): Promise<void> {
  await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
  await map(page).locator('canvas').waitFor()
  for (let i = 0; i < 3; i += 1) {
    await button(page, 'Přiblížit').click()
    await page.waitForTimeout(500) // the map moves on its own clock
  }
  for (const [x, y] of [[0.25, 0.4], [0.45, 0.55], [0.6, 0.35], [0.75, 0.6]]) await clickMap(page, x, y)
  await row(page, 'TP 2 → FP').waitFor()
}

/** Choose what a leg goes along, and wait until the leg has it. */
export async function chooseWay(page: Page, leg: string, way: RegExp): Promise<void> {
  const head = row(page, leg)
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click()
  const ways = page.getByRole('group', { name: `Kudy povede úsek ${leg}` })
  await ways.getByRole('button', { name: way }).click()
  await ways.getByRole('button', { name: way, pressed: true }).waitFor()
}

/**
 * Let a leg go along a road. A click on a map of the whole country is hardly ever on one, so
 * first the button has to put its points there. Works also where the road is offered at once.
 */
export async function followRoad(page: Page, leg: string, timeout = 30_000): Promise<void> {
  const head = row(page, leg)
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click()
  const ways = page.getByRole('group', { name: `Kudy povede úsek ${leg}` }), road = ways.getByRole('button', { name: /^Silnice/ })
  await ways.getByText('Hledám cesty…').waitFor({ state: 'hidden', timeout })
  if (!await road.count()) await button(page, /^Posunout .* na silnici \(/).first().click()
  else if (await road.getAttribute('aria-pressed') !== 'true') await road.click()
  await ways.getByRole('button', { name: /^Silnice/, pressed: true }).waitFor({ timeout })
  await ways.getByText('Hledám cesty…').waitFor({ state: 'hidden', timeout })
}

/** How many pixels of the page reach over the right edge of the window. */
export const overflow = (page: Page) => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))
