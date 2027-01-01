import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test'
import { button, clickMap, drawFourPoints, followRoad, map, overflow, row } from '../../map-corridors/e2e/support/drawing'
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
  const labels = map(page).locator('[data-name]', { hasText: /^TP 1$/ })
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

/** How many pixels of the map have a colour like this one. The base map is a blank picture here, so nothing else has it. */
async function pixelsLike(page: Page, [r, g, b]: [number, number, number], within = 40, drawn = canvas(page)): Promise<number> {
  const picture = (await drawn.screenshot()).toString('base64')
  return page.evaluate(async ({ picture, colour, within }) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob())
    const pen = new OffscreenCanvas(image.width, image.height).getContext('2d')!
    pen.drawImage(image, 0, 0)
    const { data } = pen.getImageData(0, 0, image.width, image.height)
    let count = 0
    for (let i = 0; i < data.length; i += 4) if (colour.every((value, k) => Math.abs(data[i + k] - value) <= within)) count += 1
    return count
  }, { picture, colour: [r, g, b], within })
}

test('the corridors are on the map while the course is drawn, until they are switched off', async ({ page, context, baseURL }, testInfo) => {
  await openDrawing(page, context, baseURL!)
  await drawFourPoints(page)
  // From farther away a corridor of 600 m is not wider than the line of the course over it.
  for (let i = 0; i < 2; i += 1) {
    await button(page, 'Přiblížit').click()
    await page.waitForTimeout(500)
  }
  const green = () => pixelsLike(page, [40, 160, 100])
  await expect.poll(green).toBeGreaterThan(400)
  // Beside the page, or a slow computer would stand still while a point is dragged.
  expect(page.workers().some((worker) => worker.url().includes('/corridors.worker-'))).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('corridors.png') })
  await page.getByRole('switch', { name: 'Koridory v mapě' }).click()
  await expect.poll(green).toBeLessThan(60)
  await page.reload()
  await button(page, /^Pokračovat/).first().click()
  await expect(page.getByRole('switch', { name: 'Koridory v mapě' })).not.toBeChecked()
})

test('a suggestion is shown on the map and in words, and used as one step', async ({ page, context, baseURL }, testInfo) => {
  test.setTimeout(180_000)
  await openDrawing(page, context, baseURL!)
  await drawFourPoints(page)
  const legs = page.getByRole('list', { name: 'Body a úseky trati' })
  // Ways are suggested only between points on a line. These two legs put all four points on a
  // road, and they stay as they are, being chosen by the user; so the suggestion is for the middle one.
  for (const leg of ['SP → TP 1', 'TP 2 → FP']) await followRoad(page, leg)
  // The selected leg has a switch with the same words as a leg without a corridor.
  await page.keyboard.press('Escape')
  await expect(legs.getByText('Bez koridoru')).toHaveCount(2)
  await button(page, /^Vést/).click()
  const notice = page.getByRole('alert').filter({ hasText: /^Návrh změní \d úsek/ })
  await expect(notice).toContainText(/trať \+\d+,\d\skm/, { timeout: 120_000 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: testInfo.outputPath('suggested.png') })
  await expect(legs.getByText('Bez koridoru')).toHaveCount(2)
  await button(notice, 'Použít návrh').click()
  await expect(legs.getByText('Bez koridoru')).toHaveCount(3)
  await page.screenshot({ path: testInfo.outputPath('used.png') })
  await button(page, 'Zpět').click()
  await expect(legs.getByText('Bez koridoru')).toHaveCount(2)
})

// 2027-01-01: a click on a map of the whole country lies on no road, so nothing was offered there
// and nobody said why. PASSES ONLY AFTER JOINING with the search that offers a way only between
// points on a line: the one before it offers a road from 4 km away, and then no step is needed.
test('a leg whose points are off the roads says so, and one button puts them there', async ({ page, context, baseURL }, testInfo) => {
  await openDrawing(page, context, baseURL!)
  await drawFourPoints(page)
  await row(page, 'SP → TP 1').click()
  const move = button(page, /^Posunout oba body na silnici \(\d+\sm\sa\s\d+\sm\)$/), targets = map(page).getByTestId('target')
  await expect(page.getByText(/^SP ani TP 1 neleží na /)).toBeVisible()
  await expect(button(page, /^Silnice/)).toHaveCount(0)
  await expect(targets).toHaveCount(0)
  await move.hover()
  await expect(targets).toHaveCount(2)
  await page.screenshot({ path: testInfo.outputPath('targets.png') })
  await move.click()
  await expect(targets).toHaveCount(0)
  await expect(page.getByText(/^SP posunut o \d+\sm a TP 1 o \d+\sm na silnici\.$/).first()).toBeVisible()
  await expect(button(page, /^Silnice/)).toHaveAttribute('aria-pressed', 'true')
  await expect(row(page, 'SP → TP 1')).toContainText('Silnice')
  // One step back for the points and the way.
  await page.keyboard.press('Control+z')
  await expect(row(page, 'SP → TP 1')).toContainText('Rovně')
  await expect(move).toBeVisible()
})

