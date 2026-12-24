import { test, expect, type Page } from '@playwright/test'
import { REPORT_ADDRESS } from '../../shared-usage/vitePlugin.ts'

// TST-01 / TST-N01, 2026-12-23: no automated test opened Photo Helper or Map
// Corridors in a browser, so a break in the WEB bundle alone (other renderer,
// other storage, other URLs than the desktop app) kept every check green.

/** Smallest valid PNG, returned for every map tile. */
const BLANK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

interface Watch {
  /** Everything a healthy session must not produce, in the order it happened. */
  problems: string[]
  /** External map-tile URLs the map asked for. */
  tiles: string[]
  /** How many usage reports were sent although nobody received them. */
  lostReports: number
}

/**
 * Collect console errors, uncaught errors and bad script responses from now on,
 * and answer all external requests locally so that the result does not depend on
 * a tile provider. The host of the usage reports is down unless `collectReports`
 * takes them over. Returns a live record.
 */
async function watch(page: Page, baseURL: string): Promise<Watch> {
  const seen: Watch = { problems: [], tiles: [], lostReports: 0 }
  const isOwn = (url: string) => new URL(url).origin === new URL(baseURL).origin

  page.on('console', (msg) => {
    if (msg.type() === 'error') seen.problems.push(`console: ${msg.text()}`)
  })
  page.on('pageerror', (err) => seen.problems.push(`uncaught: ${err.message}`))
  page.on('requestfailed', (req) => {
    // Leaving a page aborts whatever it was still loading; that is not a fault.
    if (req.failure()?.errorText === 'net::ERR_ABORTED') return
    if (isOwn(req.url())) seen.problems.push(`request failed: ${req.url()} (${req.failure()?.errorText})`)
  })
  page.on('response', (res) => {
    if (!isOwn(res.url())) return
    // Judged by URL, not by resource type: a worker is not a "script" there. A
    // 200 with an HTML body is the failure that once left the map grey.
    const isScript = new URL(res.url()).pathname.endsWith('.js')
    const type = res.headers()['content-type'] ?? ''
    if (res.status() >= 400 || (isScript && !type.includes('javascript'))) {
      seen.problems.push(`bad response: ${res.status()} ${type} ${res.url()}`)
    }
  })

  await page.context().route((url) => /^https?:$/.test(url.protocol) && !isOwn(url.href), async (route) => {
    const url = route.request().url()
    if (url === REPORT_ADDRESS) {
      seen.lostReports++
      return route.abort('addressunreachable')
    }
    if (/\/tile\//.test(url)) seen.tiles.push(url)
    await route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: BLANK_PNG })
  })

  // First-run tours cover the page. Same keys as desktop/e2e/electronApp.ts;
  // after a version bump the Home click below is blocked and names the overlay.
  await page.addInitScript(() => {
    for (const key of ['airq.mapCorridors.onboarding.v2', 'airq.photoHelper.onboarding.v1']) {
      window.localStorage.setItem(key, 'e2e')
    }
  })
  return seen
}

/** One usage report, decoded: the page script posts `p=BASE64(JSON)`. */
interface Report { u: string; n?: string; d?: Record<string, unknown>; referer?: string }

/**
 * Answer the usage reports as the relay (relay/a.php) does and collect them, each
 * with the page address the browser itself added to the request (`referer`).
 */
async function collectReports(page: Page): Promise<Report[]> {
  const reports: Report[] = []
  await page.context().route(REPORT_ADDRESS, async (route) => {
    const form = new URLSearchParams(route.request().postData() ?? '')
    const report = JSON.parse(Buffer.from(form.get('p') ?? '', 'base64').toString('utf8'))
    reports.push({ ...report, referer: (await route.request().allHeaders()).referer })
    await route.fulfill({ status: 204 })
  })
  return reports
}

test('landing → Map Corridors → home → Photo Helper → home in the built web bundle', async ({ page, baseURL }) => {
  const seen = await watch(page, baseURL!)
  const reports = await collectReports(page)
  const name = 'Web Smoke 2026'
  const home = page.getByRole('button', { name: /Zpět do hlavního menu|Back to main menu/ })

  await test.step('create a competition on the landing page', async () => {
    await page.goto('/')
    await page.getByRole('button', { name: /Nová soutěž|New Competition/i }).click()
    await page.getByRole('textbox').fill(name)
    await page.getByRole('button', { name: /^Vytvořit$|^Create$/ }).click()
    await expect(page.getByRole('combobox')).toContainText(name)
    // Not the default, so the check below proves that the choice is handed over.
    await page.getByRole('button', { name: 'Precision' }).click()
    await expect(page.getByRole('button', { name: 'Precision' })).toHaveAttribute('aria-pressed', 'true')
  })

  /** Open a sub-app from its card; it must receive the competition and discipline. */
  const openApp = async (card: RegExp, path: string) => {
    await page.getByRole('button', { name: card }).click()
    await page.waitForURL((url) => url.pathname === path)
    const params = new URL(page.url()).searchParams
    expect(params.get('competitionId')).toMatch(/^comp-/)
    expect(params.get('discipline')).toBe('precision')
  }
  /** Home must lead back to the landing with the competition still selected. */
  const goHome = async () => {
    await home.click()
    await page.waitForURL((url) => url.pathname === '/')
    await expect(page.getByRole('combobox')).toContainText(name)
  }

  await test.step('Map Corridors shows its map', async () => {
    await openApp(/Umístění fotek|Photo Placement/, '/map-corridors/')
    await expect(page.locator('[data-tour="import"]')).toBeVisible()
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
    // A renderer that died on start still leaves a canvas; it just asks for nothing.
    await expect.poll(() => seen.tiles.length, { message: 'the map requested no tiles' }).toBeGreaterThan(0)
    await goHome()
  })

  await test.step('Photo Helper shows its editor', async () => {
    await openApp(/Foto editor|Photo Editor/, '/photo-helper/')
    await expect(page.locator('[data-tour="layout"]')).toBeVisible()
    await goHome()
  })

  await test.step('each step was reported, with no competition anywhere in the reports', async () => {
    const views = () => reports.filter((r) => !r.n).map((r) => r.u)
    await expect.poll(views).toEqual(['/', '/map-corridors/', '/', '/photo-helper/', '/'])
    const events = reports.filter((r) => r.n).map((r) => ({ [r.n!]: r.d }))
    // Leaving a page reports in the same moment; the browser must still send it.
    expect(events).toEqual(expect.arrayContaining([
      { competition_created: { total: '1' } },
      { discipline_changed: { discipline: 'precision' } },
      { app_opened: { app: 'map_corridors', discipline: 'precision' } },
      { map_closed: { photos: '0', picked: '0', ground_signs: '0' } },
      { app_opened: { app: 'photo_helper', discipline: 'precision' } },
    ]))
    // The whole report with the page address, the title and the header: the apps
    // have the id in their address, and the request logs of the receiving host keep
    // the header (review of 2026-12-23, Referrer-Policy).
    expect(JSON.stringify(reports)).not.toMatch(/Web Smoke|comp-|competitionId/)
    expect([...new Set(reports.map((r) => r.referer))]).toEqual([`${new URL(baseURL!).origin}/`])
  })

  expect(seen.problems).toEqual([])
})

