import fs from 'node:fs'
import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { handOver, readArchive, SAMPLE, savedBy, SAMPLE_NAME, WITH_VARIANTS } from '../../shared-project-file/e2e/support/archive'

// A whole competition in one file (2026-12-29), on the built web bundle: the start page
// saves and opens it, both apps save it, and nothing is lost on the way or in between.

const BLANK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

/** Answer everything outside with a blank picture and keep the tours away. */
async function prepare(context: BrowserContext, baseURL: string) {
  await context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL).origin, (route) =>
    route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: BLANK_PNG }))
  await context.addInitScript(() => {
    for (const key of ['airq.mapCorridors.onboarding.v3', 'airq.photoHelper.onboarding.v1']) window.localStorage.setItem(key, 'e2e')
  })
}
/** A browser that only knows downloads, as Firefox and Safari. */
const withoutPicker = (context: BrowserContext) => context.addInitScript(() => {
  delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker
})
/**
 * A browser whose window for saving the user has answered. The window itself cannot be
 * operated by a test, the file behind it is a real one, so writing it is not pretended.
 */
const withPicker = (context: BrowserContext) => context.addInitScript(() => {
  Object.assign(window, {
    showSaveFilePicker: async ({ suggestedName }: { suggestedName: string }) => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('chosen-by-user', { create: true })
      return folder.getFileHandle(suggestedName, { create: true })
    },
  })
})
/** Names and content of the files written through that window. */
const writtenFiles = (page: Page) => page.evaluate(async () => {
  const files: Record<string, number[]> = {}
  const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('chosen-by-user', { create: true })
  for await (const [name, handle] of (folder as unknown as { entries(): AsyncIterable<[string, FileSystemFileHandle]> }).entries()) {
    files[name] = [...new Uint8Array(await (await handle.getFile()).arrayBuffer())]
  }
  return files
})

/** The stored list, and which competitions have any files. */
const stored = (page: Page) => page.evaluate(async () => {
  const root = await navigator.storage.getDirectory()
  const read = async (name: string) => {
    try { return JSON.parse(await (await (await root.getFileHandle(name)).getFile()).text()) } catch { return null }
  }
  const all = await root.getDirectoryHandle('competitions', { create: true })
  const withFiles: string[] = []
  for await (const [id, folder] of (all as unknown as { entries(): AsyncIterable<[string, FileSystemDirectoryHandle]> }).entries()) {
    for await (const _ of (folder as unknown as { keys(): AsyncIterable<string> }).keys()) { withFiles.push(id); break }
  }
  const index = await read('competitions-index.json')
  return {
    names: index?.competitions.map((c: { name: string }) => c.name) ?? [],
    ids: index?.competitions.map((c: { id: string }) => c.id) ?? [],
    active: index?.activeCompetitionId ?? null,
    withFiles,
    opening: (await read('opening-projects.json'))?.ids ?? [],
  }
})

