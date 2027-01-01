import { test, expect, type BrowserContext, type Page } from '@playwright/test'

// STO-09 and STO-11, 2026-12-29: the same competition open in two tabs overwrote its
// own changes, and one deleted on the start page went on living in the other tab.
//
// Two pages of one context are two tabs of one browser: same storage, real Web Locks,
// real BroadcastChannel. The unit tests of `@airq/shared-storage` cover more cases, but
// against a stand-in for exactly these two things.

const BLANK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const KML = (name: string) => `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${name}</name>
  <Placemark><name>${name}</name><LineString><coordinates>14.0,50.0 14.3,50.0 14.6,50.2 14.9,50.2</coordinates></LineString></Placemark>
  <Placemark><name>SP</name><Point><coordinates>14.0,50.0</coordinates></Point></Placemark>
  <Placemark><name>TP1</name><Point><coordinates>14.3,50.0</coordinates></Point></Placemark>
  <Placemark><name>FP</name><Point><coordinates>14.9,50.2</coordinates></Point></Placemark></Document></kml>`

const EDITOR = '/photo-helper/'
const MAP = '/map-corridors/'
type App = typeof EDITOR | typeof MAP

/** Answer everything outside with a blank picture and keep the tours away. */
async function prepare(context: BrowserContext, baseURL: string) {
  await context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL).origin, (route) =>
    route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: BLANK_PNG }))
  await context.addInitScript(() => {
    for (const key of ['airq.mapCorridors.onboarding.v3', 'airq.photoHelper.onboarding.v1']) {
      window.localStorage.setItem(key, 'e2e')
    }
  })
}

/** Create a competition on the start page; returns its id. Ends on the map. */
async function createCompetition(page: Page, name: string): Promise<string> {
  await page.goto('/')
  await page.getByRole('textbox').fill(name)
  await page.getByRole('button', { name: 'Začít tratí' }).click()
  await page.waitForURL((url) => url.pathname === MAP)
  return new URL(page.url()).searchParams.get('competitionId')!
}

const address = (app: App, id: string) => `${app}?competitionId=${id}&discipline=rally`
const isOpen = (page: Page) => expect(page.locator('[data-tour="layout"], [data-tour="import"]').first()).toBeVisible()
/** The full-screen explanation; which one, or any. */
const gate = (page: Page, which?: 'elsewhere' | 'moved' | 'deleted') =>
  page.locator(which ? `[data-tab-gate="${which}"]` : '[data-tab-gate]')
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const open = async (page: Page, app: App, id: string) => {
  await page.goto(address(app, id))
  await isOpen(page)
}
/** Put the page aside as if the user had left the tab: it saves what it still owes. */
const hide = (page: Page) => page.evaluate(() => {
  window.dispatchEvent(new PageTransitionEvent('pagehide'))
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
})

/**
 * Block the page for `ms`, as a tab that hangs. Returns when it hangs: the delay lets
 * this call come back before, and a question asked too early would still be answered.
 */
async function hang(page: Page, ms: number) {
  await page.evaluate((time) => {
    setTimeout(() => { for (const end = Date.now() + time; Date.now() < end;); }, 500)
  }, ms)
  await new Promise((done) => setTimeout(done, 1000))
}

/** Text of a stored file, or null. */
const stored = (page: Page, path: string) => page.evaluate(async (parts) => {
  let dir = await navigator.storage.getDirectory()
  try {
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
    return await (await (await dir.getFileHandle(parts.at(-1)!)).getFile()).text()
  } catch {
    return null
  }
}, path.split('/'))
const storedTitle = async (page: Page, id: string) =>
  JSON.parse((await stored(page, `competitions/${id}/session.json`)) ?? 'null')?.sets.set1.title

/** Open the editor and give it one photo; only a sheet with photos has a title to edit. */
async function openWithPhoto(page: Page, id: string) {
  await open(page, EDITOR, id)
  // While the editor finishes opening, the sheet says that it is working and takes no
  // files. A person cannot click it then, this helper could (2026-12-30).
  await expect(page.getByText('Klikněte, nebo sem přetáhněte fotky').first()).toBeVisible()
  // The first two, in the bar and in the middle of the page, add candidates.
  await page.locator('[data-tour="sheets"] input[type="file"]').first().setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: BLANK_PNG })
  await expect.poll(async () => JSON.parse((await stored(page, `competitions/${id}/session.json`)) ?? 'null')?.sets.set1.photos.length).toBe(1)
}

/** Type a title of the first sheet, without waiting until it is saved. */
async function typeTitle(page: Page, text: string) {
  await page.locator('[data-tour="sheets"] h2').first().click()
  await page.getByRole('textbox').first().fill(text)
  await page.keyboard.press('Enter')
}
const title = (page: Page) => page.locator('[data-tour="sheets"] h2').first()