test('on a phone the map has the screen and the list is pulled up, tapped and moved by keys', async ({ browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
  const page = await context.newPage(), handle = page.getByTestId('sheet-handle'), sheet = page.locator('[data-tour="draw-list"]')
  await openDrawing(page, context, baseURL!)
  await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
  await canvas(page).waitFor()
  await expect(handle).toContainText('Klepněte do mapy na SP')
  await expect(page.getByRole('navigation')).toBeHidden()
  const room = (await map(page).boundingBox())!
  expect(room.height).toBeGreaterThan(844 * 0.68)
  for (const [x, y] of [[0.3, 0.3], [0.7, 0.45], [0.4, 0.8]] as const) await clickMap(page, x, y)
  // These taps in a view of the whole country lead the course over the border. The folded list has only a mark for it,
  // whose title is the sentence. Failed on 2027-01-01 with the first map data that know the border.
  await expect(handle).toContainText(/^Celkem \d+,\d\skm · \d+,\d\sNMMimo Česko data o leteckých prostorech nemáme\.$/)
  await expect(points(page)).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('line.png') })

  const height = async () => { await page.waitForTimeout(350); return Math.round((await sheet.boundingBox())!.height) }
  const line = await height()
  const pull = async (by: number) => {
    const { x, y, width } = (await handle.boundingBox())!
    await page.mouse.move(x + width / 2, y + 20)
    await page.mouse.down()
    await page.mouse.move(x + width / 2, y + 20 - by, { steps: 8 })
    await page.mouse.up()
  }
  await pull(260)
  const half = await height()
  expect(half).toBeGreaterThan(line + 150)
  await expect(points(page)).toHaveCount(3)
  await page.screenshot({ path: testInfo.outputPath('half.png') })
  await pull(200)
  const full = await height()
  expect(full).toBeGreaterThan(half + 100)
  await page.screenshot({ path: testInfo.outputPath('full.png') })
  await pull(-700)
  expect(await height()).toBe(line)
  // By taps, and by the keys of whoever has them.
  await handle.click()
  expect(await height()).toBe(half)
  await handle.click()
  expect(await height()).toBe(full)
  await handle.click()
  expect(await height()).toBe(line)
  await handle.press('ArrowUp')
  expect(await height()).toBe(half)
  await handle.press('ArrowDown')
  expect(await height()).toBe(line)

  // A point that is picked at the bottom of the map stays in view, with what can be done with it.
  // It is clicked where it is: on a busy computer the map takes its new height a while after the list.
  await map(page).locator('[data-point]').last().click()
  await expect(button(page, 'Smazat')).toBeVisible()
  await height()
  const list = (await sheet.boundingBox())!, lastPoint = async () => (await map(page).locator('[data-point]').last().boundingBox())!
  // The map moves the point up after the list has settled, on a busy computer in a few slow pictures.
  await expect.poll(async () => { const { y, height: tall } = await lastPoint(); return y + tall }).toBeLessThanOrEqual(list.y)
  const dot = await lastPoint()
  expect(Math.min(dot.width, dot.height)).toBeGreaterThanOrEqual(44)
  await page.screenshot({ path: testInfo.outputPath('picked.png') })
  await button(page, 'Zavřít').click()
  await expect(page.getByRole('navigation')).toBeVisible()
  await context.close()
})

/** The published map data may be older than the list of airfields, so the tests bring their own. */
const AIRFIELDS = {
  format: 1, data: '2026-12-30', attribution: '',
  airfields: [
    { name: 'Medlánky', also: 'Letiště Brno-Medlánky', code: 'LKCM', kind: 'airfield', at: [16.5536, 49.2383] },
    { name: 'Brno-Tuřany', code: 'LKTB', kind: 'airport', at: [16.6944, 49.1513] },
  ],
}

