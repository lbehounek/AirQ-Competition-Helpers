import { devices, expect, test, type Page } from '@playwright/test'
import { button, chooseWay, clickMap, drawFourPoints, map, overflow, row } from '../../map-corridors/e2e/support/drawing'
import { readArchive, WITH_VARIANTS } from '../../shared-project-file/e2e/support/archive'
import { createCompetition, prepare } from './support'

// Saving the course, its variants, undo and the comparison (2027-01-01), as a setter uses
// them, on the built web bundle.

/** The stored variants; null before there are any. */
const stored = (page: Page, id: string): Promise<{ open: string | null; variants: { id: string; name: string; drawing: { points: unknown[] } }[] } | null> => page.evaluate(async (competition) => {
  try {
    let dir = await navigator.storage.getDirectory()
    for (const part of ['competitions', competition, 'corridors']) dir = await dir.getDirectoryHandle(part)
    return JSON.parse(await (await (await dir.getFileHandle('variants.json')).getFile()).text())
  } catch { return null }
}, id)
const names = async (page: Page, id: string) => (await stored(page, id))?.variants.map(({ name }) => name) ?? []
const panel = (page: Page) => page.getByRole('region', { name: 'Varianty trati' })
const card = (page: Page, name: string) => panel(page).getByRole('listitem', { name, exact: true })
const chip = (page: Page) => page.getByRole('button', { name: /Ukázat všechny varianty$|^Varianty trati$/ })
const toast = (page: Page) => page.getByTestId('toast')
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Název nové varianty' })
/** The legs in the list of the course. */
const legs = (page: Page) => page.getByRole('list', { name: 'Body a úseky trati' }).locator('button[aria-expanded]').filter({ hasText: '→' })