test.beforeEach(({ context, baseURL }) => prepare(context, baseURL!))

test('the second tab of the editor does not overwrite the first', async ({ page: first, context }) => {
  const id = await createCompetition(first, 'Dvě karty')
  await openWithPhoto(first, id)
  await typeTitle(first, 'SP - TP3')
  await expect.poll(() => storedTitle(first, id)).toBe('SP - TP3')

  const second = await context.newPage()
  await second.goto(address(EDITOR, id))
  await expect(gate(second, 'elsewhere')).toBeVisible()
  await expect(second.locator('[data-tour="layout"]')).toHaveCount(0)

  await test.step('the first one saves its last change before it stops', async () => {
    await typeTitle(first, 'SP - TP5')
    await press(second, 'Pokračovat zde')
    await isOpen(second)
    await expect(title(second)).toHaveText('SP - TP5')
    await expect(gate(first, 'moved')).toContainText('Vše z této karty je uložené')
  })

  await test.step('nothing the first one still does reaches the files', async () => {
    await typeTitle(second, 'SP - TP7')
    await expect.poll(() => storedTitle(second, id)).toBe('SP - TP7')
    await hide(first)
    await second.waitForTimeout(1000)
    expect(await storedTitle(second, id)).toBe('SP - TP7')
  })

  await test.step('the first one can take it back, with the newest state', async () => {
    await press(first, 'Načíst znovu a pokračovat zde')
    await isOpen(first)
    await expect(title(first)).toHaveText('SP - TP7')
    await expect(gate(second, 'moved')).toBeVisible()
  })
})

