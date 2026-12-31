import { test, expect, type Page } from '@playwright/test'

// 2026-12-31: "The list of competitions could not be loaded" on the live page. Each case once
// in a real Chromium, with its real storage and Web Locks; the details are in
// `src/__tests__/listNotLoaded.test.tsx`. Safari cannot be run here: the WebKit of Playwright
// has no such storage at all, so what Safari lacks is taken away from Chromium.

const NAME = 'Web List 2026'
const CREATE = 'Začít umístěním fotek'

/** Answer everything outside with nothing: no map tiles, no usage reports. */
test.beforeEach(({ context, baseURL }) =>
  context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL!).origin, (route) => route.abort()))

/** Create a competition and come back to the start page. */
async function createCompetition(page: Page, name = NAME) {
  await page.goto('/')
  await page.getByRole('textbox').fill(name)
  await page.getByRole('button', { name: CREATE }).click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
}
/** Nothing sticks out on the phones people have, upright and on the side. */
async function fitsPhones(page: Page) {
  for (const [width, height] of [[320, 568], [390, 844], [440, 956], [844, 390]]) {
    await page.setViewportSize({ width, height })
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width} px`).toBeLessThanOrEqual(width)
  }
}

test('a hung tab does not keep the list from the others', async ({ page, context }) => {
  await createCompetition(page)
  const hung = await context.newPage()
  await hung.goto('/icon.svg')
  await hung.evaluate(() => new Promise<void>((held) => {
    void navigator.locks.request('airq-competitions-index', () => { held(); return new Promise(() => {}) })
  }))

  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible({ timeout: 5_000 })
  await expect(page.locator('[data-card="map"]')).toBeEnabled()

  await test.step('a change says that the other tab is in the way', async () => {
    await page.getByRole('button', { name: 'Přesné létání', exact: true }).click()
    await expect(page.getByText('drží jiná karta')).toBeVisible()
    await fitsPhones(page)
  })
  await test.step('and works once that tab is closed', async () => {
    await hung.close()
    await page.getByRole('button', { name: 'Přesné létání', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Přesné létání', exact: true })).toHaveAttribute('aria-pressed', 'true')
  })
})

test('a competition opened meanwhile is still the open one on the way back from a tool', async ({ page, context }) => {
  await createCompetition(page, 'Older')
  await page.goto('/')
  await page.locator('[data-action="new"]').click()
  await page.getByRole('textbox').fill(NAME)
  await page.getByRole('button', { name: CREATE }).click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible()
  const hung = await context.newPage()
  await hung.goto('/icon.svg')
  await hung.evaluate(() => new Promise<void>((held) => {
    void navigator.locks.request('airq-competitions-index', () => { held(); return new Promise(() => {}) })
  }))

  await page.getByRole('button', { name: 'Starší soutěže (1)' }).click()
  await page.getByRole('button', { name: 'Otevřít soutěž Older' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Older' })).toBeVisible()
  await page.locator('[data-card="map"]').click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
  await hung.close()
  await page.locator('[data-step="home"]').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Older' })).toBeVisible()
})

test('a refused storage is named, with a retry', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.storage.getDirectory = () => Promise.reject(new DOMException('denied', 'SecurityError'))
  })
  await page.goto('/')
  await expect(page.getByText('neotevřel úložiště')).toBeVisible()
  await expect(page.getByText('open-storage / SecurityError')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Zkusit znovu' })).toBeEnabled()
  await fitsPhones(page)
})

test.describe('on an iPhone before iOS 26', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' })
  test('the page says that the system has to be updated', async ({ page }) => {
    await page.addInitScript(() => { Reflect.deleteProperty(FileSystemFileHandle.prototype, 'createWritable') })
    await page.goto('/')
    await expect(page.getByText('Je potřeba iOS nebo iPadOS 26')).toBeVisible()
    await expect(page.getByText('browser / createWritable')).toBeVisible()
    await expect(page.getByRole('link', { name: /Windows/ })).toHaveCount(0)
    await fitsPhones(page)
  })
})
