import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { writeGpsJpeg } from '../../desktop/e2e/gpsPhoto'
import { button, overflow } from '../../map-corridors/e2e/support/drawing'

// The photo map with a finger and with a mouse (2026-12-31). On a phone its windows lay under
// each other, nothing could be put on the map without dragging, and the course ended up
// under the photo list. Only a real browser knows what lies over what.

const BLANK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const POINTS = { SP: [15.3, 49.5], TP1: [15.42, 49.53], TP2: [15.5, 49.48], FP: [15.38, 49.44] } as const
/** A course through these points, as a file. */
const kml = (points: Record<string, readonly [number, number]>) => `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${
  Object.entries(points).map(([name, at]) => `<Placemark><name>${name}</name><Point><coordinates>${at.join(',')},0</coordinates></Point></Placemark>`).join('')
}<Placemark><name>trat</name><LineString><coordinates>${Object.values(points).map((at) => `${at.join(',')},0`).join(' ')}</coordinates></LineString></Placemark></Document></kml>`
const courseFile = (points: Record<string, readonly [number, number]>) => ({ name: 'trat.kml', mimeType: 'application/xml', buffer: Buffer.from(kml(points)) })

/** Answer everything outside with a blank picture and keep the tours away. */
async function prepare(context: BrowserContext, baseURL: string): Promise<void> {
  await context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL).origin, (route) =>
    route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: BLANK_PNG }))
  await context.addInitScript(() => {
    for (const key of ['airq.mapCorridors.onboarding.v3', 'airq.photoHelper.onboarding.v1']) window.localStorage.setItem(key, 'e2e')
    window.localStorage.setItem('app-locale', 'cz')
  })
}

/** The files a user has: a course, five photos along it and two without GPS. */
function files(outputPath: (name: string) => string) {
  // Each at another second: two files with the same content are one photo.
  let second = 10
  const photo = (name: string, at?: readonly [number, number]) =>
    writeGpsJpeg(outputPath(name), { dateTimeOriginal: `2026:07:20 10:00:${second++}`, ...(at && { lng: at[0], lat: at[1] }) })
  return {
    course: courseFile(POINTS),
    photos: [
      ...([[15.34, 49.51], [15.4, 49.525], [15.45, 49.5113], [15.47, 49.47], [15.42, 49.4533]] as const).map((at, i) => photo(`kostel${i + 1}.jpg`, at)),
      photo('bez1.jpg'), photo('bez2.jpg'),
    ],
  }
}

/** From the start page to the map with the course and all seven photos. */
async function openWithPhotos(page: Page, context: BrowserContext, baseURL: string, outputPath: (name: string) => string): Promise<string> {
  await prepare(context, baseURL)
  await page.goto('/')
  await page.getByRole('textbox').fill('Fotky 2026')
  await button(page, 'Začít tratí').click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
  await expect(page.getByTestId('empty-map')).toBeVisible()
  const { course, photos } = files(outputPath)
  const input = page.getByTestId('map-tools').locator('input[type="file"]')
  await input.setInputFiles(course)
  await expect(page.getByTestId('empty-map')).toHaveCount(0)
  await input.setInputFiles(photos)
  await expect(page.getByText('5 fotek na mapě, 2 bez GPS')).toBeVisible({ timeout: 60_000 })
  await expect(pins(page)).toHaveCount(5)
  return new URL(page.url()).searchParams.get('competitionId')!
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
const labels = (page: Page) => page.getByTestId('point-label')
const listRow = (page: Page, name: string) => page.locator('[data-tour="photos"]').getByText(name, { exact: true })
const openList = (page: Page) => page.getByRole('button', { name: /^Fotky\s\d+$/ }).and(page.locator('[data-tour="photos"]'))

/** Whether nothing lies over the middle of the element: what a finger there would hit is in it. */
const isOnTop = (element: Locator) => element.evaluate((node) => {
  const { left, top, width, height } = node.getBoundingClientRect()
  const hit = document.elementFromPoint(left + width / 2, top + height / 2)
  return hit !== null && node.contains(hit)
})
/** Whether the whole element is in the window. */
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

    await openList(page).tap()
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
    const tray = page.getByTestId('nogps-tray')
    await expect(tray).toContainText('(2)')
    await tray.getByRole('button', { name: /bez1/ }).tap()
    await expect(page.getByTestId('crosshair')).toBeVisible()
    await expect(tray).toHaveCount(0)
    await button(page, 'Umístit sem').tap()
    await expect(itemWindow(page)).toContainText('bez1.jpg')
    // It counted two until the kind was chosen.
    await expect(tray).toContainText('(1)')
    await expect.poll(async () => (await session(page, id)).noGpsPhotos.length).toBe(1)
    await itemWindow(page).getByRole('button', { name: 'Zavřít' }).tap()
    await expect(pins(page)).toHaveCount(6)

    await button(page, 'Umístit na mapu: znak').tap()
    await button(page, 'Umístit sem').tap()
    await expect.poll(async () => (await session(page, id)).groundMarkers?.length).toBe(1)
  })

  test('held sideways, the tools are one row and the list stands beside the map', async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width: 844, height: 390 })
    await openWithPhotos(page, context, baseURL!, (name) => testInfo.outputPath(name))
    expect((await page.getByTestId('map-tools').boundingBox())!.height).toBeLessThan(64)
    const map = (await page.locator('.map-surface').boundingBox())!, list = (await page.locator('[data-tour="photos"]').boundingBox())!
    expect(list.x).toBeGreaterThanOrEqual(map.x + map.width - 1)
    expect(map.height).toBeGreaterThan(180)
    await expect(listRow(page, 'kostel1.jpg')).toBeVisible()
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

test.describe('with a mouse on a computer', () => {
  test.use({ viewport: { width: 1366, height: 768 } })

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