test('a setter saves, changes, compares, goes back, uses and takes back', async ({ page, context, browser, baseURL }, testInfo) => {
  test.setTimeout(300_000)
  await prepare(context, baseURL!)
  // Without the window of the browser the file is a download.
  await context.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const id = await createCompetition(page)
  await drawFourPoints(page)

  await test.step('the first save asks for a name', async () => {
    await page.keyboard.press('Control+s')
    await expect(nameField(page)).toBeFocused()
    await expect(nameField(page)).toHaveValue('Varianta A')
    await page.keyboard.type('A – rovně')
    await page.keyboard.press('Enter')
    await expect(toast(page)).toContainText('Uložena nová varianta „A – rovně“')
    await expect.poll(() => names(page, id)).toEqual(['A – rovně'])
  })

  await test.step('a change is marked, and saved as another variant', async () => {
    await button(page, 'Přidávat body').click()
    await row(page, 'TP 1 → TP 2').click()
    await button(page, 'Vložit bod').click()
    await expect(legs(page)).toHaveCount(4)
    await expect(chip(page)).toHaveAccessibleName(/^A – rovně, upraveno/)
    await page.keyboard.press('Control+Shift+S')
    await nameField(page).fill('B')
    await nameField(page).press('Enter')
    await expect.poll(() => names(page, id)).toEqual(['A – rovně', 'B'])
    await expect(chip(page)).toHaveAccessibleName(/^B: /)
  })

  await test.step('the two are compared', async () => {
    await button(page, 'Porovnat').click()
    const table = page.getByRole('table', { name: 'Trať na obrazovce a varianta „A – rovně“' })
    await expect(table.getByRole('row', { name: /^Úseky/ })).toContainText('jinak TP 1 → TP 3')
    await page.screenshot({ path: testInfo.outputPath('compared.png') })
    await button(page, 'Otevřít „A – rovně“').click()
    await expect(legs(page)).toHaveCount(3)
    await expect(toast(page)).toContainText('Otevřeno: „A – rovně“')
  })

  await test.step('the used one has its badge, and the steps are still there', async () => {
    await button(page, 'Použít trať').click()
    await expect(page.locator('[data-tour="draw"]')).toHaveText('Upravit trať')
    await page.locator('[data-tour="draw"]').click()
    await chip(page).click()
    await expect(card(page, 'A – rovně')).toContainText('Použitá trať')
    await expect(card(page, 'B')).not.toContainText('Použitá trať')
    await expect(button(page, 'Zpět: otevření „A – rovně“')).toBeEnabled()
    await button(page, 'Zavřít varianty').click()
  })

  await test.step('a change is taken back by the keys, with a message', async () => {
    await button(page.getByRole('list', { name: 'Body a úseky trati' }), 'TP 1').click()
    await page.keyboard.press('Delete')
    await expect(legs(page)).toHaveCount(2)
    await page.keyboard.press('Control+z')
    await expect(toast(page)).toContainText('Vráceno: smazání')
    await expect(legs(page)).toHaveCount(3)
    await expect(chip(page)).not.toHaveAccessibleName(/upraveno/)
  })

  await test.step('a deleted variant comes back', async () => {
    await chip(page).click()
    await button(page, 'Další možnosti: B').click()
    await page.getByRole('menuitem', { name: 'Smazat' }).click()
    await expect(toast(page)).toContainText('Smazána varianta „B“')
    await expect.poll(() => names(page, id)).toEqual(['A – rovně'])
    await button(toast(page), 'Zpět').click()
    await expect.poll(() => names(page, id)).toEqual(['A – rovně', 'B'])
  })

  await test.step('they are there after a reload and in the file', async () => {
    await page.reload()
    await page.locator('[data-tour="draw"]').click()
    await expect(chip(page)).toHaveAccessibleName(/^A – rovně: /)
    await expect(button(page, 'Zpět: není co')).toBeDisabled()
    await button(page, 'Možnosti uložení').click()
    await button(page, 'Uložit soutěž do souboru…').click()
    const write = page.locator('[data-project-dialog="save"] [data-action="write"]')
    await expect(write).toBeEnabled()
    const download = page.waitForEvent('download')
    await write.click()
    // The browser keeps it under a made-up name without the ending.
    const file = testInfo.outputPath('soutez.zip')
    await (await download).saveAs(file)
    expect((await readArchive(file)).variants).toMatchObject({ variants: [{ name: 'A – rovně' }, { name: 'B' }] })

    // On another computer, which has never seen the competition.
    const elsewhere = await browser.newContext({ baseURL })
    await prepare(elsewhere, baseURL!)
    const other = await elsewhere.newPage()
    await openFile(other, file)
    await expect(chip(other)).toHaveAccessibleName(/^A – rovně: /)
    await chip(other).click()
    await expect(panel(other).getByRole('listitem')).toHaveCount(2)
    await button(other, 'Otevřít „B“').click()
    await expect(legs(other)).toHaveCount(4)
    await elsewhere.close()
  })
  expect(errors).toEqual([])
})

