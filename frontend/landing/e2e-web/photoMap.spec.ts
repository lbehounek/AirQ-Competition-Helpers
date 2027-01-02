import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { writeGpsJpeg } from '../../desktop/e2e/gpsPhoto'
import { button, overflow } from '../../map-corridors/e2e/support/drawing'
import { createCompetition, prepare } from './support'

// The photo map with a finger and with a mouse (2026-12-31). On a phone its windows lay under
// each other, nothing could be put on the map without dragging, and the course ended up
// under the photo list. Only a real browser knows what lies over what.

const POINTS = { SP: [15.3, 49.5], TP1: [15.42, 49.53], TP2: [15.5, 49.48], FP: [15.38, 49.44] } as const
/** Where five photos were taken, all on the legs. */
const ALONG = [[15.34, 49.51], [15.4, 49.525], [15.45, 49.5113], [15.47, 49.47], [15.42, 49.4533]] as const
/** A course through these points, as a file. */
const kml = (points: Record<string, readonly [number, number]>) => `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${
  Object.entries(points).map(([name, at]) => `<Placemark><name>${name}</name><Point><coordinates>${at.join(',')},0</coordinates></Point></Placemark>`).join('')
}<Placemark><name>trat</name><LineString><coordinates>${Object.values(points).map((at) => `${at.join(',')},0`).join(' ')}</coordinates></LineString></Placemark></Document></kml>`
const courseFile = (points: Record<string, readonly [number, number]>) => ({ name: 'trat.kml', mimeType: 'application/xml', buffer: Buffer.from(kml(points)) })

/** The files a user has: a course, five photos along it and two without GPS. */
function files(outputPath: (name: string) => string) {
  // Each at another second: two files with the same content are one photo.
  let second = 10
  const photo = (name: string, at?: readonly [number, number]) =>
    writeGpsJpeg(outputPath(name), { dateTimeOriginal: `2026:07:20 10:00:${second++}`, ...(at && { lng: at[0], lat: at[1] }) })
  return {
    course: courseFile(POINTS),
    photos: [
      ...ALONG.map((at, i) => photo(`kostel${i + 1}.jpg`, at)),
      photo('bez1.jpg'), photo('bez2.jpg'),
    ],
  }
}

/** From the start page to the map with the course and all seven photos. */
async function openWithPhotos(page: Page, context: BrowserContext, baseURL: string, outputPath: (name: string) => string): Promise<string> {
  await prepare(context, baseURL)
  const id = await createCompetition(page)
  const { course, photos } = files(outputPath)
  const input = page.getByTestId('map-tools').locator('input[type="file"]')
  await input.setInputFiles(course)
  await expect(page.getByTestId('empty-map')).toHaveCount(0)
  await input.setInputFiles(photos)
  await expect(page.getByText('5 fotek na mapě, 2 bez GPS')).toBeVisible({ timeout: 60_000 })
  await expect(pins(page)).toHaveCount(5)
  return id
}

/** The stored session of the map. Asked again when the app is just putting a new file in its place. */
const session = (page: Page, id: string) => page.evaluate(async (competition) => {
  let dir = await navigator.storage.getDirectory()
  for (const part of ['competitions', competition, 'corridors']) dir = await dir.getDirectoryHandle(part)
  for (let left = 20; ; left -= 1) {
    try {
      return JSON.parse(await (await (await dir.getFileHandle('session.json')).getFile()).text())
    } catch (error) {
      if (!left) throw error
      await new Promise((done) => setTimeout(done, 100))
    }
  }
}, id)

const itemWindow = (page: Page) => page.getByTestId('item-window')
const pins = (page: Page) => page.getByTestId('photo-pin')
/** The names of the points of the course. */
const labels = (page: Page) => page.locator('.map-surface [data-name]')
const listRow = (page: Page, name: string) => page.locator('[data-tour="photos"]').getByText(name, { exact: true })
/** The line of the photo list of a phone, which opens it. */
const handle = (page: Page) => page.getByTestId('photo-sheet').getByTestId('sheet-handle')

