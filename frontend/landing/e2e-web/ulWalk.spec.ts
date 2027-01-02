import fs from 'node:fs'
import path from 'node:path'
import { writeGpsJpeg } from '../../desktop/e2e/gpsPhoto'
import { expect, test, type Page } from '@playwright/test'
import { button, clickMap, map, overflow, row } from '../../map-corridors/e2e/support/drawing'
import { prepare } from './support'
import { readSheetPdf } from './support/printedSheet'

// The walk of an author of a course for ultralights, class B, by the rules of LAA ČR
// (2027-01-02): found the competition, draw the course, put photos and signs beside it, read
// the check, correct one thing, and print. What the answer sheet says is compared with
// distances counted here, by another formula than the app uses.

/** Pictures of the walk go where UL_SCREENS says, for a person to look at; else among the results of the test. */
const shot = (page: Page, name: string, out: (file: string) => string) => {
  const dir = process.env.UL_SCREENS
  if (dir) fs.mkdirSync(dir, { recursive: true })
  return page.screenshot({ path: dir ? path.join(dir, `walk-${name}.png`) : out(`walk-${name}.png`) })
}

/** The stored session of the map, as `courseDrawing.spec.ts` reads it. */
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

/** Write signs into the stored session, as if they had been placed by hand. The map is not open meanwhile. */
const putSigns = (page: Page, id: string, signs: readonly { id: string; lng: number; lat: number; type: string }[]) => page.evaluate(async ([competition, markers]) => {
  let dir = await navigator.storage.getDirectory()
  for (const part of ['competitions', competition as string, 'corridors']) dir = await dir.getDirectoryHandle(part)
  const file = await dir.getFileHandle('session.json')
  const stored = JSON.parse(await (await file.getFile()).text())
  stored.groundMarkers = markers
  const writing = await file.createWritable()
  await writing.write(JSON.stringify(stored))
  await writing.close()
}, [id, signs] as const)

type LngLat = readonly [number, number]

/**
 * Kilometres between two places by the haversine formula on a sphere of 6371.0088 km. The app
 * measures with its own code; two ways that agree to ten metres are what a judge can rely on.
 */
function kmBetween([aLng, aLat]: LngLat, [bLng, bLat]: LngLat): number {
  const rad = Math.PI / 180, dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371.0088 * Math.asin(Math.sqrt(h))
}

/** The place at a part of the way from one place to another. On legs of tens of kilometres the straight line in degrees leaves the great circle by less than a metre. */
const between = ([aLng, aLat]: LngLat, [bLng, bLat]: LngLat, part: number): LngLat => [aLng + (bLng - aLng) * part, aLat + (bLat - aLat) * part]

/** Eight points from left to right, up and down, 10 to 20 km apart after three steps of zoom. */
const CLICKS = [[0.12, 0.45], [0.23, 0.62], [0.34, 0.42], [0.45, 0.62], [0.56, 0.42], [0.67, 0.62], [0.78, 0.42], [0.89, 0.6]] as const
/** Where on its leg each of the twelve photos lies: (leg, part of the leg). Far enough from the points and from each other. */
const PHOTOS = [[0, 0.5], [1, 0.35], [1, 0.75], [2, 0.5], [3, 0.3], [3, 0.7], [4, 0.5], [5, 0.3], [5, 0.7], [6, 0.3], [6, 0.55], [6, 0.8]] as const