// 2027-01-02: the course in use, made of A, was called "B, upraveno" after a look at B, and Ctrl+S wrote it over B.
test('a course made of one variant is never written over the one looked at meanwhile', async ({ page, context, baseURL }) => {
  test.setTimeout(240_000)
  await prepare(context, baseURL!)
  const id = await createCompetition(page)
  const counts = async () => Object.fromEntries((await stored(page, id))!.variants.map(({ name, drawing }) => [name, drawing.points.length]))
  /** Save what is on screen as a new variant, or add a point in the middle of a leg. */
  const saveNew = async (name: string) => {
    await page.keyboard.press('Control+Shift+S')
    await nameField(page).fill(name)
    await nameField(page).press('Enter')
    await expect.poll(() => names(page, id)).toContain(name)
  }
  const addPoint = async (leg: string) => { await row(page, leg).click(); await button(page, 'Vložit bod').click() }
  await drawFourPoints(page)
  await button(page, 'Přidávat body').click()
  await saveNew('A')
  await addPoint('TP 1 → TP 2')
  await saveNew('B')
  await chip(page).click()
  await button(page, 'Otevřít „A“').click()
  await expect(legs(page)).toHaveCount(3)
  await addPoint('SP → TP 1')
  await addPoint('TP 1 → TP 2')
  await expect(legs(page)).toHaveCount(5)
  await button(page, 'Použít trať').click()
  const draw = page.locator('[data-tour="draw"]')
  await expect(draw).toHaveText('Upravit trať')

  await draw.click()
  await expect(chip(page)).toHaveAccessibleName(/^A, upraveno/)
  await chip(page).click()
  await button(page, 'Otevřít „B“').click()
  await button(page, 'Otevřít bez uložení').click()
  await expect(chip(page)).toHaveAccessibleName(/^B: /)
  await button(page, 'Zavřít').click()
  await button(page.getByTestId('course-draft'), 'Zahodit').click()
  await button(page.getByRole('dialog', { name: 'Zahodit rozkreslenou trať?' }), 'Zahodit').click()
  await expect(page.getByTestId('course-draft')).toHaveCount(0)
  // The same after a reload, when nothing is left in memory.
  for (const isReloaded of [false, true]) {
    if (isReloaded) await page.reload()
    await draw.click()
    await expect(chip(page)).toHaveAccessibleName(/^A, upraveno/)
    if (!isReloaded) await button(page, 'Zavřít').click()
  }
  await page.keyboard.press('Control+s')
  await expect(toast(page)).toContainText('Uloženo do „A“')
  expect(await counts()).toEqual({ A: 6, B: 5 })
})

test('a variant that does not fit on the disk is kept here and can be saved again', async ({ page, context, baseURL }) => {
  await prepare(context, baseURL!)
  await context.addInitScript(() => {
    const write = FileSystemFileHandle.prototype.createWritable
    FileSystemFileHandle.prototype.createWritable = function (...options) {
      if (localStorage.getItem('e2e.full') && this.name.startsWith('variants')) return Promise.reject(new DOMException('full', 'QuotaExceededError'))
      return write.apply(this, options)
    }
  })
  const id = await createCompetition(page)
  await drawFourPoints(page)
  await page.evaluate(() => localStorage.setItem('e2e.full', 'yes'))
  await page.keyboard.press('Control+s')
  await nameField(page).press('Enter')
  const alert = page.getByTestId('save-failed')
  await expect(alert).toContainText('na disku není dost místa')
  await expect(toast(page)).toHaveCount(0)
  await expect(chip(page)).toHaveAccessibleName(/^Varianta A: /)
  // 2027-01-02: the menu and Ctrl+S said "Vše je uložené", and the key did not write again.
  await button(page, 'Možnosti uložení').click()
  const menu = page.getByRole('dialog', { name: 'Možnosti uložení' })
  await expect(menu).toContainText('Neuloženo: poslední změny „Varianta A“ jsou jen v tomto okně.')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await page.keyboard.press('Control+s')
  await expect(toast(page)).toContainText('Neuloženo')
  await page.evaluate(() => localStorage.removeItem('e2e.full'))
  await page.keyboard.press('Control+s')
  await expect(toast(page)).toContainText('Uloženo do „Varianta A“')
  await expect(alert).toHaveCount(0)
  expect(await names(page, id)).toEqual(['Varianta A'])
})

// 2027-01-02: at the bare address there was no "Uložit", and nothing said where the course is.
test('a map without a competition says so, and becomes one', async ({ page, context, baseURL }) => {
  await prepare(context, baseURL!)
  await page.goto('/map-corridors/')
  const notice = page.getByTestId('no-competition')
  await expect(notice).toContainText('nepatří k žádné soutěži')
  await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
  await map(page).locator('canvas').waitFor()
  for (const [x, y] of [[0.3, 0.4], [0.5, 0.6], [0.7, 0.4]]) await clickMap(page, x, y)
  await expect(legs(page)).toHaveCount(2)
  await page.keyboard.press('Control+s')
  await button(page.getByRole('dialog', { name: 'Možnosti uložení' }), 'Založit soutěž').click()
  await page.waitForURL((url) => url.searchParams.has('competitionId'))
  await expect(notice).toHaveCount(0)
  await button(page.getByTestId('course-draft'), 'Pokračovat v kreslení').click()
  await expect(legs(page)).toHaveCount(2)
  await page.goto('/')
  await expect(page.getByText('Nová soutěž').first()).toBeVisible()
})