const dialog = (page: Page, name?: 'save' | 'open' | 'start-new') => page.locator(name ? `[data-project-dialog="${name}"]` : '[data-project-dialog]')
const act = (page: Page, action: string) => dialog(page).locator(`[data-action="${action}"]`).click()
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
/** Choose a file as a user does, through the button. */
async function choose(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Otevřít ze souboru' }).click()
  await (await chooser).setFiles(file)
}
/** The sample with one byte of its first photo changed, so that its checksum is wrong. */
function withDamagedPhoto(): Buffer {
  const bytes = fs.readFileSync(SAMPLE)
  let at = 0
  while ((at = bytes.indexOf('PK\u0003\u0004', at, 'latin1')) >= 0) {
    // Local header of a ZIP entry: 30 bytes, its name, an extra field, the content.
    const [name, extra] = [bytes.readUInt16LE(at + 26), bytes.readUInt16LE(at + 28)]
    if (bytes.toString('utf8', at + 30, at + 30 + name).startsWith('photos/')) {
      bytes[at + 30 + name + extra + 20] ^= 0xff
      return bytes
    }
    at += 30
  }
  throw new Error('The sample has no photo')
}
/** The start page with the sample competition open. */
async function openSample(page: Page) {
  await page.goto('/')
  await choose(page, SAMPLE)
  await expect(heading(page)).toHaveText(SAMPLE_NAME)
  await expect(page.getByText('je otevřená ze souboru')).toBeVisible()
}
/** Save from a dialog that is on screen, as a download; returns the path of the file. */
async function download(page: Page) {
  const started = page.waitForEvent('download')
  await act(page, 'write')
  const file = await started
  return { path: await file.path(), name: file.suggestedFilename() }
}
/** Nothing may cross the right edge of the screen. */
const overflow = (page: Page) => page.evaluate(() => {
  const width = document.documentElement.clientWidth
  return [...document.querySelectorAll('header *, main *, [role="dialog"], [role="dialog"] *, [role="menu"]')]
    .filter((el) => el.getBoundingClientRect().right > width + 0.5 && !el.closest('[data-testid="map-tools"]') && getComputedStyle(el).position !== 'absolute')
    .map((el) => `${el.tagName}.${el.className}`.slice(0, 80))
})
const SCREENS = [[320, 640], [375, 667], [440, 900], [667, 375], [667, 320], [1280, 800]] as const
/** Look at the current screen in all sizes; `SHOTS` keeps pictures of them. */
async function measure(page: Page, name: string) {
  for (const [width, height] of SCREENS) {
    await page.setViewportSize({ width, height })
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}x${height}.png` })
    // An open menu moves to its button a moment after the screen has changed.
    await expect.poll(() => overflow(page), `${name} at ${width}`).toEqual([])
  }
}

/**
 * On a small phone held sideways, with the bars of the browser: the way to `button` leads
 * over `warning`, because the dialog scrolls as a whole. With the buttons fixed below a
 * scrolling text, the button was in sight and the warning was not (review of 2026-12-29).
 * The screen is this low on purpose: at 320 px of height a short question fits as a whole,
 * and the check would pass with any layout. Leaves the page scrolled to the button.
 */
async function expectWarningBefore(page: Page, warning: Locator, button: Locator) {
  await page.setViewportSize({ width: 568, height: 232 })
  const paper = page.locator('.MuiDialog-paper')
  await paper.evaluate((el) => el.scrollTo(0, 0))
  const [screen, words, atFirst] = await Promise.all([paper.boundingBox(), warning.boundingBox(), button.boundingBox()])
  expect(words!.y + words!.height).toBeLessThanOrEqual(atFirst!.y)
  expect(atFirst!.y + atFirst!.height, 'the button is in sight before the warning was read').toBeGreaterThan(screen!.y + screen!.height)
  await button.scrollIntoViewIfNeeded()
  await expect(button).toBeInViewport({ ratio: 1 })
}

test.beforeEach(({ context, baseURL }) => prepare(context, baseURL!))

test('a competition saved on one computer opens on another with the same sheets', async ({ page, context, browser, baseURL }) => {
  await withoutPicker(context)
  await page.goto('/')
  await expect(page.getByText('Máte soutěž uloženou v souboru?')).toBeVisible()
  await measure(page, 'first-visit')
  await openSample(page)
  await measure(page, 'opened')

  await page.getByRole('button', { name: 'Uložit do souboru' }).first().click()
  await expect(dialog(page, 'save')).toContainText('Nedávejte ho posádkám')
  await expect(dialog(page, 'save')).toContainText('Soubor je připravený. Fotek: 7')
  await measure(page, 'save-ready')
  const saved = await download(page)
  expect(saved.name).toMatch(/^Rallye „Žďár“ 1-2 -finále \d{4}-\d\d-\d\d\.zip$/)
  // The page cannot know how a download ended, and says so.
  await expect(dialog(page, 'save')).toContainText(`Prohlížeč stahuje soubor „${saved.name}“`)
  await expect(dialog(page, 'save')).toContainText('nám prohlížeč neřekne')
  await measure(page, 'save-downloaded')
  const archive = await readArchive(saved.path)
  expect(archive).toEqual(await readArchive(SAMPLE))
  handOver('web', saved.path)

  const elsewhere = await browser.newContext({ baseURL })
  await prepare(elsewhere, baseURL!)
  await withoutPicker(elsewhere)
  const other = await elsewhere.newPage()
  await other.goto('/')
  await choose(other, saved.path)
  await expect(heading(other)).toHaveText(SAMPLE_NAME)
  await other.getByRole('button', { name: 'Uložit do souboru' }).first().click()
  await expect(dialog(other).locator('[data-action="write"]')).toBeEnabled()
  expect(await readArchive((await download(other)).path)).toEqual(archive)
  await act(other, 'cancel')

  await test.step('the editor shows its photos', async () => {
    await other.locator('[data-card="editor"]').click()
    await other.waitForURL((url) => url.pathname === '/photo-helper/')
    await expect(other.locator('[data-tour="layout"]')).toBeVisible()
  })
  await elsewhere.close()
})

test('a file saved by the Windows app opens with the same sheets, letters and photos', async ({ page, context }) => {
  await withoutPicker(context)
  await page.goto('/')
  await choose(page, savedBy('windows'))
  await expect(heading(page)).toHaveText(SAMPLE_NAME)
  await page.getByRole('button', { name: 'Uložit do souboru' }).first().click()
  await expect(dialog(page).locator('[data-action="write"]')).toBeEnabled()
  const again = await readArchive((await download(page)).path)
  expect(again).toEqual(await readArchive(savedBy('windows')))
  expect(again).toEqual(await readArchive(SAMPLE))
})

test.describe('with a competition open', () => {
  // Decision of 2026-12-30. Until then the web asked, and deleted the open competition.
  test('opening another one asks nothing and leaves it among the older ones', async ({ page, context }) => {
    await withoutPicker(context)
    await openSample(page)
    const [old] = (await stored(page)).ids
    await choose(page, SAMPLE)
    await expect(heading(page)).toHaveText(`${SAMPLE_NAME} (2)`)
    await expect(page.getByText(`Předchozí soutěž „${SAMPLE_NAME}“ najdete mezi staršími soutěžemi.`)).toBeVisible()
    const both = await stored(page)
    expect(both.names).toEqual([SAMPLE_NAME, `${SAMPLE_NAME} (2)`])
    expect(both.ids[0]).toBe(old)
    expect(both.active).toBe(both.ids[1])
    expect(both.withFiles.sort()).toEqual([...both.ids].sort())
    expect(both.opening).toEqual([])
    await page.getByRole('button', { name: /Starší soutěže/ }).click()
    await measure(page, 'opened-old-kept')

    // The old one is whole: saved from there, it is what it was.
    await page.getByRole('button', { name: `Uložit soutěž ${SAMPLE_NAME} do souboru` }).click()
    await expect(dialog(page).locator('[data-action="write"]')).toBeEnabled()
    expect(await readArchive((await download(page)).path)).toEqual(await readArchive(SAMPLE))
  })

  test('nobody is thrown out of the current one in another tab, and work goes on there', async ({ page, context }) => {
    await openSample(page)
    const [id] = (await stored(page)).ids
    const editor = await context.newPage()
    await editor.goto(`/photo-helper/?competitionId=${id}&discipline=rally`)
    await expect(editor.locator('[data-tour="layout"]')).toBeVisible()
    const photos = () => editor.evaluate(async (competition) => {
      const all = await (await navigator.storage.getDirectory()).getDirectoryHandle('competitions')
      const session = await (await (await all.getDirectoryHandle(competition)).getFileHandle('session.json')).getFile()
      return (JSON.parse(await session.text()).candidates?.photos ?? []).length as number
    }, id)

    await page.getByRole('button', { name: 'Uložit do souboru' }).first().click()
    await expect(dialog(page, 'save')).toContainText('otevřenou i na jiné kartě (Foto editor)')
    await measure(page, 'save-elsewhere')
    await act(page, 'cancel')

    await choose(page, SAMPLE)
    await expect(page.getByText('je otevřená ze souboru')).toBeVisible()
    await expect(editor.locator('[data-tab-gate]')).toHaveCount(0)
    const before = await photos()
    await editor.locator('input[type="file"]').first().setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: BLANK_PNG })
    // `toPass` asks again after an error as well: the browser refuses to read a file that the
    // editor is just replacing. The app does the same, see `readFile` in `opfsStorage.ts`.
    // A busy computer was still preparing the photo after 10 s.
    await expect(async () => expect(await photos()).toBe(before + 1)).toPass({ timeout: 30_000 })
    expect((await stored(page)).ids).toHaveLength(2)
  })

  test('a damaged photo is named, and the user decides about the rest', async ({ page }) => {
    await openSample(page)
    const before = await stored(page)
    await choose(page, { name: 'zaloha.zip', mimeType: 'application/zip', buffer: withDamagedPhoto() })
    await expect(dialog(page, 'open')).toContainText('Tyto fotky v souboru chybí nebo nejdou použít')
    await expect(dialog(page).locator('[data-action="cancel"]')).toBeFocused()
    await measure(page, 'open-question')
    // Back since 2026-12-30: it went away with the question about replacing a competition.
    await test.step('on a low screen the way to the buttons leads over the warning', async () => {
      const warning = dialog(page).getByText('Můžete otevřít soutěž bez nich')
      await expectWarningBefore(page, warning, dialog(page).locator('[data-action="open"]'))
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/open-question-low.png` })
      await page.setViewportSize({ width: 1280, height: 800 })
    })
    await act(page, 'cancel')
    expect(await stored(page)).toEqual(before)
  })

  // Review of 2026-12-29: "Ruším…" was on screen, and the file was opened all the same.
  test('a cancel after the last photo keeps the current competition, or cannot be pressed', async ({ page, context }) => {
    // The list is written only when the test says so.
    await context.addInitScript(() => {
      const real = FileSystemFileHandle.prototype.createWritable
      const test = window as unknown as { hold?: Promise<void>; release: () => void }
      FileSystemFileHandle.prototype.createWritable = async function (options) {
        if (this.name === 'competitions-index.json') await test.hold
        return real.call(this, options)
      }
    })
    await openSample(page)
    const before = await stored(page)

    await test.step('while another tab holds the lock of the list', async () => {
      const other = await context.newPage()
      await other.goto('/icon.svg')
      await page.evaluate(() => {
        const real = FileSystemFileHandle.prototype.createWritable
        const test = window as unknown as { letPhotoGo: () => void }
        const free = new Promise<void>((done) => { test.letPhotoGo = done })
        FileSystemFileHandle.prototype.createWritable = async function (options) {
          if (/^(pm|photo)-/.test(this.name)) await free
          return real.call(this, options)
        }
      })
      await choose(page, SAMPLE)
      // The other tab asks for the lock once the opening has noted itself, which needs it too.
      await expect(dialog(page)).toContainText('Otevírám soutěž: fotka 0 z 7')
      await other.evaluate(() => new Promise<void>((held) => {
        void navigator.locks.request('airq-competitions-index', () => {
          held()
          return new Promise<void>((free) => { (window as unknown as { free: () => void }).free = free })
        })
      }))
      await page.evaluate(() => (window as unknown as { letPhotoGo: () => void }).letPhotoGo())
      await expect(dialog(page)).toContainText('fotka 7 z 7')
      await act(page, 'cancel')
      await expect(dialog(page)).toContainText('Ruším…')
      await other.evaluate(() => (window as unknown as { free: () => void }).free())
      await other.close()
      await expect(dialog(page)).toHaveCount(0)
      expect(await stored(page)).toEqual(before)
    })

    await test.step('while the list is being written', async () => {
      await page.evaluate(() => {
        const test = window as unknown as { hold?: Promise<void>; release: () => void }
        test.hold = new Promise((done) => { test.release = done })
      })
      await choose(page, SAMPLE)
      await expect(dialog(page)).toContainText('Dokončuji otevření…')
      await expect(dialog(page).locator('[data-action="cancel"]')).toBeDisabled()
      await page.evaluate(() => (window as unknown as { release: () => void }).release())
      await expect(page.getByText('je otevřená ze souboru')).toBeVisible()
      expect((await stored(page)).ids).toHaveLength(2)
    })
  })

  test('a file overwritten since it was checked is named, without a useless second try', async ({ page }, testInfo) => {
    await openSample(page)
    const before = await stored(page)
    const backup = testInfo.outputPath('zaloha.zip')
    fs.copyFileSync(SAMPLE, backup)
    // No photo is written until the file has changed under the page.
    await page.evaluate(() => {
      const real = FileSystemFileHandle.prototype.createWritable
      const free = new Promise<void>((done) => { (window as unknown as { letPhotoGo: () => void }).letPhotoGo = done })
      FileSystemFileHandle.prototype.createWritable = async function (options) {
        if (/^(pm|photo)-/.test(this.name)) await free
        return real.call(this, options)
      }
    })
    await choose(page, backup)
    await expect(dialog(page)).toContainText('Otevírám soutěž: fotka 0 z 7')
    fs.writeFileSync(backup, Buffer.concat([fs.readFileSync(SAMPLE), Buffer.from('x')]))
    await page.evaluate(() => (window as unknown as { letPhotoGo: () => void }).letPhotoGo())
    await expect(dialog(page)).toContainText('Během otevírání se změnil, přesunul nebo smazal')
    await expect(dialog(page)).toContainText('Vaše uložené soutěže zůstaly beze změny.')
    await expect(dialog(page).locator('[data-action="retry"]')).toHaveCount(0)
    await act(page, 'cancel')
    expect(await stored(page)).toEqual(before)
  })

  test('a cancelled opening changes nothing', async ({ page, context }) => {
    // The third photo waits until the test lets it go, however slow or fast the machine is.
    await context.addInitScript(() => {
      const real = FileSystemFileHandle.prototype.createWritable
      const test = window as unknown as { photosToHold: number; release: () => void }
      const released = new Promise<void>((done) => { test.release = done })
      test.photosToHold = Infinity
      FileSystemFileHandle.prototype.createWritable = async function (options) {
        if (/^(pm|photo)-/.test(this.name) && --test.photosToHold <= 0) await released
        return real.call(this, options)
      }
    })
    await openSample(page)
    const before = await stored(page)
    await page.evaluate(() => { (window as unknown as { photosToHold: number }).photosToHold = 3 })
    await choose(page, SAMPLE)
    await expect(dialog(page, 'open')).toContainText('Otevírám soutěž: fotka 2 z 7')
    await measure(page, 'opening')
    await act(page, 'cancel')
    await expect(dialog(page)).toContainText('Ruším…')
    await page.evaluate(() => (window as unknown as { release: () => void }).release())
    await expect(dialog(page)).toHaveCount(0)
    expect(await stored(page)).toEqual(before)
    await expect(heading(page)).toHaveText(SAMPLE_NAME)
  })

  test('"Začít novou" gives three clear choices and deletes nothing', async ({ page, context }) => {
    await withPicker(context)
    await openSample(page)
    const start = page.getByRole('button', { name: 'Začít novou soutěž' })
    await start.click()
    await measure(page, 'start-new')
    await act(page, 'cancel')
    await expect(start).toBeFocused()

    await start.click()
    await act(page, 'skip')
    await expect(page.getByRole('textbox', { name: 'Název soutěže' })).toBeFocused()
    await page.keyboard.press('Escape')

    await start.click()
    await act(page, 'save-first')
    await act(page, 'write')
    await act(page, 'continue')
    await expect(page.getByRole('textbox', { name: 'Název soutěže' })).toBeFocused()
    expect(Object.keys(await writtenFiles(page))).toHaveLength(1)
    await page.keyboard.type('Nová')
    await page.keyboard.press('Enter')
    await page.waitForURL((url) => url.pathname === '/map-corridors/')
    await page.goto('/')
    expect((await stored(page)).names).toEqual([SAMPLE_NAME, 'Nová'])

    // An older competition can be saved, too, without opening it.
    await page.getByRole('button', { name: /Starší soutěže/ }).click()
    await page.getByRole('button', { name: `Uložit soutěž ${SAMPLE_NAME} do souboru` }).click()
    await expect(dialog(page, 'save')).toContainText('Fotek: 7')
    await act(page, 'cancel')
    await measure(page, 'older')

    // The new one is empty: there is nothing to save, so nobody asks.
    await start.click()
    await expect(page.getByRole('textbox', { name: 'Název soutěže' })).toBeFocused()
  })
})