for (const [width, height, isTouch] of [[320, 568, true], [390, 844, true], [844, 390, true], [1366, 768, false]] as const) {
  test(`an airfield is found and marked at ${width} x ${height}, and the next competition opens there`, async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ ...(isTouch ? devices['Pixel 7'] : {}), baseURL, viewport: { width, height }, deviceScaleFactor: 1 })
    const page = await context.newPage()
    await prepare(context, baseURL!)
    await context.route('**/course-data/**/airfields.json', (route) => route.fulfill({ json: AIRFIELDS }))
    await createCompetition(page)
    await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
    await canvas(page).waitFor()
    await button(page, 'Najít letiště').click()
    const field = page.getByRole('combobox', { name: 'Najít letiště' })
    await expect(field).toBeFocused()
    await field.fill('brno')
    await expect(page.getByRole('option')).toHaveCount(2)
    await page.waitForTimeout(400)
    await page.screenshot({ path: testInfo.outputPath('found.png') })
    // On a narrow map the open credits fold after a while; until then they are there to be read.
    if (isTouch) await expect(page.locator('.maplibregl-compact-show')).toHaveCount(0)
    expect(await covering(page, TOOLS)).toEqual([])
    expect(await overflow(page)).toBe(0)
    if (isTouch) expect(await field.evaluate((one) => parseFloat(getComputedStyle(one).fontSize))).toBeGreaterThanOrEqual(16)
    await page.getByRole('option', { name: /Medlánky/ }).click()
    await page.waitForTimeout(1200)
    const mark = (await page.getByTestId('airfield').boundingBox())!, room = (await map(page).boundingBox())!
    expect(Math.abs(mark.x + mark.width / 2 - room.x - room.width / 2)).toBeLessThan(3)
    expect(Math.abs(mark.y + mark.height - room.y - room.height / 2)).toBeLessThan(3)
    await page.screenshot({ path: testInfo.outputPath('marked.png') })
    // A point goes right there, under the mark.
    await clickMap(page, 0.5, 0.5)
    await expect(map(page).locator('[data-point]')).toHaveCount(1)
    await button(page, 'Zavřít hledání').click()
    await expect(page.getByTestId('airfield')).toHaveCount(0)
    const kept = await page.evaluate(() => localStorage.getItem('airq.drawing.view'))
    expect(kept).toMatch(/^16\.55 49\.24 11\.0$/)
    await context.close()
  })
}

/** Pairs of the boxes that lie over one another. */
const covering = async (page: Page, parts: Record<string, string>) => page.evaluate((selectors) => {
  const boxes = Object.entries(selectors).flatMap(([name, selector]) => [...document.querySelectorAll(selector)].filter((one) => getComputedStyle(one).opacity !== '0').map((one) => ({ name, box: one.getBoundingClientRect() }))).filter(({ box }) => box.width && box.height)
  return boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.name !== b.name
    && Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1).map((b) => `${a.name} x ${b.name}`))
}, parts)

/** The dots a name reaches into. They are round, so a name may begin beside the corner of their box. */
const dotsUnderNames = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[data-dot]')].flatMap((dot) => {
  const { left, top, width } = dot.getBoundingClientRect(), x = left + width / 2, y = top + width / 2
  return [...document.querySelectorAll('[data-name]')].flatMap((one) => {
    const box = one.getBoundingClientRect()
    const away = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom))
    return away < width / 2 - 0.5 ? [`${one.textContent}: ${away.toFixed(1)} px`] : []
  })
}))