test('an author of a class B course founds it, draws, places, checks, corrects and prints', async ({ page, context, baseURL }, testInfo) => {
  test.setTimeout(1_500_000)
  const out = (file: string) => testInfo.outputPath(file)
  await prepare(context, baseURL!)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1366, height: 850 })
  await page.goto('/')
  const ul = button(page, 'Ultralehké létání (UL)')
  await page.getByRole('textbox').waitFor()
  // This version may be built with the discipline not yet offered.
  test.skip(await ul.count() === 0, 'ultralight flying is not offered by this build')

  let id = ''
  await test.step('found the competition: class B, C is chosen beforehand', async () => {
    await page.getByRole('textbox').fill('Pohár UL 2027')
    await ul.click()
    const classes = page.getByTestId('ul-class')
    await expect(classes.getByRole('button', { name: 'B, C', pressed: true })).toBeVisible()
    await expect(classes.getByRole('button', { name: 'A', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await shot(page, '01-found', out)
    await button(page, 'Začít tratí').click()
    await page.waitForURL((url) => url.pathname === '/map-corridors/')
    id = new URL(page.url()).searchParams.get('competitionId')!
    await expect(page.getByTestId('empty-map')).toBeVisible()
    await expect(page.locator('header')).toContainText('UL · B, C')
  })

  await test.step('draw eight points; they are VBT, OB 1 … KBT and the lengths are in km', async () => {
    await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
    await map(page).locator('canvas').waitFor()
    for (let i = 0; i < 3; i += 1) {
      await button(page, 'Přiblížit').click()
      await page.waitForTimeout(500) // the map moves on its own clock
    }
    for (const [x, y] of CLICKS) await clickMap(page, x, y)
    await row(page, 'OB 6 → KBT').waitFor()
    await expect(row(page, 'VBT → OB 1')).toContainText(/\d\skm/)
    await expect(page.getByRole('list', { name: 'Body a úseky trati' })).not.toContainText(/\bNM\b|\bTP\b|\bSP\b/)
    await shot(page, '02-drawing', out)
    await button(page, 'Použít trať').click()
    await expect(page.locator('[data-tour="draw"]')).toHaveText('Upravit trať')
  })

  await expect(page.locator('header')).toContainText('Uloženo', { timeout: 60_000 })
  const stored = await session(page, id)
  const lines: LngLat[][] = stored.drawing.legs.map((leg: { line: LngLat[] }) => leg.line)
  /** The two ends of a leg. */
  const ends = (leg: number) => [lines[leg][0], lines[leg][lines[leg].length - 1]] as const
  const places = PHOTOS.map(([leg, part]) => between(...ends(leg), part))
  const photoName = (i: number) => `foto${String(i + 1).padStart(2, '0')}.jpg`
  const list = page.locator('[data-tour="photos"]'), send = page.locator('[data-tour="send"]')
  const checks = page.getByTestId('laa-checks-button')

  await test.step('twelve photos along the course become track photos 1 to 12', async () => {
    const files = places.map(([lng, lat], i) => writeGpsJpeg(out(photoName(i)), { dateTimeOriginal: `2027:05:20 10:${i + 10}:00`, lng, lat }))
    await page.getByTestId('map-tools').locator('input[type="file"]').setInputFiles(files)
    // Reading twelve photos takes its time on a busy computer.
    await expect(page.getByTestId('photo-pin')).toHaveCount(12, { timeout: 180_000 })
    await expect(page.getByText(/^Importuji/)).toHaveCount(0, { timeout: 180_000 })
    for (let i = 0; i < 12; i += 1) {
      await list.getByText(photoName(i), { exact: true }).click()
      await button(page, 'Fotka trati').click()
      await button(page, String(i + 1)).click()
      if (i === 0) {
        // A photo may stand right after VBT; its window says how far it is and how far from the axis.
        await expect(page.getByTestId('place-facts')).toHaveText(/^Vzdálenost od VBT: \d+,\d\d\skm · \d+\sm od osy$/)
        await shot(page, '03-photo-window', out)
      }
      await page.keyboard.press('Escape')
    }
    await expect(send).toContainText('(12)')
    // Nothing here breaks the rules, and the check says so without being asked.
    await expect(checks).toHaveAttribute('title', 'Kontrola podle řádu LAA: vše v pořádku')
  })

  await test.step('four signs: letters at two turning points, a symbol on a leg, and by mistake a symbol at OB 5', async () => {
    const [ob2] = ends(2), [ob4] = ends(4), [ob5] = ends(5)
    const [lng, lat] = between(...ends(2), 0.25)
    await page.goto('/')
    await putSigns(page, id, [
      { id: 's1', lng: ob2[0], lat: ob2[1], type: 'LETTER_E' }, { id: 's2', lng: ob4[0], lat: ob4[1], type: 'LETTER_K' },
      { id: 's3', lng, lat, type: 'PI' }, { id: 's4', lng: ob5[0], lat: ob5[1], type: 'HASH' },
    ])
    await page.locator('[data-card="map"]').click()
    await expect(page.getByTestId('photo-pin')).toHaveCount(12)
  })

  await test.step('the check is quiet: a number on a button; opened, it names the place and the article', async () => {
    await expect(page.getByTestId('laa-checks-count')).toHaveText('1')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await shot(page, '04-checks-closed', out)
    await checks.click()
    const panel = page.getByTestId('laa-checks')
    await expect(panel.getByTestId('laa-check')).toHaveCount(1)
    await expect(panel.getByTestId('laa-check')).toContainText('Znak Mřížka leží u bodu OB 5. U otočného bodu má být písmeno, symboly patří na trať.')
    await expect(panel.getByTestId('laa-check')).toContainText(/čl\.\s2\.\d+/)
    await shot(page, '05-checks-open', out)
  })

  await test.step('correct it from the list: the line opens the sign, a letter is chosen, nothing is left', async () => {
    await page.getByTestId('laa-checks').getByTestId('laa-check').click()
    const groups = page.getByRole('group', { name: 'Otočné body' })
    await expect(groups.getByRole('button')).toHaveCount(7)
    await expect(page.getByRole('group', { name: 'K vyhledání' }).getByRole('button')).toHaveCount(9)
    await shot(page, '06-sign-window', out)
    await groups.getByRole('button', { name: 'Písmeno M' }).click()
    await expect(page.getByTestId('laa-checks')).toContainText('vše v pořádku')
    await expect.poll(async () => (await session(page, id)).groundMarkers.find((sign: { id: string }) => sign.id === 's4').type).toBe('LETTER_M')
    await shot(page, '07-checks-clean', out)
    await page.keyboard.press('Escape')
    await page.getByTestId('laa-checks').getByRole('button', { name: 'Zavřít kontrolu' }).click()
  })

  await test.step('the answer sheet: numbers, km from VBT and OB, the same as counted here', async () => {
    await button(page, 'Odpovědní list').click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByTestId('answer-sheet-title')).toHaveText('Odpovědní listUltralehké létání · třída B, C')
    await expect(sheet.locator('thead')).toHaveText('Číslo fotkyVzdálenost (km)Od bodu')
    const rows = await sheet.locator('tbody tr').evaluateAll((all) => all.map((one) => [...one.querySelectorAll('td')].map((cell) => cell.textContent ?? '')))
    for (let i = 0; i < 12; i += 1) {
      const [leg] = PHOTOS[i], [number, distance, from] = rows[i]
      expect(number).toBe(String(i + 1))
      expect(from).toBe(leg === 0 ? 'VBT' : `OB ${leg}`)
      expect(distance).toMatch(/^\d+,\d\d$/)
      // Two decimals are ten metres: the two ways of counting must agree to that.
      expect(Math.abs(Number(distance.replace(',', '.')) - kmBetween(ends(leg)[0], places[i]))).toBeLessThanOrEqual(0.011)
    }
    expect(rows.flat().join(' ')).not.toMatch(/\bNM\b|\bSP\b|\bTP\b|\bFP\b/)
    await shot(page, '08-answer-sheet', out)
    // What goes to the printer is the same table: the page is caught instead of a printer.
    const printed = page.waitForEvent('console', (message) => message.text().startsWith('PRINTED'))
    await page.evaluate(() => {
      new MutationObserver((changes) => changes.forEach((change) => change.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLIFrameElement)) return
        node.addEventListener('load', () => { node.contentWindow!.print = () => console.log(`PRINTED ${node.contentDocument!.body.innerText}`) })
      }))).observe(document.body, { childList: true })
    })
    await sheet.getByRole('button', { name: 'Tisk' }).click()
    const paper = (await printed).text()
    expect(paper).toContain('Ultralehké létání · třída B, C')
    for (const [number, distance, from] of rows.slice(0, 12)) expect(paper.replace(/\s+/g, ' ')).toContain(`${number} ${distance} ${from}`)
    // The printed frame has the keyboard now, so the sheet is closed beside it.
    await page.mouse.click(8, 400)
    await expect(sheet).toHaveCount(0)
  })

  await test.step('the map of the rules: an A4 sheet at 1 : 200 000 with its margin in km, printed as a page of the paper', async () => {
    await page.locator('[data-tour="draw"]').click()
    const panel = page.getByTestId('map-sheet-panel')
    await page.getByTestId('map-sheet-tool').click()
    await expect(page.getByTestId('map-sheet-name')).toHaveText('A4 · 1 : 200 000 · 57 × 40 km')
    await expect(panel).toContainText(/Volný okraj u hrany/)
    await expect(panel).not.toContainText(/\bNM\b/)
    await expect.poll(async () => (await session(page, id)).mapSheet).toMatchObject({ paper: 'a4', scale: 200_000 })
    await shot(page, '09-map-sheet', out)
    const started = page.waitForEvent('download', { timeout: 300_000 })
    await button(panel, 'Tisk listu (PDF)').click()
    const download = await started, file = out('sheet.pdf')
    expect(download.suggestedFilename()).toBe('map-sheet-pohar-ul-2027-a4-200000.pdf')
    await download.saveAs(file)
    const pdf = readSheetPdf(fs.readFileSync(file))
    expect([Math.round(pdf.pageMm.width), Math.round(pdf.pageMm.height)].sort()).toEqual([210, 297])
    expect(pdf.isPrintedAsIs).toBe(true)
    if (process.env.UL_SCREENS) {
      fs.copyFileSync(file, path.join(process.env.UL_SCREENS, 'walk-09-map-sheet.pdf'))
      fs.writeFileSync(path.join(process.env.UL_SCREENS, 'walk-09-map-sheet.jpg'), pdf.jpeg)
    }
    await page.locator('button[name="close"]').click()
    await expect(page.getByTestId('photo-pin')).toHaveCount(12)
  })

  await test.step('it fits a phone, a phone held sideways and a small computer', async () => {
    for (const [width, height] of [[320, 568], [390, 844], [568, 320], [1024, 768]]) {
      await page.setViewportSize({ width, height })
      await expect(checks).toBeVisible()
      expect(await overflow(page), `${width}x${height}`).toBe(0)
      await checks.click({ trial: true })
      await shot(page, `10-map-${width}x${height}`, out)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await checks.click()
    await expect(page.getByTestId('laa-checks')).toBeInViewport({ ratio: 1 })
    await shot(page, '10-checks-390x844', out)
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1366, height: 850 })
  })

  await test.step('both photo sheets: numbers through both, titles with VBT, OB and KBT, one PDF of two pages', async () => {
    await send.click()
    await page.waitForURL((url) => url.pathname === '/photo-helper/')
    await expect(page.locator('[data-photo-tile]')).toHaveCount(12)
    await expect(page.getByText(/VBT - OB/).first()).toBeVisible()
    await shot(page, '11-editor', out)
    await page.locator('button[data-tour="export"]').click()
    // A reminder, never a stop: track photos of the rules have their object in a circle.
    const reminder = page.getByRole('dialog')
    await expect(reminder).toContainText('12 traťových fotek nemá objekt vyznačený kroužkem')
    await expect(reminder).toContainText('čl. 2.8.7(a)')
    await shot(page, '12-editor-before-pdf', out)
    const started = page.waitForEvent('download', { timeout: 600_000 })
    await button(reminder, 'Vytvořit i tak').click()
    const download = await started
    const file = out('sheets.pdf')
    await download.saveAs(file)
    const pdf = fs.readFileSync(file)
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    // Two sheets, so two pages.
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(2)
    if (process.env.UL_SCREENS) fs.copyFileSync(file, path.join(process.env.UL_SCREENS, 'walk-13-photo-sheets.pdf'))
  })

  await test.step('switched to class A on the start page, it says so everywhere', async () => {
    await page.locator('[data-step="home"]').click()
    await page.getByTestId('ul-class').getByRole('button', { name: 'A', exact: true }).click()
    await expect(page.locator('header')).toContainText('UL · A')
    await shot(page, '14-start-class-a', out)
    await page.locator('[data-card="map"]').click()
    await expect(page.locator('header')).toContainText('UL · A')
    await checks.click()
    await expect(page.getByTestId('laa-checks')).toContainText('Třída A')
    await shot(page, '15-class-a-checks', out)
    await button(page, 'Odpovědní list').click()
    await expect(page.getByTestId('answer-sheet-title')).toContainText('třída A')
    await page.keyboard.press('Escape')
  })

  expect(errors).toEqual([])
  expect(await overflow(page)).toBe(0)
})