test('a wrong or damaged file is named in plain words and nothing is stored', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox')).toBeVisible()
  const sample = fs.readFileSync(SAMPLE)
  const file = (buffer: Buffer) => ({ name: 'zavod.zip', mimeType: 'application/zip', buffer })
  const changed = Buffer.from(sample)
  changed.write('PK\u0003\u0004', 0)
  changed.fill(0x20, changed.indexOf('editor.json') + 40, changed.indexOf('editor.json') + 60)
  for (const [content, text] of [
    [sample.subarray(0, sample.length / 2), 'Tohle není uložená soutěž|Soubor je poškozený'],
    [changed, 'Soubor je poškozený'],
    [BLANK_PNG, 'Tohle není uložená soutěž'],
  ] as const) {
    await choose(page, file(content))
    await expect(dialog(page, 'open')).toContainText(new RegExp(text))
    await measure(page, 'damaged')
    await act(page, 'cancel')
    await expect(dialog(page)).toHaveCount(0)
  }
  expect((await stored(page)).withFiles).toEqual([])
})

test('a dropped file opens, and a drop never leaves the page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox')).toBeVisible()
  const drop = (names: string[]) => page.evaluate(([base64, list]) => {
    const bytes = Uint8Array.from(atob(base64 as string), (c) => c.charCodeAt(0))
    const dataTransfer = new DataTransfer()
    for (const name of list as string[]) dataTransfer.items.add(new File([bytes], name))
    const fire = (type: string) => document.querySelector('main')!.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }))
    fire('dragover')
    return new Promise<boolean>((done) => setTimeout(() => {
      const shown = document.querySelector('[data-drop-target]') !== null
      fire('drop')
      done(shown)
    }, 100))
  }, [fs.readFileSync(SAMPLE).toString('base64'), names] as const)
  expect(await drop(['a.zip', 'b.zip'])).toBe(true)
  await expect(page.getByText('Pusťte sem prosím jen jeden soubor.')).toBeVisible()
  await drop(['a.zip'])
  await expect(heading(page)).toHaveText(SAMPLE_NAME)
})

