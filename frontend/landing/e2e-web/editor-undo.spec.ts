import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test, expect, type Page } from '@playwright/test'

// 2026-12-31: the X on a sheet deleted a photo with all its edits, and there was no way
// back. Here in a real browser, for real keys, real storage and a real reload.

const PHOTO = readFileSync(fileURLToPath(new URL('../../desktop/e2e/fixtures/photo.jpg', import.meta.url)))
/** Taken in this order; the numbers in the names are the time. */
const NAMES = ['IMG_20261228_100100.jpg', 'IMG_20261228_100200.jpg', 'IMG_20261228_100300.jpg', 'IMG_20261228_100400.jpg']

/** Open the editor of a new competition with four photos in Candidates. */
async function openWithPhotos(page: Page, baseURL: string) {
  const isOwn = (url: string) => new URL(url).origin === new URL(baseURL).origin
  await page.context().route((url) => /^https?:$/.test(url.protocol) && !isOwn(url.href), (route) => route.abort())
  // Tours cover the page. Same keys as in web-smoke.spec.ts.
  await page.addInitScript(() => {
    for (const key of ['airq.mapCorridors.onboarding.v2', 'airq.photoHelper.onboarding.v1']) window.localStorage.setItem(key, 'e2e')
  })
  await page.goto('/')
  await page.getByRole('textbox').fill('Undo 2026')
  await page.getByRole('button', { name: /^Začít umístěním fotek$/ }).click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
  await page.locator('[data-step="editor"]').click()
  await page.waitForURL((url) => url.pathname === '/photo-helper/')
  await expect(page.getByTestId('empty-editor')).toBeVisible()
  // Not in the order they were taken. A byte after the end of the picture makes each file
  // different: the same photo twice is taken only once.
  const files = [2, 0, 3, 1].map((i) => ({ name: NAMES[i], mimeType: 'image/jpeg', buffer: Buffer.concat([PHOTO, Buffer.from([i])]) }))
  await page.locator('[data-tour="import"] input[type="file"]').setInputFiles(files)
  await expect(inTray(page)).toHaveCount(4)
}
const inTray = (page: Page) => page.locator('[data-testid^="candidate-thumb-"]')
const onSheets = (page: Page) => page.locator('[data-photo-tile]')
/** Names on the sheets, as a screen reader says them: "Fotka A, IMG_….jpg". */
const names = (page: Page) => onSheets(page).evaluateAll((tiles) => tiles.map((tile) => /IMG_\w+\.jpg/.exec(tile.getAttribute('aria-label') ?? '')?.[0]))
const message = (page: Page) => page.getByTestId('undo-message')
const saved = (page: Page) => expect(page.getByTestId('save-status')).toHaveText('Uloženo')

test('a removed photo comes back by the message, by the button and by the keys', async ({ page, baseURL }) => {
  await openWithPhotos(page, baseURL!)

  await test.step('all photos go to the sheets by the time they were taken', async () => {
    await page.getByRole('button', { name: 'Rozmístit na listy' }).click()
    await expect.poll(() => names(page)).toEqual(NAMES)
    await expect(inTray(page)).toHaveCount(0)
  })

  await test.step('X sends a photo to Candidates; the message takes it back', async () => {
    await page.getByRole('button', { name: 'Vrátit do Kandidátů' }).nth(1).click()
    await expect(inTray(page)).toHaveCount(1)
    await expect(message(page)).toContainText('Fotka je zpět v Kandidátech.')
    await message(page).getByRole('button', { name: 'Vrátit' }).click()
    await expect.poll(() => names(page)).toEqual(NAMES)
  })

  await test.step('the bin deletes; Ctrl+Z brings the photo back with its picture', async () => {
    await page.getByRole('button', { name: 'Vrátit do Kandidátů' }).nth(1).click()
    await page.getByRole('button', { name: 'Smazat fotku' }).click()
    await expect(inTray(page)).toHaveCount(0)
    await expect(message(page)).toContainText('Fotka je smazaná.')
    await page.keyboard.press('Control+z')
    await expect(inTray(page)).toHaveCount(1)
    await page.keyboard.press('Control+z')
    await expect.poll(() => names(page)).toEqual(NAMES)
    await page.keyboard.press('Control+Shift+Z')
    await expect(onSheets(page)).toHaveCount(3)
    await page.keyboard.press('Control+z')
    await expect(onSheets(page)).toHaveCount(4)
  })

  await test.step('in a text field Ctrl+Z belongs to the text', async () => {
    await page.getByRole('heading', { name: 'SP - TPX' }).click()
    await page.locator('input[type="text"]:focus').fill('Trať A')
    await page.keyboard.press('Control+z')
    await expect(onSheets(page)).toHaveCount(4)
    await page.keyboard.press('Escape')
  })

  await test.step('what came back is stored: it is there after a reload, with its file', async () => {
    await saved(page)
    await page.reload()
    // The whole app loads again; on a busy machine that took over 20 s.
    await expect.poll(() => names(page), { timeout: 60_000 }).toEqual(NAMES)
    await expect(page.locator('[data-photo-tile] canvas')).toHaveCount(4)
    await expect(page.getByRole('button', { name: 'Vrátit', exact: true })).toBeDisabled()
  })
})

test('the sheets can be worked with by the keyboard alone', async ({ page, baseURL }) => {
  await openWithPhotos(page, baseURL!)
  await page.getByRole('button', { name: 'Rozmístit na listy' }).press('Enter')
  await expect(onSheets(page)).toHaveCount(4)

  await onSheets(page).first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(onSheets(page).nth(1)).toBeFocused()
  await page.keyboard.press('Delete')
  await expect.poll(() => names(page)).toEqual([NAMES[0], NAMES[2], NAMES[3]])
  // The focus is on the photo that took the place, not lost.
  await expect(onSheets(page).nth(1)).toBeFocused()
  await page.keyboard.press('Control+z')
  await expect.poll(() => names(page)).toEqual(NAMES)

  await onSheets(page).nth(2).press('Enter')
  await expect(page.locator('.MuiModal-root canvas').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.MuiModal-root')).toHaveCount(0)
})

test('a setting on all photos and "delete all" can be undone too', async ({ page, baseURL }) => {
  await openWithPhotos(page, baseURL!)
  const dialog = page.getByRole('dialog')

  await test.step('all candidates are deleted after one question, and come back', async () => {
    await page.getByRole('button', { name: 'Smazat všechny' }).click()
    await expect(dialog).toContainText('Smazat 4 fotky z Kandidátů?')
    await dialog.getByRole('button', { name: 'Smazat 4 fotky' }).click()
    await expect(inTray(page)).toHaveCount(0)
    await message(page).getByRole('button', { name: 'Vrátit' }).click()
    await expect(inTray(page)).toHaveCount(4)
  })

  await test.step('"use on all" in the photo dialog is taken back in its message', async () => {
    await page.getByRole('button', { name: 'Rozmístit na listy' }).click()
    await expect(onSheets(page)).toHaveCount(4)
    await onSheets(page).first().click()
    const brightness = dialog.locator('input[type="range"][min="-100"][max="100"]').first()
    await brightness.focus()
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
    await dialog.getByRole('button', { name: 'Použít na vše' }).first().click()
    await expect(dialog.getByRole('status')).toContainText('Jas +5: nastaveno na 4 fotkách na listech')
    await dialog.getByRole('button', { name: 'Vrátit', exact: true }).click()
    // This photo keeps its own value, the next one has none again.
    await expect(brightness).toHaveValue('5')
    await dialog.getByRole('button', { name: 'Další fotka' }).click()
    await expect(brightness).toHaveValue('0')
  })
})