/** Whether nothing lies over the middle of the element: what a finger there would hit is in it. */
const isOnTop = (element: Locator) => element.evaluate((node) => {
  const { left, top, width, height } = node.getBoundingClientRect()
  const hit = document.elementFromPoint(left + width / 2, top + height / 2)
  return hit !== null && node.contains(hit)
})
/** Whether the whole element is in the window. */
const tools = (page: Page) => page.getByTestId('map-tools')
/** The tools are one row in which everything is seen whole: nothing is found only by swiping. */
const expectToolsFit = (page: Page) => expect.poll(() => tools(page).evaluate((row) => {
  const { right } = row.getBoundingClientRect(), all = [...row.querySelectorAll('button')].map((one) => one.getBoundingClientRect())
  return { tooWide: row.scrollWidth - row.clientWidth, past: all.filter((one) => one.right > right).length, rows: new Set(all.map(({ top, height }) => Math.round(top + height / 2))).size }
})).toEqual({ tooWide: 0, past: 0, rows: 1 })
const isInWindow = (element: Locator) => element.evaluate((node) => {
  const { left, top, right, bottom } = node.getBoundingClientRect()
  return left >= -1 && top >= -1 && right <= window.innerWidth + 1 && bottom <= window.innerHeight + 1
})
/** The names of the points that something lies over or that are off the map. */
const hiddenPoints = (page: Page) => labels(page).evaluateAll((all) => {
  const area = document.querySelector('.map-surface')!.getBoundingClientRect()
  const covers = [...document.querySelectorAll('[data-map-cover]')].map((cover) => cover.getBoundingClientRect())
  return all.filter((label) => {
    const { left, top, right, bottom } = label.getBoundingClientRect()
    const isOut = left < area.left || right > area.right || top < area.top || bottom > area.bottom
    return isOut || covers.some((cover) => left < cover.right && right > cover.left && top < cover.bottom && bottom > cover.top)
  }).map((label) => label.textContent)
})
/** How many pixels the middle of each dot is from its place. Where a place is on the screen is known from the pins of the photos. */
async function dotsOff(page: Page): Promise<number[]> {
  const middles = (found: Locator) => found.evaluateAll((all) => all.map((one) => { const { left, top, width, height } = one.getBoundingClientRect(); return [left + width / 2, top + height / 2] }))
  const mercator = ([lng, lat]: readonly [number, number]) => [lng, -Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * (180 / Math.PI)]
  const seen = (await middles(pins(page))).sort(([a], [b]) => a - b), known = [...ALONG].sort(([a], [b]) => a - b).map(mercator)
  const last = seen.length - 1, scale = (seen[last][0] - seen[0][0]) / (known[last][0] - known[0][0])
  const at = Object.values(POINTS).map(mercator).map(([x, y]) => [seen[0][0] + (x - known[0][0]) * scale, seen[0][1] + (y - known[0][1]) * scale])
  const dots = await middles(page.locator('.map-surface [data-dot]'))
  return at.map(([x, y]) => Math.round(Math.min(...dots.map((dot) => Math.hypot(dot[0] - x, dot[1] - y)))))
}
/** How many names lie over a pin of a photo. */
const namesOverPins = (page: Page) => page.evaluate(() => {
  const boxes = (found: string) => [...document.querySelectorAll(found)].map((one) => one.getBoundingClientRect()), pinned = boxes('[data-testid="photo-pin"]')
  return boxes('.map-surface [data-name]').filter((name) => pinned.some((pin) => name.left < pin.right && name.right > pin.left && name.top < pin.bottom && name.bottom > pin.top)).length
})
/**
 * Whether the logo of the map maker and the open credits can be read whole, and which names and
 * dots of the course are under them. Asked at once, because the credits of a narrow map fold by themselves.
 */