test('the second tab of the map does not overwrite the first', async ({ page: first, context }) => {
  const id = await createCompetition(first, 'Dvě mapy')
  await isOpen(first)
  const second = await context.newPage()
  await second.goto(address(MAP, id))
  await expect(gate(second, 'elsewhere')).toBeVisible()

  // Imported and handed over at once: the import has to end first.
  await first.locator('input[type="file"]').setInputFiles({ name: 'trat.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(KML('Trat')) })
  await press(second, 'Pokračovat zde')
  await isOpen(second)
  await expect(gate(first, 'moved')).toBeVisible()
  // Repeated: the second tab saves the route it has just drawn, and a file cannot be
  // read in the moment it is replaced.
  await expect.poll(async () => JSON.parse((await stored(second, `competitions/${id}/corridors/session.json`)) ?? '{}').geojson?.features?.length ?? 0).toBeGreaterThan(0)
})

test('the map in one tab and the editor in another work together', async ({ page: map, context }) => {
  const id = await createCompetition(map, 'Mapa a editor')
  const editor = await context.newPage()
  await openWithPhoto(editor, id)
  await typeTitle(editor, 'SP - TP4')
  await expect.poll(() => storedTitle(editor, id)).toBe('SP - TP4')
  await map.locator('input[type="file"]').setInputFiles({ name: 'trat.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(KML('Trat')) })
  await expect.poll(async () => JSON.parse((await stored(map, `competitions/${id}/corridors/session.json`)) ?? '{}').geojson ?? null).not.toBeNull()
  for (const page of [map, editor]) await expect(gate(page)).toHaveCount(0)
})

test('a reload keeps the competition, a duplicated tab does not get it, a closed or crashed one lets it go', async ({ page: first, context }) => {
  const id = await createCompetition(first, 'Životy karty')
  await open(first, EDITOR, id)
  for (let i = 0; i < 3; i++) {
    await first.reload()
    await isOpen(first)
    await expect(gate(first)).toHaveCount(0)
  }

  // A duplicated tab starts with a copy of the session storage, as this one does.
  const opened = context.waitForEvent('page')
  await first.evaluate(() => { window.open(window.location.href) })
  const copy = await opened
  await expect(gate(copy, 'elsewhere')).toBeVisible()
  await expect(gate(first)).toHaveCount(0)

  await copy.bringToFront()
  await first.close()
  await isOpen(copy)

  const third = await context.newPage()
  await third.goto(address(EDITOR, id))
  await expect(gate(third, 'elsewhere')).toBeVisible()
  await copy.goto('chrome://crash').catch(() => {}) // the navigation never ends
  await isOpen(third)
})

test('going back to the editor does not revive a second writer', async ({ page: first, context }) => {
  const id = await createCompetition(first, 'Tlačítko zpět')
  await openWithPhoto(first, id)
  await first.goto('/')
  const second = await context.newPage()
  await open(second, EDITOR, id)
  await typeTitle(second, 'SP - TP4')
  await expect.poll(() => storedTitle(second, id)).toBe('SP - TP4')

  await first.goBack({ waitUntil: 'commit' })
  await expect(gate(first)).toBeVisible()
  await hide(first)
  await second.waitForTimeout(1000)
  expect(await storedTitle(second, id)).toBe('SP - TP4')
  await expect(gate(second)).toHaveCount(0)
})

test('a tab the browser put to sleep still saves and hands over', async ({ page: first, context }) => {
  const id = await createCompetition(first, 'Uspaná karta')
  await openWithPhoto(first, id)
  const second = await context.newPage()
  await second.goto(address(EDITOR, id))
  await expect(gate(second, 'elsewhere')).toBeVisible()
  await typeTitle(first, 'SP - TP3')
  await (await context.newCDPSession(first)).send('Page.setWebLifecycleState', { state: 'frozen' })

  await press(second, 'Pokračovat zde')
  // Chromium answers for the sleeping tab. One that does not is the case below.
  await expect(gate(second)).toHaveCount(0, { timeout: 30_000 })
  await isOpen(second)
  await expect(title(second)).toHaveText('SP - TP3')
})

test('a hung tab can be left behind, and finds out when it wakes up', async ({ page: first, context }) => {
  const id = await createCompetition(first, 'Zaseknutá karta')
  await openWithPhoto(first, id)
  const second = await context.newPage()
  await second.goto(address(EDITOR, id))
  await expect(gate(second, 'elsewhere')).toBeVisible()
  await hang(first, 15_000)

  await press(second, 'Pokračovat zde')
  await expect(gate(second, 'elsewhere')).toContainText('Druhá karta neodpovídá')
  await press(second, 'Pokračovat bez čekání')
  await isOpen(second)
  await typeTitle(second, 'SP - TP9')
  await expect.poll(() => storedTitle(second, id)).toBe('SP - TP9')

  await expect(gate(first, 'moved')).toContainText('nemusely se uložit')
  await hide(first)
  await second.waitForTimeout(1000)
  expect(await storedTitle(second, id)).toBe('SP - TP9')
})

/** Hold the lock of a save until the page is closed, as one that stops in the middle of it. */
const holdSaveLock = (page: Page, id: string) => page.evaluate((name) => new Promise<void>((held) => {
  void navigator.locks.request(name, () => { held(); return new Promise(() => {}) }).catch(() => {})
}), `airq-session-${id}`)

// Review of 2026-12-29: the tab that took over showed "Ukládám…" for ever.
test('a tab that hangs in the middle of a save does not stop the saves of the next one', async ({ page: first, context }) => {
  const id = await createCompetition(first, 'Zaseknutá při ukládání')
  await openWithPhoto(first, id)
  const second = await context.newPage()
  await second.goto(address(EDITOR, id))
  await expect(gate(second, 'elsewhere')).toBeVisible()
  await holdSaveLock(first, id)
  await hang(first, 20_000)

  await press(second, 'Pokračovat zde')
  await press(second, 'Pokračovat bez čekání')
  await isOpen(second)
  await typeTitle(second, 'SP - TP9')
  // Shorter than the first tab hangs, so it cannot be its waking up that helps.
  await expect.poll(() => storedTitle(second, id), { timeout: 5_000 }).toBe('SP - TP9')
})

test('nor the deletion on the start page', async ({ page: editor, context }) => {
  const id = await createCompetition(editor, 'Ke smazání zaseknutá')
  await openWithPhoto(editor, id)
  const start = await context.newPage()
  await start.goto('/')
  await holdSaveLock(editor, id)
  await hang(editor, 20_000)
  await press(start, 'Smazat')
  const dialog = start.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Smazat' }).click()
  await expect(dialog).toHaveCount(0, { timeout: 10_000 })
  expect(JSON.parse((await stored(start, 'competitions-index.json'))!).competitions).toEqual([])
})

/** Does another tab see that the editor has something it could not store (`unsavedEdits.ts`)? */
const hasUnsavedSign = (page: Page, id: string) => page.evaluate(async (name) =>
  (await navigator.locks.query()).held!.some((lock) => lock.name === name), `airq-unsaved-${id}`)

test('a save that cannot get its lock is reported and can be repeated', async ({ page: editor, context }) => {
  const id = await createCompetition(editor, 'Zamčené ukládání')
  await openWithPhoto(editor, id)
  // A start page that never ends its rename: nothing may be taken from that one.
  const start = await context.newPage()
  await start.goto('/')
  await holdSaveLock(start, id)
  await typeTitle(editor, 'SP - TP9')
  const alert = editor.getByRole('alert').filter({ hasText: 'Poslední změny nejsou uložené' })
  await expect(alert).toBeVisible()
  // Meanwhile the map in another tab keeps the files of all photos (2027-01-01).
  const map = await context.newPage()
  await open(map, MAP, id)
  expect(await hasUnsavedSign(map, id)).toBe(true)
  await start.close()
  await alert.getByRole('button').click()
  await expect.poll(() => storedTitle(editor, id)).toBe('SP - TP9')
  await expect(alert).toHaveCount(0)
  await expect.poll(() => hasUnsavedSign(map, id)).toBe(false)
})

test('the sign about unsaved edits ends with the tab of the editor', async ({ page: editor, context }) => {
  const id = await createCompetition(editor, 'Zavřený editor')
  await openWithPhoto(editor, id)
  const start = await context.newPage()
  await start.goto('/')
  await holdSaveLock(start, id)
  await typeTitle(editor, 'SP - TP9')
  // From the edit on, not only once the save has failed.
  await expect.poll(() => hasUnsavedSign(start, id)).toBe(true)
  await editor.close({ runBeforeUnload: false })
  await expect.poll(() => hasUnsavedSign(start, id)).toBe(false)
})

test('a reload keeps the competition also while another tab waits in sight', async ({ page: first, context }) => {
  const id = await createCompetition(first, 'Dvě okna')
  await open(first, EDITOR, id)
  const waiting = await context.newPage()
  await waiting.goto(address(EDITOR, id))
  await expect(gate(waiting, 'elsewhere')).toBeVisible()
  // The waiting tab looks every 2 s, so the reloads come at different moments of that.
  for (let i = 0; i < 10; i++) {
    await first.waitForTimeout(210 * i)
    await first.reload()
    await isOpen(first)
    await expect(gate(waiting, 'elsewhere')).toBeVisible()
  }
  await first.close()
  await isOpen(waiting)
})

test('deleting on the start page closes the competition in the other tab', async ({ page: editor, context }) => {
  const id = await createCompetition(editor, 'Ke smazání')
  await openWithPhoto(editor, id)
  await typeTitle(editor, 'SP - TP2')

  const start = await context.newPage()
  await start.goto('/')
  await press(start, 'Smazat')
  const dialog = start.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('Foto editor')
  await dialog.getByRole('button', { name: 'Smazat' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(gate(editor, 'deleted')).toBeVisible()

  await hide(editor)
  await start.waitForTimeout(1000)
  expect(await stored(start, `competitions/${id}/session.json`)).toBeNull()
  expect(JSON.parse((await stored(start, 'competitions-index.json'))!).competitions).toEqual([])
})

test('a new competition on the start page leaves the one open elsewhere alone', async ({ page: editor, context }) => {
  const id = await createCompetition(editor, 'Stará')
  await openWithPhoto(editor, id)
  const start = await context.newPage()
  await start.goto('/')
  await press(start, 'Začít novou soutěž')
  await press(start, 'Pokračovat bez uložení')
  await start.getByRole('textbox').fill('Nová')
  await press(start, 'Začít tratí')
  await start.waitForURL((url) => url.pathname === MAP)
  await isOpen(start)
  await typeTitle(editor, 'SP - TP6')
  await expect.poll(() => storedTitle(editor, id)).toBe('SP - TP6')
  await expect(gate(editor)).toHaveCount(0)
  const { competitions } = JSON.parse((await stored(start, 'competitions-index.json'))!)
  expect(competitions.map((c: { name: string }) => c.name).sort()).toEqual(['Nová', 'Stará'])
})

test('without Web Locks everything opens as it did before', async ({ page: first, context }) => {
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { value: undefined }))
  const id = await createCompetition(first, 'Starý prohlížeč')
  await openWithPhoto(first, id)
  const second = await context.newPage()
  await open(second, EDITOR, id)
  await typeTitle(second, 'SP - TP8')
  await expect.poll(() => storedTitle(second, id)).toBe('SP - TP8')
})

test('the explanation fits phones, also held sideways', async ({ page: first, context }, info) => {
  const id = await createCompetition(first, 'Telefon')
  await open(first, EDITOR, id)
  const second = await context.newPage()
  const sizes = [[320, 568], [375, 667], [440, 956], [568, 320], [844, 390]] as const
  /** Nothing crosses the right edge, and both buttons can be reached. */
  const fits = async (page: Page, name: string) => {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${name} at ${width}`).toBeLessThanOrEqual(width)
      for (const button of await gate(page).getByRole('button').all()) {
        await button.scrollIntoViewIfNeeded()
        await expect(button).toBeInViewport({ ratio: 1 })
        await expect(button.locator('svg')).toHaveCount(1)
      }
      await page.screenshot({ path: info.outputPath(`${name}-${width}.png`) })
    }
  }
  await second.goto(address(EDITOR, id))
  await expect(gate(second, 'elsewhere')).toBeVisible()
  await fits(second, 'elsewhere')
  await press(second, 'Pokračovat zde')
  await isOpen(second)
  await fits(first, 'moved')
})
