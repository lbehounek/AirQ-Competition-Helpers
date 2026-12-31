import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test'
import { button, clickMap, drawFourPoints, map, overflow } from '../../map-corridors/e2e/support/drawing'
import { createCompetition, prepare } from './support'

// How the screen for drawing a course answers to a mouse, to keys and to a finger, with the
// real map in a real browser (2026-12-31).

const canvas = (page: Page) => map(page).locator('canvas')
const card = (page: Page) => page.getByTestId('airspace-card')
const points = (page: Page) => page.getByRole('list', { name: 'Body a úseky trati' }).locator('button[aria-expanded]').filter({ hasNotText: '→' })
/** A place on the map in pixels of the window, from a part of its width and height. */
async function placeOn(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await map(page).boundingBox())!
  return [box.x + box.width * x, box.y + box.height * y]
}
const openDrawing = async (page: Page, context: BrowserContext, baseURL: string) => {
  const outside = await prepare(context, baseURL)
  await createCompetition(page)
  return outside
}

test('Escape during a drag leaves the course as it was', async ({ page, context, baseURL }) => {
  await openDrawing(page, context, baseURL!)
  await drawFourPoints(page)
  // The map ignores a click far from the last press it knows of, and that of a drag it never
  // sees. So right after a click the stray point stayed away. Moving the map makes it forget.
  await map(page).getByRole('button', { name: 'Ukázat celou trať' }).click()
  await page.waitForTimeout(1500)
  const labels = map(page).getByText('TP 1', { exact: true })
  const before = (await labels.boundingBox())!
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(...await placeOn(page, 0.5, 0.75), { steps: 6 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  // Counted after a while: right after the click a stray point is not in the list yet.
  await page.waitForTimeout(1000)
  expect(await points(page).count()).toBe(4)
  expect((await labels.boundingBox())!.x).toBeCloseTo(before.x, 0)
  // The map takes clicks again.
  await clickMap(page, 0.85, 0.4)
  await expect(points(page)).toHaveCount(5)
})

test('the keys delete a point, clear the selection and end adding', async ({ page, context, baseURL }) => {
  await openDrawing(page, context, baseURL!)
  await drawFourPoints(page)
  await clickMap(page, 0.45, 0.55)
  await expect(points(page).filter({ hasText: 'TP 1' })).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Delete')
  await expect(points(page)).toHaveCount(3)
  await page.keyboard.press('Control+z')
  await expect(points(page)).toHaveCount(4)
  await clickMap(page, 0.45, 0.55)
  await page.keyboard.press('Escape')
  await expect(page.locator('button[aria-expanded="true"]')).toHaveCount(0)
  await expect(button(page, 'Přidávat body')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(button(page, 'Přidávat body')).toHaveAttribute('aria-pressed', 'false')
  await clickMap(page, 0.85, 0.4)
  await expect(points(page)).toHaveCount(4)
})

test('a mouse sees the next leg with its length, and pulls a point out of a leg', async ({ page, context, baseURL }, testInfo) => {
  await openDrawing(page, context, baseURL!)
  await drawFourPoints(page)
  const next = page.getByTestId('next-leg'), plus = map(page).locator('[data-plus="insert-here"]')
  await page.mouse.move(...await placeOn(page, 0.85, 0.3))
  await expect(next).toHaveText(/^\d+,\d\skm · \d+,\d\sNM$/)
  await page.screenshot({ path: testInfo.outputPath('next-leg.png') })
  // Near the right edge it is on the other side of the cursor.
  await page.mouse.move(...await placeOn(page, 0.99, 0.5))
  const room = (await map(page).boundingBox())!, label = (await next.boundingBox())!
  expect(label.x + label.width).toBeLessThanOrEqual(room.x + room.width)
  // Over a button of the map a click would not add anything.
  await button(page, 'Přiblížit').hover()
  await expect(next).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.mouse.move(...await placeOn(page, 0.35, 0.475))
  await expect(plus).toBeVisible()
  await expect(next).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('plus.png') })
  await page.mouse.down()
  await page.mouse.move(...await placeOn(page, 0.35, 0.75), { steps: 6 })
  await page.mouse.up()
  await expect(points(page)).toHaveCount(5)
  await expect(plus).toHaveCount(0)
})

test('a click on airspace lists all of it at that place, and adding a point goes first', async ({ page, context, baseURL }, testInfo) => {
  await openDrawing(page, context, baseURL!)
  await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
  await canvas(page).waitFor()
  await clickMap(page, 0.2, 0.3)
  await expect(points(page)).toHaveCount(1)
  await expect(card(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  // Somewhere in the middle of the country there is always some; which depends on the data.
  for (const [x, y] of [[0.4, 0.45], [0.35, 0.5], [0.45, 0.4], [0.5, 0.5], [0.55, 0.55], [0.4, 0.55], [0.3, 0.4], [0.6, 0.6]]) {
    await clickMap(page, x, y)
    if (await card(page).count()) break
  }
  await expect(card(page).getByRole('listitem').first()).toContainText(/ – /)
  const room = (await map(page).boundingBox())!, box = (await card(page).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(room.x)
  expect(box.y).toBeGreaterThanOrEqual(room.y)
  expect(box.x + box.width).toBeLessThanOrEqual(room.x + room.width)
  expect(box.y + box.height).toBeLessThanOrEqual(room.y + room.height)
  await page.screenshot({ path: testInfo.outputPath('card.png') })
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
  await expect(points(page)).toHaveCount(1)
})

test('the tour of the drawing points at the drawing', async ({ page, context, baseURL }, testInfo) => {
  await openDrawing(page, context, baseURL!)
  await drawFourPoints(page)
  await page.locator('[data-tour="help"]').click()
  const popover = page.locator('.driver-popover')
  for (let step = 1; step <= 4; step += 1) {
    await expect(popover).toContainText(`${step}. `)
    await expect(popover).toContainText(new RegExp(`${step}\\s*(z|/)\\s*4`))
    await expect(page.locator('.driver-active-element')).toHaveAttribute('data-tour', ['draw-add', 'draw-map', 'draw-list', 'draw-use'][step - 1])
    await page.waitForTimeout(500)
    await page.screenshot({ path: testInfo.outputPath(`tour-${step}.png`) })
    await popover.locator('.driver-popover-next-btn').click()
  }
  await expect(popover).toHaveCount(0)
})

test('a folded notice begins beside the airspace button in a wide and low window', async ({ page, context, baseURL }) => {
  await prepare(context, baseURL!)
  // Whichever map the bundle opens on: with a key it is Mapy.com, without one Esri.
  await context.route(/arcgisonline\.com|mapy\.com/, (route) => route.abort())
  await page.setViewportSize({ width: 932, height: 430 })
  await createCompetition(page)
  const stack = page.getByTestId('notice-stack'), airspace = button(page, 'Letecké prostory')
  await expect(stack).toContainText('Mapový podklad')
  const [notice, tool] = [(await stack.boundingBox())!, (await airspace.boundingBox())!]
  const isBeside = notice.x >= tool.x + tool.width || notice.y >= tool.y + tool.height
  expect(isBeside, JSON.stringify({ notice, tool })).toBe(true)
})

/** Pairs of the boxes that lie over one another. */
const covering = async (page: Page, parts: Record<string, string>) => page.evaluate((selectors) => {
  const boxes = Object.entries(selectors).flatMap(([name, selector]) => [...document.querySelectorAll(selector)].map((one) => ({ name, box: one.getBoundingClientRect() }))).filter(({ box }) => box.width && box.height)
  return boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.name !== b.name
    && Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1).map((b) => `${a.name} x ${b.name}`))
}, parts)

const MAP = 'div[aria-label^="Mapa pro kreslení trati"]'
const TOOLS = {
  zoom: `${MAP} button[aria-label="Přiblížit"], ${MAP} button[aria-label="Oddálit"], ${MAP} button[aria-label="Ukázat celou trať"]`,
  maps: `${MAP} .MuiButtonGroup-root`,
  add: `${MAP} > button`,
  credits: `${MAP} .maplibregl-ctrl-attrib`,
  scale: `${MAP} .maplibregl-ctrl-scale`,
}

for (const [width, height, isTouch] of [
  [320, 568, true], [390, 844, true], [440, 956, true], [844, 390, true], [820, 1180, true], [1366, 768, false], [1920, 1080, false],
] as const) {
  test(`everything has its place at ${width} x ${height}`, async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ ...(isTouch ? devices['Pixel 7'] : {}), baseURL, viewport: { width, height }, deviceScaleFactor: 1 })
    const page = await context.newPage()
    const shot = (name: string) => page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
    await prepare(context, baseURL!)
    await createCompetition(page)
    await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
    await canvas(page).waitFor()
    for (const [x, y] of [[0.4, 0.4], [0.6, 0.5], [0.5, 0.65]] as const) await clickMap(page, x, y)
    await expect(points(page)).toHaveCount(3)
    await expect(page.getByRole('group', { name: 'Kudy povede úsek TP 1 → FP' }).getByRole('button', { name: /^Rovně/ })).toBeVisible()
    await shot('drawn')
    expect(await overflow(page)).toBe(0)
    expect(await covering(page, TOOLS)).toEqual([])

    // The whole course is clear of everything that lies over the map.
    await button(page, 'Ukázat celou trať').click()
    await page.waitForTimeout(900)
    await shot('fitted')
    expect(await covering(page, { ...TOOLS, point: `${MAP} [data-point]` })).toEqual([])

    if (isTouch) {
      const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[role="toolbar"] button, [data-tour="draw-map"] button, [data-tour="draw-list"] button')]
        .map((one) => ({ text: one.getAttribute('aria-label') ?? one.textContent, box: one.getBoundingClientRect() }))
        .filter(({ box }) => box.width && (box.height < 43.5 || box.width < 43.5)).map(({ text, box }) => `${text} ${Math.round(box.width)}x${Math.round(box.height)}`))
      expect(small).toEqual([])
    }
    const smallText = await page.evaluate(() => [...document.querySelectorAll('[role="toolbar"] button')].filter((one) => parseFloat(getComputedStyle(one).fontSize) < 12).map((one) => one.textContent))
    expect(smallText).toEqual([])
    const cut = await page.evaluate(() => [...document.querySelectorAll('[role="toolbar"] button')].filter((one) => one.scrollWidth > one.clientWidth + 1).map((one) => one.textContent))
    expect(cut).toEqual([])

    // The choice of airspace lies over the list, so the map it changes stays in view.
    await button(page, 'Letecké prostory').click()
    const picker = page.getByRole('dialog', { name: 'Letecké prostory' })
    await expect(picker).toBeVisible()
    await shot('airspace')
    const room = (await map(page).boundingBox())!, box = (await picker.locator('xpath=..').boundingBox())!
    expect(box.x >= room.x + room.width - 1 || box.y >= room.y + room.height - 1).toBe(true)
    expect(await overflow(page)).toBe(0)
    await button(picker, 'Zavřít').click()
    await expect(picker).toHaveCount(0)

    if (isTouch) {
      await page.locator('[data-tour="help"]').click()
      const popover = page.locator('.driver-popover')
      await expect(popover).toContainText('každé klepnutí do mapy')
      await page.waitForTimeout(500)
      await shot('tour')
      expect(await popover.evaluate((one) => [...one.querySelectorAll('button')].map((each) => each.getBoundingClientRect()).filter(({ height, width }) => height < 43.5 || width < 43.5).length)).toBe(0)
      const place = (await popover.boundingBox())!
      expect(place.x >= 0 && place.y >= 0 && place.x + place.width <= width && place.y + place.height <= height).toBe(true)
    }
    await context.close()
  })
}
