// The photo editor with photos in it, for tests of its main screen.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'

const PHOTO = readFileSync(fileURLToPath(new URL('../../../desktop/e2e/fixtures/photo.jpg', import.meta.url)))
/** Taken in this order; the numbers in the names are the time. */
export const NAMES = ['IMG_20261228_100100.jpg', 'IMG_20261228_100200.jpg', 'IMG_20261228_100300.jpg', 'IMG_20261228_100400.jpg']

/** Open the editor of a new competition with four unplaced photos. */
export async function openWithPhotos(page: Page, baseURL: string) {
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
/** Pictures of the unplaced photos. */
export const inTray = (page: Page) => page.locator('[data-testid^="candidate-thumb-"]')
/** Photos on the sheets, in their order. */
export const onSheets = (page: Page) => page.locator('[data-photo-tile]')
/** Names on the sheets, as a screen reader says them: "Fotka A, IMG_….jpg". */
export const names = (page: Page) => onSheets(page).evaluateAll((tiles) => tiles.map((tile) => /IMG_\w+\.jpg/.exec(tile.getAttribute('aria-label') ?? '')?.[0]))
/** What has just been done, with a button to take it back. */
export const message = (page: Page) => page.getByTestId('undo-message')