test('both apps save what was changed just now', async ({ page, context }) => {
  await withoutPicker(context)
  await openSample(page)
  const save = async () => {
    await page.getByRole('button', { name: 'Nabídka soutěže' }).click()
    await page.getByRole('menuitem', { name: 'Uložit soutěž do souboru' }).click()
    await expect(dialog(page).locator('[data-action="write"]')).toBeEnabled()
    const archive = await readArchive((await download(page)).path)
    await act(page, 'cancel')
    return archive
  }
  await page.locator('[data-card="editor"]').click()
  const title = page.locator('[data-tour="sheets"] h2').first()
  await title.click()
  await page.getByRole('textbox').first().fill('SP - TP9')
  await page.keyboard.press('Enter')
  const fromEditor = await save()
  expect(Object.values(fromEditor.editor.sets).map((set) => set.title)).toContain('SP - TP9')
  await page.getByRole('button', { name: 'Nabídka soutěže' }).click()
  await measure(page, 'editor-menu')
  await page.keyboard.press('Escape')

  await page.locator('[data-step="map"]').click()
  await expect(page.locator('[data-tour="import"]')).toBeVisible()
  const fromMap = await save()
  expect(fromMap.editor).toEqual(fromEditor.editor)
  expect(fromMap.photos).toEqual(fromEditor.photos)
  await page.getByRole('button', { name: 'Nabídka soutěže' }).click()
  await measure(page, 'map-menu')
})

