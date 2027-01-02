import fs from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { button, overflow } from '../../map-corridors/e2e/support/drawing'
import { createCompetition, prepare } from './support'
import { lookAt, metresBetween, readSheetPdf } from './support/printedSheet'

// The map sheet on the built web (2027-01-01): laid on the map, moved, printed, and the
// printed page measured. Only a real browser draws the map that is printed, and only the
// finished file says whether 1 km really is 5 mm on the paper.

/** A course around Slaný that fills an A4 at 1 : 200 000: four points towards its corners and one in the middle. */
const POINTS = {
  SP: [13.74, 50.1], 'TP 1': [13.76, 50.33], 'TP 2': [14.05, 50.21], 'TP 3': [14.33, 50.34], FP: [14.31, 50.09],
} as const satisfies Record<string, readonly [number, number]>
const kml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${
  Object.entries(POINTS).map(([name, at]) => `<Placemark><name>${name}</name><Point><coordinates>${at.join(',')},0</coordinates></Point></Placemark>`).join('')
}<Placemark><name>trat</name><LineString><coordinates>${Object.values(POINTS).map((at) => `${at.join(',')},0`).join(' ')}</coordinates></LineString></Placemark></Document></kml>`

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

test('a map sheet is laid around the course, moved, and printed at true scale', async ({ page, context, baseURL }, testInfo) => {
  test.setTimeout(240_000)
  await prepare(context, baseURL!)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const id = await createCompetition(page)
  await page.getByTestId('map-tools').locator('input[type="file"]').setInputFiles({ name: 'slany.kml', mimeType: 'application/xml', buffer: Buffer.from(kml) })
  await expect(page.getByTestId('empty-map')).toHaveCount(0)
  await page.locator('[data-tour="draw"]').click()
  const tool = page.getByTestId('map-sheet-tool'), label = page.getByTestId('map-sheet-label'), panel = page.getByTestId('map-sheet-panel')
  const sheet = async () => (await session(page, id)).mapSheet as { lng: number; lat: number; orientation: string; paper: string; scale: number } | undefined

  await test.step('one click lays an A4 around the course', async () => {
    await expect(tool).toBeVisible()
    expect(await sheet()).toBeUndefined()
    await tool.click()
    await expect(panel).toBeVisible()
    await expect(page.getByTestId('map-sheet-name')).toHaveText('A4 · 1 : 200 000 · 57 × 40 km')
    await expect(label).toHaveText('Posunout list')
    await expect(panel).toContainText('List je umístěn podle trati.')
    await expect.poll(sheet).toMatchObject({ paper: 'a4', orientation: 'landscape', scale: 200_000 })
    const { lng, lat } = (await sheet())!
    expect(lng).toBeCloseTo(14.035, 1)
    expect(lat).toBeCloseTo(50.215, 1)
    expect(await overflow(page)).toBe(0)
  })
  const laid = (await sheet())!

  let moved = laid
  await test.step('it moves with the arrows and by dragging its label, and the map under it stays', async () => {
    await label.focus()
    await page.keyboard.press('Shift+ArrowRight')
    // 5 km at this latitude are 0.070° of longitude.
    await expect.poll(async () => (await sheet())!.lng - laid.lng).toBeCloseTo(0.07, 2)
    // The course is 42 km wide on a map of 57 km: 5 km to the side and its westernmost point is in the margin of 2 NM.
    await expect(panel).toContainText('SP leží v okraji listu.')
    moved = (await sheet())!

    const box = (await label.boundingBox())!
    await page.mouse.move(box.x + 12, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + 52, box.y + box.height / 2 + 30, { steps: 6 })
    await page.mouse.up()
    const dragged = (await label.boundingBox())!
    expect(dragged.x - box.x).toBeGreaterThan(30)
    expect(dragged.y - box.y).toBeGreaterThan(20)
    await expect.poll(async () => (await sheet())!.lat).toBeLessThan(moved.lat - 0.01)
  })

  await test.step('undo takes the drag back, and the course brings the sheet home', async () => {
    await page.keyboard.press('Control+z')
    // Back where the arrows left it: 5 km to the east along the sheet, which is not quite along the parallel.
    await expect.poll(sheet).toMatchObject({ lng: moved.lng, lat: moved.lat })
    await button(panel, 'Umístit podle trati').click()
    await expect(panel).toContainText('List je umístěn podle trati.')
    await expect.poll(sheet).toMatchObject({ lng: laid.lng, lat: laid.lat })
  })

  await test.step('the printed page is the paper, and 1 km on it is 5 mm', async () => {
    const started = page.waitForEvent('download')
    await button(panel, 'Tisk listu (PDF)').click()
    // The wait is said: the button is busy until the file is there.
    await expect(button(panel, 'Připravuji list…')).toBeDisabled()
    const download = await started
    expect(download.suggestedFilename()).toBe('map-sheet-kresleni-2026-a4-200000.pdf')
    const file = testInfo.outputPath('sheet.pdf')
    await download.saveAs(file)
    await expect(button(panel, 'Tisk listu (PDF)')).toBeEnabled()
    await expect(page.getByText('List je uložen jako PDF.', { exact: false })).toBeVisible()

    const pdf = readSheetPdf(fs.readFileSync(file))
    // An A4 on its side to a hundredth of a millimetre, filled by the picture from corner to corner.
    expect(pdf.pageMm.width).toBeCloseTo(297, 2)
    expect(pdf.pageMm.height).toBeCloseTo(210, 2)
    expect(pdf.pictureMm).toEqual({ ...pdf.pageMm, x: 0, y: 0 })
    expect(pdf.pixels).toEqual({ width: 3508, height: 2480 })
    expect(pdf.isPrintedAsIs).toBe(true)

    const seen = await lookAt(page, pdf.jpeg, 297), perMm = seen.width / 297
    expect([seen.width, seen.height]).toEqual([3508, 2480])
    // The frame of the map stands 5 mm from the edge of the paper on every side.
    expect(seen.frame.left / perMm).toBeCloseTo(5, 0)
    expect((seen.width - seen.frame.right) / perMm).toBeCloseTo(5, 0)
    expect(seen.frame.top / perMm).toBeCloseTo(5, 0)
    expect((seen.height - seen.frame.bottom) / perMm).toBeCloseTo(5, 0)

    // Every point of the course was printed; from the west they are SP, TP 1, TP 2, FP, TP 3.
    expect(seen.discs).toHaveLength(5)
    const printed = [POINTS.SP, POINTS['TP 1'], POINTS['TP 2'], POINTS.FP, POINTS['TP 3']]
    const worst = { mm: 0, pair: '' }
    for (let i = 0; i < printed.length; i += 1) {
      for (let j = i + 1; j < printed.length; j += 1) {
        const onPaper = Math.hypot(seen.discs[j].x - seen.discs[i].x, seen.discs[j].y - seen.discs[i].y) / perMm
        // 1 : 200 000: 200 m on the ground are 1 mm on the paper.
        const off = Math.abs(onPaper - metresBetween(printed[i], printed[j]) / 200)
        if (off > worst.mm) Object.assign(worst, { mm: off, pair: `${i}-${j}: ${onPaper.toFixed(2)} mm` })
      }
    }
    testInfo.annotations.push({ type: 'scale', description: `worst of 10 distances is ${worst.mm.toFixed(3)} mm off (${worst.pair})` })
    expect(worst.mm, worst.pair).toBeLessThan(0.5)
    // North is up: TP 1 is printed above SP, 23 km on the ground are about 128 mm.
    expect((seen.discs[0].y - seen.discs[1].y) / perMm).toBeGreaterThan(120)
  })

  await test.step('the sheet stays with the competition', async () => {
    await page.reload()
    expect(await sheet()).toMatchObject({ lng: laid.lng, lat: laid.lat, paper: 'a4' })
  })
  expect(errors).toEqual([])
})

// Regression, 2027-01-02: a sheet whose base map failed to load was saved with coarse blocks in
// it and reported as done. Now the pictures are asked for again and the print is refused.
test('a sheet is not printed when its base map does not load, and the wait can be given up', async ({ page, context, baseURL }) => {
  test.setTimeout(480_000)
  await prepare(context, baseURL!)
  await createCompetition(page)
  await page.getByTestId('map-tools').locator('input[type="file"]').setInputFiles({ name: 'slany.kml', mimeType: 'application/xml', buffer: Buffer.from(kml) })
  await expect(page.getByTestId('empty-map')).toHaveCount(0)
  await page.locator('[data-tour="draw"]').click()
  await page.getByTestId('map-sheet-tool').click()
  const panel = page.getByTestId('map-sheet-panel')
  await expect(panel).toBeVisible()
  let downloads = 0
  page.on('download', () => { downloads += 1 })

  await test.step('every picture of the base map fails: three tries, then a message that names the network', async () => {
    // The print never uses the pictures of Mapy.com; both other providers are cut off.
    await page.route(/arcgisonline\.com|api\.mapbox\.com|tiles\.mapbox\.com/, (route) => route.abort('internetdisconnected'))
    await button(panel, 'Tisk listu (PDF)').click()
    await expect(page.getByTestId('map-sheet-print-cancel')).toBeVisible()
    await expect(panel.getByText('Podkladovou mapu se nepodařilo načíst celou', { exact: false })).toBeVisible({ timeout: 120_000 })
    await expect(button(panel, 'Tisk listu (PDF)')).toBeEnabled()
    expect(downloads).toBe(0)
  })

  await test.step('a wait on a line that never answers is given up with one click, and nothing is said', async () => {
    await page.unroute(/arcgisonline\.com|api\.mapbox\.com|tiles\.mapbox\.com/)
    // Never answered, never failed: the wait would last until the map has been silent for its time.
    await page.route(/arcgisonline\.com|api\.mapbox\.com|tiles\.mapbox\.com/, () => {})
    await button(panel, 'Tisk listu (PDF)').click()
    await page.getByTestId('map-sheet-print-cancel').click()
    await expect(button(panel, 'Tisk listu (PDF)')).toBeEnabled()
    await expect(page.getByTestId('map-sheet-print-cancel')).toHaveCount(0)
    await expect(panel.getByText('nepodařilo', { exact: false })).toHaveCount(0)
    expect(downloads).toBe(0)
  })

  await test.step('some squares never come: the user is told how many and prints without them only when asked', async () => {
    await page.unroute(/arcgisonline\.com|api\.mapbox\.com|tiles\.mapbox\.com/)
    // Always the same squares, as with a provider that does not have them: every one whose last number ends in 0 or 5.
    await page.route(/arcgisonline\.com/, (route) => (/[05]$/.test(new URL(route.request().url()).pathname) ? route.fulfill({ status: 503, body: '' }) : route.continue()))
    await button(panel, 'Tisk listu (PDF)').click()
    const anyway = panel.getByRole('button', { name: /^Přesto vytisknout \(\d+ čtverc/ })
    await expect(anyway).toBeVisible({ timeout: 150_000 })
    await expect(panel).toContainText('Část podkladové mapy se nenačetla ani napotřetí')
    expect(downloads).toBe(0)
    await anyway.click()
    await expect(panel.getByText('Pozor, část podkladové mapy chybí', { exact: false })).toBeVisible({ timeout: 150_000 })
    expect(downloads).toBe(1)
  })
})