/** Open a competition from a file on the start page and then its drawing; the sample has two variants. */
async function openFile(page: Page, file = WITH_VARIANTS): Promise<string> {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await button(page, 'Otevřít ze souboru').click()
  await (await chooser).setFiles(file)
  await page.locator('[data-card="map"]').click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
  const tools = page.locator('[data-tour="draw"]')
  await tools.waitFor()
  await tools.click()
  await map(page).locator('canvas').waitFor()
  return new URL(page.url()).searchParams.get('competitionId')!
}

test('another variant over a changed course asks first', async ({ page, context, baseURL }) => {
  await prepare(context, baseURL!)
  const id = await openFile(page)
  await chip(page).click()
  await button(page, 'Otevřít „A – po silnici“').click()
  const before = (await stored(page, id))!.variants[0].drawing.points.length
  await button(page, 'Přidávat body').click()
  await clickMap(page, 0.5, 0.5)
  await chip(page).click()
  await button(page, 'Otevřít „B – podél „trati““').click()
  const ask = page.getByRole('dialog', { name: /^Otevřít/ })
  await expect(ask).toContainText('jiná, než jak je uložená ve „A – po silnici“')
  await button(ask, 'Zůstat').click()
  await expect(chip(page)).toHaveAccessibleName(/^A – po silnici, upraveno/)
  await button(page, 'Otevřít „B – podél „trati““').click()
  await button(ask, 'Uložit do „A – po silnici“ a otevřít').click()
  await expect(chip(page)).toHaveAccessibleName(/^B – podél „trati“: /)
  await expect.poll(async () => (await stored(page, id))!.variants[0].drawing.points.length).toBe(before + 1)
})

// The sheet belongs to the competition, so a variant never moves it, but its steps are in the same history.
test('the map sheet stays where it is when variants change, and undo knows it', async ({ page, context, baseURL }) => {
  await prepare(context, baseURL!)
  await openFile(page)
  const panelOfSheet = page.getByTestId('map-sheet-panel'), label = page.getByTestId('map-sheet-label')
  const bar = page.getByRole('toolbar')
  /** Where the sheet lies, as the setter reads it in its panel, and its place on the map. */
  const place = async () => { const { x, y } = (await label.boundingBox())!; return [Math.round(x), Math.round(y)] }
  await page.getByTestId('map-sheet-tool').click()
  await expect(button(bar, 'Zpět: položení listu mapy')).toBeEnabled()
  await button(panelOfSheet, 'A3').click()
  await expect(page.getByTestId('map-sheet-name')).toContainText('A3')
  await page.keyboard.press('Control+z')
  await expect(toast(page)).toContainText('Vráceno: změna listu mapy')
  await expect(page.getByTestId('map-sheet-name')).toContainText('A4')

  // The panel lies over the line with the variant, so it is closed first.
  await button(panelOfSheet, 'Zavřít').click()
  await expect(panelOfSheet).toHaveCount(0)
  await chip(page).click()
  await expect(panel(page)).toBeVisible()
  await button(page, 'Otevřít „A – po silnici“').click()
  await expect(chip(page)).toHaveAccessibleName(/^A – po silnici: /)
  await expect(label).toContainText('A4')
  const before = await place()
  await page.keyboard.press('Control+z')
  await expect(toast(page)).toContainText('Vráceno: otevření')
  expect(await place()).toEqual(before)
  await page.keyboard.press('Control+z')
  await expect(label).toHaveCount(0)
})