const creditsNow = (page: Page) => page.evaluate(() => {
  const boxOf = (found: string) => document.querySelector(found)!.getBoundingClientRect()
  const over = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  const credits = document.querySelector('.map-surface .maplibregl-ctrl-attrib')!, box = credits.getBoundingClientRect()
  const logo = boxOf('.map-surface img[alt="Mapy.com"]'), area = boxOf('.map-surface')
  return {
    isOpen: !credits.classList.contains('maplibregl-compact') || credits.classList.contains('maplibregl-compact-show'),
    isOverLogo: over(box, logo), isCut: box.left < area.left || box.right > area.right || box.bottom > area.bottom,
    under: [...document.querySelectorAll('.map-surface [data-name], .map-surface [data-dot]')]
      .filter((one) => [box, logo].some((cover) => over(one.getBoundingClientRect(), cover))).map((one) => one.textContent || 'dot'),
  }
})
/** All four points are to be seen, and stay so. */
async function expectWholeCourse(page: Page): Promise<void> {
  await expect(labels(page)).toHaveCount(4)
  await expect.poll(() => hiddenPoints(page)).toEqual([])
}

/**
 * Replace the course by one whose TP2 is about 30 km south, and have what is outside the corridor shown.
 * Three photos were beside the legs of TP2; those of the first leg are before its corridor begins.
 */