// 2027-01-01: nothing in the map shows variants of a course yet, and it must keep them all the same.
test('variants of a course survive opening, the map, and saving again', async ({ page, context }) => {
  await withoutPicker(context)
  const before = await readArchive(WITH_VARIANTS)
  expect(before.variants).toMatchObject({ variants: [{ name: 'A – po silnici' }, { name: 'B – podél „trati“' }] })
  await page.goto('/')
  await choose(page, WITH_VARIANTS)
  await expect(heading(page)).toHaveText(before.name)
  await page.locator('[data-card="map"]').click()
  await expect(page.locator('[data-tour="import"]')).toBeVisible()
  await page.getByRole('button', { name: 'Nabídka soutěže' }).click()
  await page.getByRole('menuitem', { name: 'Uložit soutěž do souboru' }).click()
  await expect(dialog(page).locator('[data-action="write"]')).toBeEnabled()
  const again = await readArchive((await download(page)).path)
  expect(again.variants).toEqual(before.variants)
})

// 2026-12-30: the first tab said that everything was saved, but the writing had been
// stopped and the chosen file still had yesterday's content.
test('a tab taken over while it writes the file finishes it first', async ({ page: start, context }) => {
  await withPicker(context)
  await context.addInitScript(() => {
    // Every part of the file waits while the test says so. Only files written as a
    // stream of bytes: the stored competition goes on as usual.
    const real = FileSystemWritableFileStream.prototype.write
    const test = window as unknown as { hold?: Promise<void>; release?: () => void; waiting?: boolean; pause: () => void }
    test.pause = () => { test.hold = new Promise((done) => { test.release = done }) }
    FileSystemWritableFileStream.prototype.write = async function (data) {
      if (data instanceof Uint8Array && test.hold) {
        test.waiting = true
        await test.hold
      }
      return real.call(this, data)
    }
  })
  await openSample(start)
  const [id] = (await stored(start)).ids
  const address = `/photo-helper/?competitionId=${id}&discipline=rally`
  const openEditor = async (page: Page) => {
    await page.goto(address)
    await expect(page.locator('[data-tour="layout"]')).toBeVisible()
  }
  const first = await context.newPage()
  await openEditor(first)
  /** Save from the menu of the editor over the same file. */
  const save = async () => {
    await first.getByRole('button', { name: 'Nabídka soutěže' }).click()
    await first.getByRole('menuitem', { name: 'Uložit soutěž do souboru' }).click()
    await act(first, 'write')
  }
  /** Without the browser's own temporary file, which lies next to it until it is whole. */
  const file = async () => Object.entries(await writtenFiles(first)).filter(([name]) => name.endsWith('.zip')).map(([, content]) => content)
  await save()
  await expect(dialog(first)).toContainText('Soutěž je uložená v souboru')
  await act(first, 'cancel')
  await expect(dialog(first)).toHaveCount(0)
  const [yesterday] = await file()

  await first.locator('[data-tour="sheets"] h2').first().click()
  await first.getByRole('textbox').first().fill('SP - TP9')
  await first.keyboard.press('Enter')
  await first.evaluate(() => (window as unknown as { pause: () => void }).pause())
  await save()
  await first.waitForFunction(() => (window as unknown as { waiting?: boolean }).waiting)

  const second = await context.newPage()
  await second.goto(address)
  await second.getByRole('button', { name: 'Pokračovat zde' }).click()
  await expect(second.locator('[data-tab-gate="elsewhere"]')).toContainText('Druhá karta ukládá rozdělanou práci')
  await second.waitForTimeout(1000)
  await expect(first.locator('[data-tab-gate="moved"]')).toHaveCount(0)
  expect(await file()).toEqual([yesterday])

  await first.evaluate(() => (window as unknown as { release: () => void }).release())
  await expect(second.locator('[data-tour="layout"]')).toBeVisible()
  await expect(first.locator('[data-tab-gate="moved"]')).toContainText('Vše z této karty je uložené')
  await expect(first.locator('[data-tab-gate="moved"]')).not.toContainText('se nedokončilo')
  const written = await file()
  expect(written).toHaveLength(1)
  const { editor } = await readArchive(Buffer.from(written[0]))
  expect(Object.values(editor.sets).map((set) => set.title)).toContain('SP - TP9')
})