// At 1280 the names of the steps pushed the rules under "Použít trať" (2027-01-01).
test('no tool of a wide bar lies over another one', async ({ page, context, baseURL }) => {
  await prepare(context, baseURL!)
  await openFile(page)
  await chip(page).click()
  await button(page, 'Otevřít „A – po silnici“').click()
  for (const width of [900, 1024, 1180, 1280, 1366, 1920]) {
    await page.setViewportSize({ width, height: 768 })
    await expect(async () => {
      const boxes = await page.getByRole('toolbar').getByRole('button').evaluateAll((all) => all.map((one) => { const { left, right } = one.getBoundingClientRect(); return { name: one.textContent, left, right, cut: one.scrollWidth - one.clientWidth } }))
      boxes.forEach((box, i) => {
        expect(box.right, `${width}: ${box.name}`).toBeLessThanOrEqual((boxes[i + 1]?.left ?? width) + 0.5)
        expect(box.cut, `${width}: ${box.name}`).toBeLessThanOrEqual(0)
      })
    }).toPass({ timeout: 10_000 })
  }
})

for (const [width, height] of [[390, 844], [320, 568], [568, 320]] as const) {
  test(`on a phone ${width} x ${height} everything is big enough and nothing is cut off`, async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL, viewport: { width, height }, deviceScaleFactor: 1 })
    await prepare(context, baseURL!)
    const page = await context.newPage()
    await openFile(page)
    /** Every visible button of a part is as large as a finger and inside the window. */
    const fits = async (part: ReturnType<typeof panel>) => {
      await expect(part).toBeVisible()
      await expect(async () => {
        const boxes = await part.getByRole('button').evaluateAll((all) => all.map((one) => { const { left, right, width: w, height: h } = one.getBoundingClientRect(); return { name: one.getAttribute('aria-label') ?? one.textContent, left, right, w, h } }))
        expect(boxes.length).toBeGreaterThan(0)
        for (const box of boxes) {
          expect(box.left, `${box.name}`).toBeGreaterThanOrEqual(0)
          expect(box.right, `${box.name}`).toBeLessThanOrEqual(width + 0.5)
          expect(Math.round(box.h), `${box.name}`).toBeGreaterThanOrEqual(44)
          expect(Math.round(box.w), `${box.name}`).toBeGreaterThanOrEqual(36)
        }
      }).toPass({ timeout: 10_000 })
      expect(await overflow(page)).toBe(0)
    }
    await fits(page.getByRole('toolbar'))
    await chip(page).tap()
    await fits(panel(page))
    await page.screenshot({ path: testInfo.outputPath('list.png') })
    await button(page, /^Porovnat s /).first().tap()
    await fits(page.getByRole('region', { name: 'Porovnání' }))
    const table = page.getByRole('table')
    expect(await table.evaluate((one) => one.scrollWidth - one.clientWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: testInfo.outputPath('compared.png') })
    await button(page, 'Zavřít porovnání').tap()
    await button(page.getByRole('toolbar'), width === 568 ? 'Možnosti uložení' : 'Uložit').tap()
    await fits(page.getByRole('dialog', { name: 'Možnosti uložení' }))
    // The keyboard takes the lower half of a phone held upright.
    if (height > width) expect((await nameField(page).boundingBox())!.y).toBeLessThan(height / 2)
    await context.close()
  })
}

// Both tabs would write the same file; the first one must leave its last variant behind.
test('a competition taken over by another tab takes the last variant with it', async ({ page, context, baseURL }) => {
  await prepare(context, baseURL!)
  const id = await createCompetition(page)
  await drawFourPoints(page)
  await chooseWay(page, 'SP → TP 1', /^Rovně/)
  await page.keyboard.press('Control+s')
  await nameField(page).press('Enter')
  const second = await context.newPage()
  await second.goto(page.url())
  await second.locator('[data-tab-gate="elsewhere"]').getByRole('button').first().click()
  await expect(page.locator('[data-tab-gate="moved"]')).toBeVisible()
  await button(second.getByTestId('course-draft'), 'Pokračovat v kreslení').click()
  await expect(chip(second)).toHaveAccessibleName(/^Varianta A: /)
  expect(await names(second, id)).toEqual(['Varianta A'])
})