for (const discipline of ['Rally', 'Přesné létání']) {
  test(`a competition of ${discipline} looks as it did`, async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(300_000)
    await prepare(context, baseURL!)
    await page.goto('/')
    await page.getByRole('textbox').fill(`${discipline} 2027`)
    await button(page, discipline).click()
    await expect(page.getByTestId('ul-class')).toHaveCount(0)
    await button(page, 'Začít tratí').click()
    await page.waitForURL((url) => url.pathname === '/map-corridors/')
    await expect(page.locator('header')).toContainText(discipline)
    await expect(page.locator('header')).not.toContainText('UL')
    await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
    await map(page).locator('canvas').waitFor()
    for (let i = 0; i < 3; i += 1) {
      await button(page, 'Přiblížit').click()
      await page.waitForTimeout(500)
    }
    for (const [x, y] of CLICKS.slice(0, 3)) await clickMap(page, x, y)
    await expect(row(page, 'SP → TP 1')).toContainText(/\d\sNM/)
    await expect(page.getByRole('list', { name: 'Body a úseky trati' })).not.toContainText(/VBT|KBT|\bOB\b|\bkm\b/)
    await button(page, 'Použít trať').click()
    await expect(page.locator('[data-tour="draw"]')).toHaveText('Upravit trať')
    await expect(page.getByTestId('laa-checks-button')).toHaveCount(0)
    // Precision flying has no answer sheet.
    if (discipline !== 'Rally') return void await expect(button(page, 'Odpovědní list')).toHaveCount(0)
    await button(page, 'Odpovědní list').click()
    await expect(page.getByTestId('answer-sheet-title')).toHaveCount(0)
    await expect(page.getByRole('dialog').locator('thead')).toHaveText('Označení fotkyVzdálenostOd TP')
    await shot(page, '20-rally-answer-sheet', (file) => testInfo.outputPath(file))
    await page.keyboard.press('Escape')
  })
}