test('a tab that was not waited for says that the file is not finished', async ({ page: start, context }) => {
  await withPicker(context)
  await context.addInitScript(() => {
    const real = FileSystemWritableFileStream.prototype.write
    FileSystemWritableFileStream.prototype.write = function (data) {
      const test = window as unknown as { stuck?: boolean }
      if (!(data instanceof Uint8Array) || !location.pathname.startsWith('/photo-helper')) return real.call(this, data)
      test.stuck = true
      return new Promise(() => {}) // A disk that never answers.
    }
  })
  await openSample(start)
  const [id] = (await stored(start)).ids
  const address = `/photo-helper/?competitionId=${id}&discipline=rally`
  const first = await context.newPage()
  await first.goto(address)
  await first.getByRole('button', { name: 'Nabídka soutěže' }).click()
  await first.getByRole('menuitem', { name: 'Uložit soutěž do souboru' }).click()
  await act(first, 'write')
  await first.waitForFunction(() => (window as unknown as { stuck?: boolean }).stuck)

  const second = await context.newPage()
  await second.goto(address)
  await second.getByRole('button', { name: 'Pokračovat zde' }).click()
  const force = second.getByRole('button', { name: 'Pokračovat bez čekání' })
  await expect(force).toBeVisible({ timeout: 40_000 })
  await expect(second.locator('[data-tab-gate="elsewhere"]')).toContainText('soubor nebude hotový')
  await measure(second, 'slow-file')
  await force.click()
  await expect(second.locator('[data-tour="layout"]')).toBeVisible()
  await expect(first.locator('[data-tab-gate="moved"]')).toContainText('Ukládání soutěže do souboru se nedokončilo')
  await measure(first, 'moved-file-lost')
})

