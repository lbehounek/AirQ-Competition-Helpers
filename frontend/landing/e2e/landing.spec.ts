import { test, expect, type Page } from '@playwright/test'

const START = /^Začít umístěním fotek$|^Start with photo placement$/
const NEW = /^Začít novou soutěž$|^Start a new competition$/
const title = (page: Page) => page.getByRole('heading', { level: 1 })
const card = (page: Page, step: 'map' | 'editor') => page.locator(`[data-card="${step}"]`)
const language = (page: Page) => page.getByTestId('language')

/**
 * Create a competition and come back to the start page. Creating one opens the
 * map; this server has only the start page, so that request is answered here.
 */
async function createCompetition(page: Page, name: string) {
  const more = page.getByRole('button', { name: NEW })
  const start = page.getByRole('button', { name: START })
  await expect(more.or(start).first()).toBeVisible()
  if (await more.isVisible()) await more.click()
  await page.getByRole('textbox').fill(name)
  await start.click()
  await page.waitForURL(/\/map-corridors\/\?/)
  await page.goto('/')
  await expect(title(page)).toHaveText(name)
}

test.describe('Start page — core flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(/\/(map-corridors|photo-helper)\/\?/, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>app</title>' }))
    await page.goto('/')
  })

  test('1. loads with Czech UI by default and no console errors', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.reload()
    await expect(title(page)).toHaveText('Nástroje pro navigační soutěže')
    await expect(page).toHaveTitle('Příprava soutěže · AirQ')
    expect(errors, `unexpected console errors: ${errors.join(' | ')}`).toEqual([])
  })

  test('2. the language is switched in the bar and persists after reload', async ({ page }) => {
    await language(page).click()
    await expect(title(page)).toHaveText('Navigation Flying Tools')
    await page.reload()
    await expect(title(page)).toHaveText('Navigation Flying Tools')
    await language(page).click()
    await expect(title(page)).toHaveText('Nástroje pro navigační soutěže')
  })

  test('3. the first visit offers the form and locks both steps', async ({ page }) => {
    await expect(page.getByRole('button', { name: START })).toBeDisabled()
    await expect(page.locator('[data-step="map"]')).toBeDisabled()
    await expect(page.locator('[data-step="editor"]')).toBeDisabled()
  })

  test('4. a created competition is the current one', async ({ page }) => {
    await createCompetition(page, 'Test Rally 2026')
    await expect(page.locator('[data-step="home"]')).toContainText('Test Rally 2026')
    await expect(page.locator('[data-step="map"]')).toBeEnabled()
  })

  test('5. the discipline is changed and persists', async ({ page }) => {
    await createCompetition(page, 'Discipline Test')
    const pressed = (name: string) => page.getByRole('button', { name, exact: true })
    await expect(pressed('Rally')).toHaveAttribute('aria-pressed', 'true')
    await pressed('Přesné létání').click()
    await expect(pressed('Přesné létání')).toHaveAttribute('aria-pressed', 'true')
    // The bar follows what is stored, so the write is finished before the reload.
    await expect(page.locator('[data-step="home"]')).toContainText('Přesné létání')
    await page.reload()
    await expect(pressed('Přesné létání')).toHaveAttribute('aria-pressed', 'true')
  })

  test('6. deletes the current competition and opens the other one', async ({ page }) => {
    await createCompetition(page, 'First Competition')
    await createCompetition(page, 'Second Competition')
    await page.getByRole('button', { name: 'Smazat', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Smazat', exact: true }).click()
    await expect(title(page)).toHaveText('First Competition')
    await expect(page.getByText('Second Competition')).toHaveCount(0)
  })

  test('7. an older competition can be opened again', async ({ page }) => {
    await createCompetition(page, 'Alpha')
    await createCompetition(page, 'Bravo')
    await page.getByRole('button', { name: 'Starší soutěže (1)' }).click()
    await page.getByRole('button', { name: 'Otevřít soutěž Alpha' }).click()
    await expect(title(page)).toHaveText('Alpha')
  })

  test('8. a new name is stored', async ({ page }) => {
    await createCompetition(page, 'Old name')
    await page.getByRole('button', { name: 'Přejmenovat' }).click()
    await page.getByRole('textbox').fill('New name')
    await page.getByRole('button', { name: 'Uložit název' }).click()
    await expect(title(page)).toHaveText('New name')
    await page.reload()
    await expect(title(page)).toHaveText('New name')
  })

  test('9. a step opens its app with the competition and discipline', async ({ page }) => {
    await createCompetition(page, 'URL Target')
    for (const [step, path] of [['map', '/map-corridors/'], ['editor', '/photo-helper/']] as const) {
      await card(page, step).click()
      await page.waitForURL((url) => url.pathname === path)
      const params = new URL(page.url()).searchParams
      expect(params.get('competitionId')).toMatch(/^comp-/)
      expect(params.get('discipline')).toBe('rally')
      await page.goto('/')
      await expect(title(page)).toHaveText('URL Target')
    }
  })

  // 2026-12-28: the page kept in memory by the browser came back with a spinner
  // on the opened step and every button disabled.
  test('10. the browser\'s Back button leads to a usable page', async ({ page }) => {
    await createCompetition(page, 'Back again')
    await card(page, 'editor').click()
    await page.waitForURL(/\/photo-helper\//)
    await page.goBack()
    await expect(title(page)).toHaveText('Back again')
    await expect(card(page, 'editor')).toBeEnabled()
  })

  // Review of PR #151, finding F3, 2026-12-23: the two buttons stayed beside the
  // longer banner text and left it a column about one word wide.
  test('11. the clean-up banner keeps its text readable at 320 px', async ({ page }) => {
    await createCompetition(page, 'Old Competition')
    await createCompetition(page, 'Open Competition')
    // Age the first one: 60 days without a change makes it a candidate.
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      const file = await root.getFileHandle('competitions-index.json')
      const index = JSON.parse(await (await file.getFile()).text())
      const old = index.competitions.find((c: { name: string }) => c.name === 'Old Competition')
      old.createdAt = old.lastModified = new Date(Date.now() - 60 * 86_400_000).toISOString()
      const out = await file.createWritable()
      await out.write(JSON.stringify(index))
      await out.close()
    })
    await page.setViewportSize({ width: 320, height: 800 })
    await page.reload()

    const banner = page.getByRole('alert').filter({ hasText: 'beze změny déle než 30 dní' })
    const message = await banner.locator('.MuiAlert-message').boundingBox()
    const action = await banner.locator('.MuiAlert-action').boundingBox()
    expect(message!.width).toBeGreaterThan(180)
    expect(action!.y).toBeGreaterThanOrEqual(message!.y + message!.height)
    expect(action!.x + action!.width).toBeLessThanOrEqual(320)
    // Text cut off inside the message would not show in the sizes above.
    const hidden = await banner.locator('.MuiAlert-message').evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(hidden).toBe(0)
  })

  // 2026-12-24: at phone widths the "new competition" button was beyond the right edge.
  test('12. the page fits a phone in every state', async ({ page }) => {
    // Seven states at four sizes: on a busy machine more than the usual 30 s (2026-12-30).
    // Each single check keeps its own short limit.
    test.slow()
    const fits = async (state: string) => {
      for (const [width, height] of [[320, 700], [375, 700], [440, 900], [844, 390]]) {
        await page.setViewportSize({ width, height })
        // For some milliseconds after the change the browser still reports the size
        // before (measured 2026-12-29). Measured then, a page that fits 440 px would
        // pass for one that fits 320.
        await expect.poll(() => page.evaluate(() => window.innerWidth), { message: `${state}, window ${width} px wide` }).toBe(width)
        // Polled as well: the layout may follow a moment later. What really sticks out stays.
        await expect.poll(
          () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
          { message: `${state} at ${width} px`, timeout: 3000 },
        ).toBeLessThanOrEqual(0)
        // 2026-12-28: stacked cards had no height and showed as two thin lines.
        for (const card of await page.locator('[data-card]').all()) {
          const cut = await card.evaluate((el) => el.scrollHeight - el.clientHeight)
          expect(cut, `${state} at ${width} px, content cut off a card`).toBeLessThanOrEqual(0)
        }
      }
    }
    for (const which of ['Czech', 'English']) {
      await fits(`${which}, first visit`)
      await language(page).click()
      await expect(title(page)).toHaveText(which === 'Czech' ? /Navigation/ : /navigační/)
    }
    await createCompetition(page, 'Short')
    await createCompetition(page, 'MistrovstviCeskeRepublikyVLeteckeNavigaci2026SDlouhymNazvem')
    await page.getByRole('button', { name: /^Starší soutěže/ }).click()
    await fits('a long name and the older list')
    await page.getByRole('button', { name: 'Přejmenovat' }).click()
    await fits('rename')
    await page.getByRole('button', { name: 'Zrušit' }).click()
    await page.getByRole('button', { name: NEW }).click()
    await fits('new competition')
    await page.getByRole('button', { name: 'Zrušit' }).click()
    await page.getByRole('button', { name: 'Smazat', exact: true }).click()
    await fits('delete question')
  })
})