async function showOutside(page: Page): Promise<void> {
  await page.getByTestId('map-tools').locator('input[type="file"]').setInputFiles(courseFile({ ...POINTS, TP2: [15.6, 49.2] }))
  await button(page, 'Nahradit trať').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // In a low window the messages are one line until they are opened.
  const show = button(page, 'Zobrazit na mapě')
  await expect(show.or(page.getByTestId('notice-stack').getByRole('button')).first()).toBeVisible()
  if (!await show.isVisible()) await page.getByTestId('notice-stack').getByRole('button').click()
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) expect((await show.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await show.click()
}
/** The three photos of the legs that went away are highlighted, and nothing lies over them. */
async function expectOutsideShown(page: Page): Promise<void> {
  const shown = page.locator('[data-testid="photo-pin"][data-highlighted]')
  await expect(shown).toHaveCount(3)
  for (let i = 0; i < 3; i += 1) await expect.poll(() => isOnTop(shown.nth(i))).toBe(true)
}

test.describe('with a finger on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('a photo opens as a sheet over everything, and the list comes back where it was', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    const id = await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    await expectWholeCourse(page)
    const before = await session(page, id)

    await handle(page).tap()
    // All the way up, and scrolled: that is where it has to come back to.
    await handle(page).tap()
    await listRow(page, 'kostel3.jpg').scrollIntoViewIfNeeded()
    const at = (await listRow(page, 'kostel3.jpg').boundingBox())!.y
    await listRow(page, 'kostel3.jpg').tap()
    await expect(itemWindow(page)).toBeVisible()
    for (const name of ['Fotka trati', 'Fotka otočného bodu', 'Neutrální', 'Odmítnuté']) {
      const kind = itemWindow(page).getByRole('button', { name })
      await expect.poll(() => isOnTop(kind)).toBe(true)
    }
    await expect(listRow(page, 'kostel1.jpg')).toHaveCount(0)
    await button(page, 'Zpět na seznam').tap()
    await expect(itemWindow(page)).toHaveCount(0)
    await expect(listRow(page, 'kostel3.jpg')).toBeVisible()
    await expect.poll(async () => Math.abs((await listRow(page, 'kostel3.jpg').boundingBox())!.y - at)).toBeLessThan(3)
    // Looking at a photo is no edit.
    expect(await session(page, id)).toEqual(before)

    // An edit is there however the sheet is closed.
    await listRow(page, 'kostel3.jpg').tap()
    await itemWindow(page).getByRole('button', { name: 'Fotka otočného bodu' }).tap()
    await page.touchscreen.tap(195, 60)
    await expect(itemWindow(page)).toHaveCount(0)
    await expect.poll(async () => (await session(page, id)).markers.find((m: { name: string }) => m.name === 'kostel3.jpg').flag).toBe('pick-turning')

    // The same from the pin, without the way back to the list. The map has moved to show the last photo.
    await button(page, 'Ukázat celou trať').tap()
    await expectWholeCourse(page)
    await pins(page).first().tap()
    await expect(itemWindow(page)).toBeVisible()
    await expect(button(page, 'Zpět na seznam')).toHaveCount(0)
    expect(await overflow(page)).toBe(0)
  })

  test('a photo without GPS and a sign are placed with the crosshair', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    const id = await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    await expect(handle(page)).toContainText('2 bez GPS')
    await expect(page.getByTestId('nogps-tray')).toHaveCount(0)
    await handle(page).tap()
    await listRow(page, 'bez1.jpg').tap()
    await expect(page.getByTestId('crosshair')).toBeVisible()
    await expect(listRow(page, 'bez1.jpg')).toHaveCount(0)
    await button(page, 'Umístit sem').tap()
    await expect(itemWindow(page)).toContainText('bez1.jpg')
    // It counted two until the kind was chosen.
    await expect(handle(page)).toContainText('1 bez GPS')
    await expect.poll(async () => (await session(page, id)).noGpsPhotos.length).toBe(1)
    await itemWindow(page).getByRole('button', { name: 'Zavřít' }).tap()
    await expect(pins(page)).toHaveCount(6)

    await tools(page).getByRole('button', { name: 'Více' }).tap()
    await page.getByRole('dialog', { name: 'Více' }).getByRole('button', { name: 'Znak' }).tap()
    await button(page, 'Umístit sem').tap()
    await expect.poll(async () => (await session(page, id)).groundMarkers?.length).toBe(1)
  })

  // 2027-01-01: started from "More", the crosshair was under the list that was all the way up.
  for (const [width, height] of [[390, 844], [844, 390]]) {
    test(`the crosshair is seen whatever placing is started from at ${width} x ${height}`, async ({ page, context, baseURL }, testInfo) => {
      test.setTimeout(180_000)
      await page.setViewportSize({ width, height })
      await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
      for (const kind of ['Fotka', 'Znak']) {
        if (width < height) {
          // All the way up.
          await handle(page).tap()
          await handle(page).tap()
          await tools(page).getByRole('button', { name: 'Více' }).tap()
          await page.getByRole('dialog', { name: 'Více' }).getByRole('button', { name: kind, exact: true }).tap()
        } else {
          // Here the row has room for both.
          await tools(page).getByRole('button', { name: `Umístit na mapu: ${kind.toLowerCase()}` }).tap()
        }
        const crosshair = page.getByTestId('crosshair')
        await expect(crosshair).toBeVisible()
        // A finger goes through the crosshair itself, so what is hit there has to be the map.
        await expect.poll(() => crosshair.evaluate((node) => {
          const { left, top, right, bottom } = node.getBoundingClientRect()
          return [[left + 1, top + 1], [right - 1, top + 1], [left + 1, bottom - 1], [right - 1, bottom - 1]]
            .every(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS' || document.elementFromPoint(x, y)?.closest('.maplibregl-map'))
        })).toBe(true)
        // The buttons would lie over the open credits.
        await expect(page.locator('.map-surface .maplibregl-compact-show')).toHaveCount(0, { timeout: 1000 })
        await page.screenshot({ path: testInfo.outputPath(`placing-${kind}.png`) })
        await button(page, 'Zrušit').tap()
        await expect(crosshair).toHaveCount(0)
      }
    })
  }

  // 2027-01-01: a turned phone made the list anew, and a name that was being written was lost.
  test('a turned phone keeps what is open and written', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    const id = await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    const upright = { width: 390, height: 844 }, sideways = { width: 844, height: 390 }
    const field = page.getByRole('dialog').getByRole('textbox')
    const rename = async (name: string) => {
      await page.getByRole('button', { name: `Další možnosti: ${name}` }).tap()
      await page.getByRole('menuitem', { name: 'Přejmenovat' }).tap()
    }
    await handle(page).tap()
    // A folded group stays folded.
    await page.locator('[data-tour="photos"]').getByRole('button', { name: /^Neutrální/ }).tap()
    await expect(listRow(page, 'kostel1.jpg')).toBeHidden()
    await rename('bez1.jpg')
    await field.fill('Kostel v Kot')
    await page.setViewportSize(sideways)
    await expect(field).toHaveValue('Kostel v Kot')
    await page.setViewportSize(upright)
    await expect(field).toHaveValue('Kostel v Kot')
    await field.fill('Kostel v Kotenčicích')
    await button(page, 'Uložit').tap()
    await expect.poll(async () => (await session(page, id)).noGpsPhotos.map((one: { displayName?: string }) => one.displayName)).toContain('Kostel v Kotenčicích')
    await expect(listRow(page, 'kostel1.jpg')).toBeHidden()

    // The other way round, where the list of the upright phone is folded to its line.
    await handle(page).tap()
    await handle(page).tap()
    await expect(listRow(page, 'bez2.jpg')).toHaveCount(0)
    await page.setViewportSize(sideways)
    await expect(listRow(page, 'kostel1.jpg')).toBeHidden()
    await rename('bez2.jpg')
    await field.fill('Most')
    await page.setViewportSize(upright)
    await expect(field).toHaveValue('Most')
    await button(page, 'Zrušit').tap()

    await tools(page).getByRole('button', { name: 'Více' }).tap()
    const more = page.getByRole('dialog', { name: 'Více' })
    await expect(more).toBeVisible()
    await page.setViewportSize(sideways)
    await expect.poll(() => isInWindow(more)).toBe(true)
    const last = more.getByRole('group').getByRole('button').last()
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeInViewport()
    await page.setViewportSize(upright)
    await expect.poll(() => isInWindow(more)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(more).toHaveCount(0)
    await expect(tools(page).getByRole('button', { name: 'Více' })).toBeFocused()
  })

  // 2026-12-31: the list, the photos without GPS and a button for the list all lay over the map.
  test('the map has the room above the line of the photo list, which opens in two steps', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    const map = page.locator('.map-surface'), sheet = page.getByTestId('photo-sheet')
    for (const [width, height, least] of [[320, 568, 270], [390, 844, 540], [440, 956, 650]]) {
      await page.setViewportSize({ width, height })
      await expect.poll(async () => (await map.boundingBox())!.height).toBeGreaterThanOrEqual(least)
      // The message about the import is above the line, not over it.
      await expect.poll(() => isOnTop(handle(page))).toBe(true)
      expect(await isInWindow(handle(page))).toBe(true)
      await expectWholeCourse(page)
      // The names lay over the very places, and over the photos beside them.
      await expect.poll(async () => Math.max(...await dotsOff(page))).toBeLessThanOrEqual(1)
      await expect.poll(() => namesOverPins(page)).toBe(0)
      await page.screenshot({ path: testInfo.outputPath(`folded-${width}.png`) })
      await handle(page).tap()
      // The course is shown anew in what is left of the map.
      await expect.poll(async () => (await map.boundingBox())!.y + (await map.boundingBox())!.height - (await sheet.boundingBox())!.y).toBeLessThan(2)
      await expectWholeCourse(page)
      await expect.poll(() => isOnTop(listRow(page, 'bez1.jpg'))).toBe(true)
      expect(await isInWindow(listRow(page, 'bez1.jpg'))).toBe(true)
      await page.screenshot({ path: testInfo.outputPath(`half-${width}.png`) })
      await handle(page).tap()
      await expect.poll(async () => (await map.boundingBox())!.y + (await map.boundingBox())!.height - (await sheet.boundingBox())!.y).toBeGreaterThan(100)
      await page.screenshot({ path: testInfo.outputPath(`full-${width}.png`) })
      await handle(page).tap()
      await expect(listRow(page, 'bez1.jpg')).toHaveCount(0)
      expect(await overflow(page)).toBe(0)
    }
  })

  test('held sideways, the tools are one row and the list stands beside the map', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width: 844, height: 390 })
    await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    expect((await page.getByTestId('map-tools').boundingBox())!.height).toBeLessThan(64)
    const map = (await page.locator('.map-surface').boundingBox())!, list = (await page.locator('[data-tour="photos"]').boundingBox())!
    expect(list.x).toBeGreaterThanOrEqual(map.x + map.width - 1)
    expect(map.height).toBeGreaterThan(180)
    // The photos without GPS are in the list, so their window does not lie over the small map.
    await expect(page.getByTestId('nogps-tray')).toHaveCount(0)
    await expect(listRow(page, 'bez1.jpg')).toBeInViewport()
    await expectWholeCourse(page)
  })

  for (const [width, height] of [[390, 844], [320, 568], [844, 390]]) {
    test(`photos outside the corridor of a changed course are shown on the map at ${width} x ${height}`, async ({ page, context, baseURL }, testInfo) => {
      test.setTimeout(180_000)
      await page.setViewportSize({ width, height })
      await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
      await showOutside(page)
      await expectOutsideShown(page)
      expect(await overflow(page)).toBe(0)
      await page.screenshot({ path: testInfo.outputPath('outside.png') })
    })
  }

  // 2026-12-31: the outputs were at the end of a row that scrolled sideways, two or three swipes away.
  test('what has no room in the tools is in "More", with whole words', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    const more = page.getByRole('dialog', { name: 'Více' })
    // 280 px is the outer screen of a phone that folds, where "More" was cut (2027-01-01).
    for (const [width, height] of [[280, 653], [320, 568], [390, 844], [440, 956], [844, 390]]) {
      await page.setViewportSize({ width, height })
      await expectToolsFit(page)
      for (const name of ['Načíst KML nebo fotky', 'Upravit trať']) await expect(tools(page).getByRole('button', { name })).toBeVisible()
      await tools(page).getByRole('button', { name: 'Více' }).tap()
      const rows = more.getByRole('group').getByRole('button').or(more.getByRole('checkbox'))
      for (const name of ['Odpovědní list', 'Exportovat KML', 'Tisk mapy']) await expect(more.getByRole('button', { name }).or(tools(page).getByRole('button', { name, includeHidden: true })).first()).toBeVisible()
      const heights = await rows.evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().height)))
      expect(heights.length).toBeGreaterThan(2)
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44)
      await expect.poll(() => isInWindow(more)).toBe(true)
      await page.screenshot({ path: testInfo.outputPath(`more-${width}.png`) })
      await page.keyboard.press('Escape')
      await expect(more).toHaveCount(0)
      await expect(tools(page).getByRole('button', { name: 'Více' })).toBeFocused()
    }
    // The tour speaks about the outputs, which are behind the button now.
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(tools(page).getByRole('button', { name: 'Více' })).toHaveAttribute('data-tour', 'results')
  })

  // 2026-12-31: the cross of a message that stays until it is closed was 30 px.
  test('a message that stays can be closed with a finger', async ({ page, context, baseURL }) => {
    await prepare(context, baseURL!)
    await createCompetition(page)
    await page.getByTestId('map-tools').locator('input[type="file"]').setInputFiles({ name: 'neni-trat.kml', mimeType: 'application/xml', buffer: Buffer.from('<kml>') })
    const message = page.getByRole('alert').filter({ hasText: 'neni-trat.kml' }), cross = message.getByRole('button', { name: 'Zavřít' })
    await expect(cross).toBeVisible()
    const { width, height } = (await cross.boundingBox())!
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
    await cross.tap()
    await expect(message).toHaveCount(0)
  })

  test('the first steps are short, for a finger, and about what is there', async ({ page, context, baseURL }) => {
    await prepare(context, baseURL!)
    await page.goto('/')
    await page.getByRole('textbox').fill('Průvodce 2026')
    await button(page, 'Začít tratí').tap()
    await page.locator('[data-tour="help"]').tap()
    const step = page.locator('.driver-popover')
    const next = step.locator('.driver-popover-next-btn')
    for (let i = 1; i <= 4; i += 1) {
      await expect(step).toContainText(`${i} z 4`)
      await expect(step).not.toContainText(/klikn|kláves|Ctrl/i)
      await expect.poll(() => isInWindow(step)).toBe(true)
      expect((await next.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await next.tap()
    }
    await expect(step).toHaveCount(0)
  })
})