// 2026-12-30: 20 s after the click the deletion cut the writing off by itself. The file was
// not finished and the competition was gone, so nothing was left of either.
test('a deletion waits for a tab that writes the file, and only the user may cut it off', async ({ page: start, context }) => {
  test.setTimeout(180_000)
  await withPicker(context)
  await context.addInitScript(() => {
    // The disk under the chosen file does not answer until the test says so.
    const real = FileSystemWritableFileStream.prototype.write
    const test = window as unknown as { stuck?: boolean; release: () => void }
    const released = new Promise<void>((done) => { test.release = done })
    FileSystemWritableFileStream.prototype.write = async function (data) {
      if (data instanceof Uint8Array && location.pathname.startsWith('/photo-helper')) {
        test.stuck = true
        await released
      }
      return real.call(this, data)
    }
  })
  await openSample(start)
  const before = await stored(start)
  const editor = await context.newPage()
  const map = await context.newPage()
  /** Open the editor and leave it in the middle of writing the file. */
  const writeFile = async () => {
    await editor.goto(`/photo-helper/?competitionId=${before.active}&discipline=rally`)
    await editor.getByRole('button', { name: 'Nabídka soutěže' }).click()
    await editor.getByRole('menuitem', { name: 'Uložit soutěž do souboru' }).click()
    await act(editor, 'write')
    await editor.waitForFunction(() => (window as unknown as { stuck?: boolean }).stuck)
  }
  const question = start.getByRole('dialog')
  const confirm = async () => {
    await start.getByRole('button', { name: 'Smazat', exact: true }).first().click()
    await question.getByRole('button', { name: 'Smazat' }).click()
  }
  const anyway = question.getByRole('button', { name: 'Smazat bez čekání' })
  const release = () => editor.evaluate(() => (window as unknown as { release: () => void }).release())

  await test.step('it says what it waits for and has deleted nothing', async () => {
    await writeFile()
    await confirm()
    await expect(question.getByRole('button', { name: /Mažu…|Čekám…/ })).toBeDisabled()
    await expect(question.getByRole('status')).toContainText('Čekám, až se na jiné kartě dokončí ukládání.')
    await expect(question.getByRole('button', { name: 'Zrušit' })).toBeFocused()
    await measure(start, 'delete-waiting')
    // Opened only now, while the deletion waits for the editor: it has to be asked as well.
    await map.goto(`/map-corridors/?competitionId=${before.active}&discipline=rally`)
    await expect(map.getByText('Na úvodní stránce mažete tuto soutěž.')).toBeVisible()
    await measure(map, 'deletion-waits')
    // Next to the long sentence a narrow phone squeezed the spinner to a dot.
    await map.setViewportSize({ width: 320, height: 640 })
    expect(await map.getByRole('status').getByRole('progressbar').evaluate((el) => (el as HTMLElement).offsetWidth)).toBe(28)
    await expect(question.getByRole('status')).toContainText('zatím se nesmazalo nic', { timeout: 40_000 })
    await measure(start, 'delete-slow')
    await expectWarningBefore(start, question.getByRole('status'), anyway)
    await start.setViewportSize({ width: 1280, height: 800 })
    expect(await stored(start)).toEqual(before)
  })

  await test.step('cancelled, it leaves the other tab to its work', async () => {
    await question.getByRole('button', { name: 'Zrušit' }).click()
    await expect(question).toHaveCount(0)
    await expect(start.getByRole('alert').filter({ hasText: 'nepodařilo smazat' })).toHaveCount(0)
    // Not locked any more although the file is not finished: it can be stopped there.
    for (const tool of [editor, map]) {
      await expect(tool.getByText('Na úvodní stránce mažete tuto soutěž.')).toHaveCount(0)
      await expect(tool.locator('[data-tab-gate]')).toHaveCount(0)
    }
    await expect(dialog(editor).locator('[data-action="cancel"]')).toBeEnabled()
    await release()
    await expect(dialog(editor)).toContainText('Soutěž je uložená v souboru')
    await expect(editor.locator('[data-tab-gate]')).toHaveCount(0)
    expect(await stored(start)).toEqual(before)
  })

  await test.step('cut off by the user, that tab says that the file is of no use', async () => {
    await writeFile()
    await confirm()
    await expect(anyway).toBeVisible({ timeout: 40_000 })
    await anyway.click()
    await expect(question).toHaveCount(0)
    expect(await stored(start)).toMatchObject({ ids: [], withFiles: [] })
    const gate = editor.locator('[data-tab-gate="deleted"]')
    await expect(gate).toContainText('Soubor není hotový a nejde použít.')
    await expect(gate).not.toContainText('znovu')
    await measure(editor, 'deleted-file-lost')
  })
})