const MAP = 'div[aria-label^="Mapa pro kreslení trati"]'
const TOOLS = {
  zoom: `${MAP} button[aria-label="Přiblížit"], ${MAP} button[aria-label="Oddálit"], ${MAP} button[aria-label="Ukázat celou trať"]`,
  maps: `${MAP} .MuiButtonGroup-root`,
  add: `${MAP} > button:not([aria-label="Najít letiště"])`,
  find: `${MAP} > button[aria-label="Najít letiště"], ${MAP} [role="search"]`,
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
    // A phone held upright has the map first and the list folded under it.
    const handle = page.getByTestId('sheet-handle')
    expect(await handle.count()).toBe(width < 560 ? 1 : 0)
    if (width < 560) {
      await shot('folded')
      expect(await covering(page, TOOLS)).toEqual([])
      await handle.click()
      await page.waitForTimeout(400)
    }
    await expect(points(page)).toHaveCount(3)
    await expect(page.getByRole('group', { name: 'Kudy povede úsek TP 1 → FP' }).getByRole('button', { name: /^Rovně/ })).toBeVisible()
    await shot('drawn')
    expect(await overflow(page)).toBe(0)
    expect(await covering(page, TOOLS)).toEqual([])

    // The whole course is clear of everything that lies over the map.
    await button(page, 'Ukázat celou trať').click()
    await page.waitForTimeout(900)
    await shot('fitted')
    expect(await covering(page, { ...TOOLS, name: `${MAP} [data-name]` })).toEqual([])
    expect(await covering(page, { ...TOOLS, dot: `${MAP} [data-dot]` })).toEqual([])
    expect(await dotsUnderNames(page)).toEqual([])
    // Nor do the names cover one another.
    const names = Object.fromEntries((await page.locator(`${MAP} [data-name]`).evaluateAll((all) => all.map((one) => one.getAttribute('data-name')))).map((id) => [`name ${id}`, `${MAP} [data-name="${id}"]`]))
    expect(Object.keys(names)).toHaveLength(3)
    expect(await covering(page, names)).toEqual([])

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

// 2027-01-01: with the list folded the map of a phone is tall enough for whole messages.
test('whole messages leave every tool of a phone free', async ({ browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  await prepare(context, baseURL!)
  await context.route(/arcgisonline\.com|mapy\.com/, (route) => route.abort())
  await context.route('**/airspace.json', (route) => route.abort())
  await createCompetition(page)
  await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
  await canvas(page).waitFor()
  await expect(map(page).getByRole('alert')).toHaveCount(2)
  await expect(page.locator('.maplibregl-compact-show')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('messages.png') })
  expect(await covering(page, { ...TOOLS, message: `${MAP} [role="alert"]` })).toEqual([])
  expect(await overflow(page)).toBe(0)
  await context.close()
})

// 2027-01-01: prohibited areas could be switched off, and the map with photos began without them.
test('prohibited areas are on both maps, also after an old choice without them', async ({ page, context, baseURL }, testInfo) => {
  await prepare(context, baseURL!)
  await context.addInitScript(() => localStorage.setItem('airq.airspaceGroups', '[]'))
  await createCompetition(page)
  const red = () => pixelsLike(page, [198, 40, 40], 40, page.locator('.maplibregl-canvas')), locked = page.getByRole('checkbox', { name: 'Zakázané, omezené, nebezpečné' })
  await expect.poll(red).toBeGreaterThan(50)
  await button(page, 'Letecké prostory').click()
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(1)
  await locked.click({ force: true }) // said to be disabled, and pressed all the same
  await expect(locked).toBeChecked()
  await page.screenshot({ path: testInfo.outputPath('photo-map.png') })
  await button(page.getByRole('dialog', { name: 'Letecké prostory' }), 'Zavřít').click()
  await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
  await expect(map(page)).toBeVisible()
  await expect.poll(red).toBeGreaterThan(50)
  await button(page, 'Letecké prostory').click()
  await locked.press('Space')
  await expect(locked).toBeChecked()
  await page.screenshot({ path: testInfo.outputPath('drawing.png') })
  await page.setViewportSize({ width: 320, height: 568 })
  await page.waitForTimeout(500)
  expect(await overflow(page)).toBe(0)
  await page.screenshot({ path: testInfo.outputPath('small.png') })
})

// 2027-01-01: the data about airspace end at the border, and a course across it looked free of any.
for (const [width, height, isTouch] of [[320, 568, true], [844, 390, true], [1366, 768, false]] as const) {
  test(`a course that leaves the country says that airspace is not known there, at ${width} x ${height}`, async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ ...(isTouch ? devices['Pixel 7'] : {}), baseURL, viewport: { width, height }, deviceScaleFactor: 1 })
    const page = await context.newPage()
    const shot = (name: string) => page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
    await prepare(context, baseURL!)
    // The real data with a border through the middle of the country, at 15.5 degrees east.
    await context.route('**/course-data/**/airspace.json', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...await response.json(), covered: [[11, 48], [15.5, 48], [15.5, 52], [11, 52], [11, 48]] } })
    })
    await createCompetition(page)
    await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
    await canvas(page).waitFor()
    for (const [x, y] of [[0.3, 0.4], [0.42, 0.55], [0.75, 0.5]] as const) await clickMap(page, x, y)
    const handle = page.getByTestId('sheet-handle')
    if (await handle.count()) {
      // The folded list has room for one line: the icon is there, with its words for a screen reader.
      await expect(handle).toHaveAccessibleName(/Mimo Česko data o leteckých prostorech nemáme\./)
      await shot('folded')
      await handle.click()
      await page.waitForTimeout(400)
    }
    const list = page.getByRole('list', { name: 'Body a úseky trati' })
    await expect(page.getByText('Mimo Česko data o leteckých prostorech nemáme. Za hranicí: 1 úsek.')).toBeVisible()
    await expect(list.getByText('Mimo Česko data o leteckých prostorech nemáme.')).toHaveCount(1)
    await shot('legs')
    expect(await overflow(page)).toBe(0)
    await button(page, 'Letecké prostory').click()
    const fact = page.getByRole('dialog', { name: 'Letecké prostory' }).getByText(/^Jen Česko, a jen prostory/)
    await fact.scrollIntoViewIfNeeded()
    await expect(fact).toBeInViewport({ ratio: 1 })
    await shot('choice')
    expect(await overflow(page)).toBe(0)
    await context.close()
  })
}