// 2027-01-01: the open credits lay over the end of the logo on a phone, and over the last point everywhere.
test.describe('the logo of the map and its credits', () => {
  /** Ends in both lower corners, where the logo and the credits are. */
  const LOW = { SP: [15.3, 49.44], TP1: [15.35, 49.53], TP2: [15.45, 49.5], FP: [15.5, 49.44] } as const
  for (const [width, height] of [[280, 653], [320, 568], [390, 844], [440, 956], [844, 390], [820, 1180], [1366, 768], [1920, 1080]]) {
    test(`are both readable beside the course at ${width} x ${height}`, async ({ page, context, baseURL }, testInfo) => {
      test.setTimeout(180_000)
      await page.setViewportSize({ width, height })
      await prepare(context, baseURL!)
      await createCompetition(page)
      await tools(page).locator('input[type="file"]').setInputFiles(courseFile(LOW))
      await expect(labels(page)).toHaveCount(4)
      await expect(page.getByText('Uloženo')).toBeVisible()
      // From the start, as after drawing: the map opens with the course, and its credits are open.
      await page.reload()
      await expect(labels(page)).toHaveCount(4)
      if (!(await creditsNow(page)).isOpen) await page.locator('.map-surface .maplibregl-ctrl-attrib-button').click()
      await expect.poll(() => creditsNow(page)).toEqual({ isOpen: true, isOverLogo: false, isCut: false, under: [] })
      await page.screenshot({ path: testInfo.outputPath('credits.png') })
      await expectWholeCourse(page)
    })
  }

  // An error stays until it is closed, and lay over the logo all that time.
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1366, 768]]) {
    test(`are not under a message at ${width} x ${height}`, async ({ page, context, baseURL }, testInfo) => {
      await page.setViewportSize({ width, height })
      await prepare(context, baseURL!)
      await createCompetition(page)
      const choose = tools(page).locator('input[type="file"]')
      await choose.setInputFiles(courseFile(LOW))
      await expect(labels(page)).toHaveCount(4)
      await choose.setInputFiles(files((name) => testInfo.outputPath(name)).photos)
      await expect(page.getByText('5 fotek na mapě, 2 bez GPS')).toBeVisible()
      await choose.setInputFiles({ name: 'poskozena.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('no photo') })
      const error = page.getByRole('alert').filter({ hasText: 'poskozena.jpg' })
      await expect(error).toBeVisible()
      const covered = () => error.evaluate((node) => {
        const message = node.getBoundingClientRect()
        return ['img[alt="Mapy.com"]', '.maplibregl-ctrl-attrib'].filter((found) => {
          const { left, top, right, bottom } = document.querySelector(`.map-surface ${found}`)!.getBoundingClientRect()
          return left < message.right && right > message.left && top < message.bottom && bottom > message.top
        })
      })
      await expect.poll(covered).toEqual([])
      const info = page.locator('.map-surface .maplibregl-ctrl-attrib-button')
      if (await info.isVisible() && !(await creditsNow(page)).isOpen) await info.click()
      // The click beside it must not close it (2027-01-01).
      await expect(error).toBeVisible()
      await expect.poll(covered).toEqual([])
      await page.screenshot({ path: testInfo.outputPath('message.png') })
    })
  }
})

