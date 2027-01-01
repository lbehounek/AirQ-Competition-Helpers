import { test, expect, type Page } from '@playwright/test'
import { NAMES, inTray, message, names, onSheets, openWithPhotos } from './support/editorPage'

// 2026-12-31: the X on a sheet deleted a photo with all its edits, and there was no way
// back. Here in a real browser, for real keys, real storage and a real reload.

const saved = (page: Page) => expect(page.getByTestId('save-status')).toHaveText('Uloženo')

test('a removed photo comes back by the message, by the button and by the keys', async ({ page, baseURL }) => {
  await openWithPhotos(page, baseURL!)

  await test.step('all photos go to the sheets by the time they were taken', async () => {
    await page.getByRole('button', { name: 'Rozmístit na listy' }).click()
    await expect.poll(() => names(page)).toEqual(NAMES)
    await expect(inTray(page)).toHaveCount(0)
  })

  await test.step('X takes a photo off the sheet; the message takes it back', async () => {
    await page.getByRole('button', { name: 'Vrátit mezi nezařazené' }).nth(1).click()
    await expect(inTray(page)).toHaveCount(1)
    await expect(message(page)).toContainText('Fotka je zpět mezi nezařazenými.')
    await message(page).getByRole('button', { name: 'Vrátit' }).click()
    await expect.poll(() => names(page)).toEqual(NAMES)
  })

  await test.step('the bin deletes; Ctrl+Z brings the photo back with its picture', async () => {
    await page.getByRole('button', { name: 'Vrátit mezi nezařazené' }).nth(1).click()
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

test('the keyboard stays among the unplaced photos (2027-01-01: it fell to the top of the page)', async ({ page, baseURL }) => {
  await openWithPhotos(page, baseURL!)
  const tray = page.locator('[data-tray-photo]')
  const ids = await tray.evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute('data-tray-photo')))
  const tile = (i: number) => page.locator(`[data-tray-photo="${ids[i]}"]`)

  await tile(1).focus()
  await page.keyboard.press('Delete')
  await expect(tray).toHaveCount(3)
  await expect(tile(2)).toBeFocused()
  // The button under the photo goes away with it.
  await tile(2).locator('xpath=..').getByRole('button', { name: 'Smazat fotku' }).press('Enter')
  await expect(tray).toHaveCount(2)
  await expect(tile(3)).toBeFocused()

  await page.keyboard.press('Control+Space')
  // Exact: the mark on each photo is called so too, with the name of the photo.
  await page.getByRole('button', { name: 'Zrušit výběr', exact: true }).press('Enter')
  await expect(tile(3)).toBeFocused()
})

test('a setting on all photos and "delete all" can be undone too', async ({ page, baseURL }) => {
  await openWithPhotos(page, baseURL!)
  const dialog = page.getByRole('dialog')

  await test.step('all unplaced photos are deleted after one question, and come back', async () => {
    await page.getByRole('button', { name: 'Smazat všechny' }).click()
    await expect(dialog).toContainText('Smazat 4 nezařazené fotky?')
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
