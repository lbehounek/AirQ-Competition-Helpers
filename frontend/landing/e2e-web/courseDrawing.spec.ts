import fs from 'node:fs'
import { writeGpsJpeg } from '../../desktop/e2e/gpsPhoto'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { button, chooseWay, clickMap, drawFourPoints, map, overflow, question, row } from '../../map-corridors/e2e/support/drawing'

// Drawing a course on the built web bundle (2026-12-30), with the real map data that are
// part of it: from an empty competition to a changed course, its file and back.

const BLANK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

/** Answer everything outside with a blank picture and keep the tours away. Returns what was asked for. */
async function prepare(context: BrowserContext, baseURL: string): Promise<URL[]> {
  const outside: URL[] = []
  await context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL).origin, (route) => {
    outside.push(new URL(route.request().url()))
    return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: BLANK_PNG })
  })
  await context.addInitScript(() => {
    for (const key of ['airq.mapCorridors.onboarding.v3', 'airq.photoHelper.onboarding.v1']) window.localStorage.setItem(key, 'e2e')
    window.localStorage.setItem('app-locale', 'cz')
  })
  return outside
}

/** Create a competition on the start page; ends on its empty map. */
async function createCompetition(page: Page): Promise<string> {
  await page.goto('/')
  await page.getByRole('textbox').fill('Kreslení 2026')
  await button(page, 'Začít tratí').click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
  await expect(page.getByTestId('empty-map')).toBeVisible()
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
const photoMap = (page: Page) => page.locator('[data-tour="draw"]')

test('a course is drawn, used, changed, taken back, exported and loaded again', async ({ page, context, baseURL }, testInfo) => {
  test.setTimeout(180_000)
  const outside = await prepare(context, baseURL!)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const id = await createCompetition(page)

  await test.step('draw, and let a leg follow a road', async () => {
    await drawFourPoints(page)
    await chooseWay(page, 'SP → TP 1', /^Silnice/)
    await expect(row(page, 'SP → TP 1')).toContainText('Bez koridoru')
    await expect.poll(async () => (await session(page, id)).drawingDraft?.legs[0].along).toBe('road')
  })

  await test.step('it waits for another day, on the map and on the start page', async () => {
    await page.reload()
    await expect(page.getByTestId('course-draft')).toBeVisible()
    await page.locator('[data-step="home"]').click()
    await expect(page.locator('[data-card="map"]')).toContainText('Rozkreslená trať')
    await page.locator('[data-card="map"]').click()
    await button(page.getByTestId('course-draft'), 'Pokračovat v kreslení').click()
    await expect(row(page, 'SP → TP 1')).toContainText('Silnice')
  })

  await test.step('use it', async () => {
    await button(page, 'Použít trať').click()
    await expect(photoMap(page)).toHaveText('Upravit trať')
    const { geojson, leftSegments, drawingDraft } = await session(page, id)
    expect(geojson.features.filter((f: { geometry: { type: string } }) => f.geometry.type === 'Point')).toHaveLength(4)
    expect(leftSegments).not.toBeNull()
    expect(drawingDraft).toBeUndefined()
  })

  await test.step('put a photo beside it', async () => {
    const [[lng, lat]] = (await session(page, id)).drawing.legs[1].line
    const photo = writeGpsJpeg(testInfo.outputPath('kostel.jpg'), { lng: lng + 0.01, lat })
    await page.getByTestId('map-tools').locator('input[type="file"]').setInputFiles(photo)
    await expect.poll(async () => (await session(page, id)).markers.length).toBe(1)
  })
  const first = await session(page, id)

  await test.step('change it after reading what that does, and take it back', async () => {
    await photoMap(page).click()
    await expect(button(page, 'Přidávat body')).toHaveAttribute('aria-pressed', 'false')
    await row(page, 'TP 1 → TP 2').click()
    await button(page, 'Vložit bod').click()
    await expect(row(page, 'TP 3 → FP')).toBeVisible()
    for (const leg of ['TP 1 → TP 2', 'TP 2 → TP 3']) await chooseWay(page, leg, /^Rovně/)
    await button(page, 'Použít změnu').click()
    await expect(question(page)).toContainText('TP 2 je teď TP 3')
    await expect(question(page)).toContainText('Fotky zůstanou, kde jsou.')
    await button(question(page), 'Použít změnu').click()
    await expect(page.getByTestId('course-undo')).toBeVisible()
    const changed = await session(page, id)
    expect(changed.geojson).not.toEqual(first.geojson)
    expect(changed.markers).toEqual(first.markers)
    await button(page, 'Vrátit předchozí trať').click()
    await expect.poll(async () => (await session(page, id)).geojson).toEqual(first.geojson)
  })

  await test.step('its KML brings the same course', async () => {
    const download = page.waitForEvent('download')
    await button(page, 'Exportovat KML').click()
    const file = await (await download).path()
    expect(fs.readFileSync(file, 'utf8')).toContain('OpenStreetMap')
    await page.getByTestId('map-tools').locator('input[type="file"]').setInputFiles({ name: 'trat.kml', mimeType: 'application/xml', buffer: fs.readFileSync(file) })
    await expect(question(page)).toContainText('Trať nakreslenou v aplikaci nahradí jiná.')
    await button(question(page), 'Nahradit trať').click()
    await expect.poll(async () => (await session(page, id)).drawing).toBeUndefined()
    const loaded = await session(page, id)
    expect(loaded.leftSegments).toEqual(first.leftSegments)
    expect(loaded.gates).toEqual(first.gates)
  })

  expect(errors).toEqual([])
  // Nothing of the course goes anywhere: outside are only map tiles and the usage reports.
  const [lng, lat] = first.drawing.points[1].at as [number, number]
  for (const url of outside) expect(decodeURIComponent(url.href)).not.toMatch(new RegExp(`${lng.toFixed(3)}|${lat.toFixed(3)}|Kreslení`))
})

// A tab opened before a deploy: the files it asks for are gone, and the hosting answers with
// the start page and status 200 (2026-12-30).
test('a tab from before an update says so, saves the course and loads itself anew', async ({ page, context, baseURL }) => {
  await prepare(context, baseURL!)
  let isOld = true
  await context.route('**/course-data/**', (route) => (isOld ? route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Start</title>' }) : route.continue()))
  const id = await createCompetition(page)
  await drawFourPoints(page)
  await expect(page.getByText('Aplikace byla mezitím aktualizována.')).toBeVisible()
  await expect.poll(async () => (await session(page, id)).drawingDraft?.points.length).toBe(4)
  isOld = false
  await button(page, 'Uložit a načíst znovu').first().click()
  await button(page.getByTestId('course-draft'), 'Pokračovat v kreslení').click()
  await chooseWay(page, 'SP → TP 1', /^Silnice/)
})

for (const width of [390, 320]) {
  test(`fits a phone ${width} px wide`, async ({ page, context, baseURL }) => {
    await prepare(context, baseURL!)
    await page.setViewportSize({ width, height: 700 })
    await createCompetition(page)
    expect(await overflow(page)).toBe(0)
    await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
    await expect(map(page).locator('canvas')).toBeVisible()
    for (const [x, y] of [[0.3, 0.4], [0.5, 0.6], [0.7, 0.4]]) await clickMap(page, x, y)
    await expect(row(page, 'TP 1 → FP')).toBeVisible()
    expect(await overflow(page)).toBe(0)
    await button(page, 'Použít trať').click()
    await expect(photoMap(page)).toHaveText('Upravit trať')
    expect(await overflow(page)).toBe(0)
  })
}