test.describe('with a mouse on a computer', () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  test('the tools fit in one row, and the keyboard finds the rest in "More"', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    for (const width of [820, 1024, 1366, 1920]) {
      await page.setViewportSize({ width, height: 768 })
      await expectToolsFit(page)
      await page.screenshot({ path: testInfo.outputPath(`tools-${width}.png`) })
    }
    // All of it is in the row again when there is room; only the map sheet, which opens the drawing, is always in "More".
    await tools(page).getByRole('button', { name: 'Více' }).click()
    const more = page.getByRole('dialog', { name: 'Více' })
    await expect(more.getByRole('button', { name: 'List mapy' })).toBeVisible()
    for (const name of ['Odpovědní list', 'Exportovat KML', 'Tisk mapy']) await expect(more.getByRole('button', { name })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(more).toHaveCount(0)
    for (const name of ['Odpovědní list', 'Exportovat KML', 'Tisk mapy']) await expect(tools(page).getByRole('button', { name })).toBeVisible()

    await page.setViewportSize({ width: 1366, height: 768 })
    // The places for a photo and a sign are dragged from the row, and the outputs are what the work is for.
    for (const name of [/^Přetáhn.* fotk/, 'Odpovědní list', 'Tisk mapy']) await expect(tools(page).getByRole('button', { name })).toBeVisible()
    await tools(page).getByRole('button', { name: 'Více' }).focus()
    await page.keyboard.press('Enter')
    const option = page.getByRole('dialog', { name: 'Více' }).getByRole('checkbox', { name: 'Koridor začíná 1 NM po SP' })
    for (let i = 0; i < 6 && !await option.evaluate((one) => one === document.activeElement); i += 1) await page.keyboard.press('Tab')
    await page.keyboard.press('Space')
    await expect(option).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(tools(page).getByRole('button', { name: 'Více' })).toBeFocused()
  })

  test('photos outside the corridor of a changed course are shown on the map, one by one until switched off', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    await showOutside(page)
    await expectOutsideShown(page)
    await page.screenshot({ path: testInfo.outputPath('outside.png') })
    // They stay highlighted while the user opens one of them.
    await page.locator('[data-highlighted]').first().click()
    await expect(itemWindow(page)).toBeVisible()
    await expect(page.locator('[data-highlighted]')).toHaveCount(3)
    await itemWindow(page).getByRole('button', { name: 'Odmítnuté' }).click()
    await expect(page.locator('[data-highlighted]')).toHaveCount(2)
    await expect(page.getByTestId('course-undo')).toContainText('2 fotky jsou mimo koridor.')
    await button(page, 'Zrušit zvýraznění').click()
    await expect(page.locator('[data-highlighted]')).toHaveCount(0)
  })

  // 2027-01-01: shown again, the list lay over the last turning point until the page was loaded anew.
  test('the course moves aside each time the list is hidden and shown again', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    /** How far to the right the course goes, in pixels. */
    const rightOfCourse = () => page.locator('.map-surface [data-dot]').evaluateAll((all) => Math.max(...all.map((dot) => dot.getBoundingClientRect().right)))
    await expectWholeCourse(page)
    const beside = await rightOfCourse()
    for (let i = 0; i < 2; i += 1) {
      await button(page, 'Skrýt seznam fotek').click()
      await expect.poll(rightOfCourse).toBeGreaterThan(beside + 50)
      await page.locator('button[data-tour="photos"]').click()
      await expect.poll(rightOfCourse).toBeLessThan(beside + 5)
      await expectWholeCourse(page)
    }
  })

  test('the whole course is beside the list, and one window at a time is whole on the screen', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    await expectWholeCourse(page)

    for (let i = 0; i < 5; i += 1) {
      // The map moves aside for a window that would not fit, so another pin may be off it.
      await button(page, 'Ukázat celou trať').click()
      await expectWholeCourse(page)
      await pins(page).nth(i).click()
      await expect(itemWindow(page)).toHaveCount(1)
      await expect.poll(() => isInWindow(itemWindow(page))).toBe(true)
      await expect.poll(() => isOnTop(itemWindow(page).getByRole('button', { name: 'Odmítnuté' }))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(itemWindow(page)).toHaveCount(0)

    // Moved away by hand it stays there; the button brings all of it back.
    const box = (await page.locator('.map-surface').boundingBox())!
    await page.mouse.move(box.x + 300, box.y + 120)
    await page.mouse.down()
    await page.mouse.move(box.x + 700, box.y + 420, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => (await hiddenPoints(page)).length).toBeGreaterThan(0)
    await button(page, 'Ukázat celou trať').click()
    await expectWholeCourse(page)

    await pins(page).first().click()
    await expect(itemWindow(page)).toHaveCount(1)
    await page.mouse.click(box.x + 130, box.y + 150)
    await expect(itemWindow(page)).toHaveCount(0)
  })
})