// The host of the reports can be down, and blockers cut either end: they know it is
// another site than ours (since 2026-12-24).
for (const [what, blocked] of [['is unreachable', null], ['and the page script are blocked', '**/t.js']] as const) {
  test(`the pages work when the receiver of reports ${what}`, async ({ page, baseURL }) => {
    const seen = await watch(page, baseURL!)
    if (blocked) await page.context().route(blocked, (route) => route.abort('blockedbyclient'))
    await page.goto('/')
    await page.getByRole('button', { name: /Nová soutěž|New Competition/i }).click()
    await page.getByRole('textbox').fill('Bez hlášení')
    await page.getByRole('button', { name: /^Vytvořit$|^Create$/ }).click()
    await expect(page.getByRole('combobox')).toContainText('Bez hlášení')
    await page.getByRole('button', { name: /Umístění fotek|Photo Placement/ }).click()
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
    // The start page, the new competition, the opened app and its page at least; none
    // without the script. Otherwise the test would prove nothing.
    if (blocked) expect(seen.lostReports).toBe(0)
    else await expect.poll(() => seen.lostReports).toBeGreaterThanOrEqual(4)
    // The request itself fails, by design; nothing may follow from it.
    const own = /\/t\.js\b|console: Failed to load resource/
    expect(seen.problems.filter((p) => !own.test(p))).toEqual([])
  })
}

// Decision of 2026-12-24: a browser with the privacy signal is not measured at all.
test('nothing is sent from a browser that signals Global Privacy Control', async ({ page, baseURL }) => {
  const seen = await watch(page, baseURL!)
  const reports = await collectReports(page)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true })
  })
  const script = page.waitForResponse('**/t.js')
  await page.goto('/')
  expect((await script).status()).toBe(200)
  await page.getByRole('button', { name: /Nová soutěž|New Competition/i }).click()
  await page.getByRole('textbox').fill('Bez měření')
  await page.getByRole('button', { name: /^Vytvořit$|^Create$/ }).click()
  await page.getByRole('button', { name: /Umístění fotek|Photo Placement/ }).click()
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  expect(reports).toEqual([])
  expect(seen.problems).toEqual([])
})

// Until 2026-12-24 the page script read `_ts` from the session storage on every load.
test('the page script never asks the session storage, and the notice fits a phone', async ({ page, baseURL }) => {
  await watch(page, baseURL!)
  const reports = await collectReports(page)
  const asked: string[] = []
  await page.exposeFunction('noteStorage', (key: string) => { asked.push(key) })
  await page.addInitScript(() => {
    for (const name of ['getItem', 'setItem'] as const) {
      const original = Storage.prototype[name] as (...args: string[]) => string | null
      Storage.prototype[name] = function (this: Storage, ...args: string[]) {
        if (this === sessionStorage) (window as unknown as { noteStorage(key: string): void }).noteStorage(args[0])
        return original.apply(this, args)
      } as never
    }
  })
  for (const [width, height] of [[320, 568], [375, 667], [440, 956], [844, 390]]) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    for (const language of ['CZ', 'EN']) {
      await page.getByRole('button', { name: language, exact: true }).click()
      await page.getByRole('button', { name: /^Co měříme$|^What we measure$/ }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog.getByRole('listitem')).toHaveCount(6)
      const overflow = await page.evaluate(() => {
        const wide = (e: Element) => e.scrollWidth - e.clientWidth
        return [document.documentElement, ...document.querySelectorAll('footer, [role="dialog"], [role="dialog"] li')].map(wide)
      })
      expect(Math.max(...overflow), `${width} px, ${language}`).toBeLessThanOrEqual(0)
      await dialog.getByRole('button', { name: /^Zavřít$|^Close$/ }).click()
      await expect(dialog).toBeHidden()
    }
  }
  await expect.poll(() => reports.length).toBeGreaterThanOrEqual(4)
  expect(asked).toEqual([])
})
