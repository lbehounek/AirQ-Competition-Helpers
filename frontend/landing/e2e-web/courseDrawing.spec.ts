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
    await expect(map(page).locator('a[href="https://www.openstreetmap.org/copyright"]')).toHaveText('© OpenStreetMap contributors')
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
    await expect(question(page)).toContainText('TP 2 bude nově TP 3')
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

// 2026-12-31: the search ran in the page itself, which stood still for seconds with a long leg.
test('the page stays usable while the ways of a leg of 300 km are searched', async ({ page, context, baseURL }) => {
  await prepare(context, baseURL!)
  await createCompetition(page)
  await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
  await map(page).locator('canvas').waitFor()
  await clickMap(page, 0.17, 0.5)
  // The longest time the page did not get to anything else.
  await page.evaluate(() => {
    const seen = window as unknown as { longestPause: number }
    let last = performance.now()
    seen.longestPause = 0
    setInterval(() => {
      const now = performance.now()
      seen.longestPause = Math.max(seen.longestPause, now - last)
      last = now
    }, 20)
  })
  const start = Date.now()
  await clickMap(page, 0.83, 0.5)
  const ways = page.getByRole('group', { name: 'Kudy povede úsek SP → FP' })
  await expect(ways.getByText('Hledám cesty…')).toBeVisible()
  expect(page.workers().some((worker) => worker.url().includes('/legSearch.worker-'))).toBe(true)
  await expect(ways.getByRole('button', { name: /^Kombinace/ })).toBeVisible({ timeout: 60_000 })
  const pause = await page.evaluate(() => (window as unknown as { longestPause: number }).longestPause)
  console.log(`searched in ${Date.now() - start} ms, longest pause of the page ${Math.round(pause)} ms`)
  // The combination alone takes about 3 s and cannot be interrupted.
  expect(pause).toBeLessThan(1500)
})

// 2026-12-31: messages covered one another on a phone, or left nothing of the map.
/** Put photos and a sign beside the middle of a leg, as if they had been imported and placed there. */
const putBesideLeg = (page: Page, id: string, leg: number, photos: readonly (string | null)[]) => page.evaluate(async ([competition, at, labels]) => {
  let dir = await navigator.storage.getDirectory()
  for (const part of ['competitions', competition as string, 'corridors']) dir = await dir.getDirectoryHandle(part)
  const file = await dir.getFileHandle('session.json')
  const stored = JSON.parse(await (await file.getFile()).text())
  const [[aLng, aLat], [bLng, bLat]] = stored.drawing.legs[at as number].line
  const place = { lng: (aLng + bLng) / 2, lat: (aLat + bLat) / 2 }
  stored.markers = (labels as (string | null)[]).map((label, i) => ({ id: `m${i}`, photoId: `p${i}`, name: `IMG_20260614_10${i}.jpg`, ...place, ...(label && { label }) }))
  stored.groundMarkers = [{ id: 's', ...place, type: 'LETTER_A' }]
  const writing = await file.createWritable()
  await writing.write(JSON.stringify(stored))
  await writing.close()
}, [id, leg, photos] as const)

// Found by a walk through the app on 2026-12-31: the summary of a change spoke only of photos
// with a label, and as if everything had already happened.
test('the question before a change names every photo that will leave the corridor, and fits', async ({ page, context, baseURL }, testInfo) => {
  test.setTimeout(180_000)
  await prepare(context, baseURL!)
  const id = await createCompetition(page)
  await drawFourPoints(page)
  for (const leg of ['SP → TP 1', 'TP 1 → TP 2', 'TP 2 → FP']) await chooseWay(page, leg, /^Rovně/)
  await button(page, 'Použít trať').click()
  await expect(photoMap(page)).toHaveText('Upravit trať')
  await page.goto('/')
  await putBesideLeg(page, id, 1, ['A', 'B', null, null, null])
  await page.goto(`/map-corridors/?competitionId=${id}`)
  await photoMap(page).click()
  await expect(row(page, 'TP 1 → TP 2')).toBeVisible()

  const point = map(page).locator('.maplibregl-marker').filter({ hasText: 'TP 2' }).first()
  const box = (await point.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  for (let i = 1; i <= 10; i += 1) await page.mouse.move(box.x + box.width / 2 + 6 * i, box.y + box.height / 2 + 20 * i)
  await page.mouse.up()
  await button(page, 'Použít změnu').click()
  await expect(question(page)).toContainText('Po změně bude 5 fotek mimo koridor: A, B; bez štítku v úseku TP 1 → TP 2 (3)')
  await expect(question(page)).toContainText('Po změně bude 1 znak mimo koridor: Písmeno A')

  for (const [width, height] of [[320, 568], [390, 844], [440, 956], [844, 390], [820, 1180], [1366, 768], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    await expect(button(question(page), 'Použít změnu')).toBeInViewport({ ratio: 1 })
    const wide = await question(page).evaluate((dialog) => [...dialog.querySelectorAll('*')].filter((one) => one.getBoundingClientRect().right > innerWidth || one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).display !== 'inline' && !one.closest('svg')).map((one) => one.className))
    expect(wide, `${width} x ${height}`).toEqual([])
    expect(await overflow(page)).toBe(0)
    await page.screenshot({ path: testInfo.outputPath(`${width}x${height}.png`) })
  }
})

for (const [width, height] of [[320, 568], [568, 320], [390, 700]]) {
  test(`leaves the map in view beside its messages at ${width} x ${height}`, async ({ page, context, baseURL }, testInfo) => {
    await prepare(context, baseURL!)
    await context.route(/arcgisonline\.com|api\.mapy\.com/, (route) => route.abort())
    await context.route('**/airspace.json', (route) => route.abort())
    const shot = (name: string) => page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
    await page.setViewportSize({ width, height })
    await createCompetition(page)
    await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
    await map(page).locator('canvas').waitFor()
    await clickMap(page, 0.4, 0.45) // clear of the tools and of the messages
    const stack = page.getByTestId('notice-stack')
    await expect(stack).toBeVisible()
    await expect(stack).toHaveText(/Letecké prostory se nezobrazují.*Zobrazit \(2\)/)
    const room = (await map(page).boundingBox())!
    expect((await stack.boundingBox())!.height).toBeLessThan(room.height * 0.35)
    await shot('one-line')
    await button(stack, /^Zobrazit/).click()
    await expect(stack).toContainText('Mapový podklad se nenačetl')
    const opened = (await stack.boundingBox())!
    expect(opened.y).toBeGreaterThanOrEqual(room.y)
    expect(opened.y + opened.height).toBeLessThanOrEqual(room.y + room.height)
    expect(await overflow(page)).toBe(0)
    await shot('opened')
    await button(page, 'Zavřít').first().click()
    await expect(photoMap(page)).toBeVisible()
    const mapBox = (await page.locator('.maplibregl-map').boundingBox())!
    // The bars of the app alone take 147 px of a phone held sideways.
    expect(mapBox.height).toBeGreaterThan(height * 0.4)
    expect(await overflow(page)).toBe(0)
    await shot('photo-map')
    // The missing tiles come by themselves when the network is back.
    await context.unroute(/arcgisonline\.com|api\.mapy\.com/)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(page.getByText(/^Mapový podklad se nenačetl/)).toHaveCount(0)
  })
}
