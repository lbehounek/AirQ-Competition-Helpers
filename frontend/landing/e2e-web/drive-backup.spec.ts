import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { prepare } from './support'
import { refusedByPolicy, startGoogle, watchPolicy, type Google } from './support/google'

// Sign-in with Google and the backup of a competition to the user's own Drive (2027-01-01),
// on the built web bundle with the headers of the hosting, against a stand-in for Google
// that answers under Google's addresses. The build must have the id of the stand-in's web
// client: GOOGLE_CLIENT_ID_WEB=1234567890-webwebweb.apps.googleusercontent.com.

const EMAIL = 'jana.novakova@example.com'
const NAME = 'Jarní rally Hosín 2027'
/** Where the pictures of the states go, when asked for. */
const SHOTS = process.env.DRIVE_SHOTS

// The pictures are taken at several sizes of the window: DRIVE_VIEWPORT=390x844.
const [width, height] = (process.env.DRIVE_VIEWPORT ?? '').split('x').map(Number)
if (width && height) test.use({ viewport: { width, height } })

let google: Google
test.beforeEach(async ({ context, baseURL }) => {
  await prepare(context, baseURL!)
  await watchPolicy(context)
  google = await startGoogle(context, baseURL!)
  // The name of the competition must never be in an address, a header or the name of a file.
  google.fake.secrets.add(NAME)
  // Parts of it too, plain and as an address carries them. Long enough not to turn up by
  // chance in one of the random ids and tokens (three letters did, once in some dozen runs).
  for (const part of ['rally', 'Hosín', 'Hos%C3%AD']) google.fake.secrets.add(part)
  google.fake.secrets.add('Podzimn')
})
test.afterEach(async ({ page }, testInfo) => {
  // For a failed test: what was asked of Google last, as kind and answer only.
  if (testInfo.status !== testInfo.expectedStatus) {
    console.log(google.fake.requests.slice(-25).map((request) => `${request.op} ${request.method} ${request.status}`).join('\n'))
    console.log(JSON.stringify(google.fake.violations))
  }
  // Whatever a test did: nothing forbidden was asked of Google, and the page's policy refused nothing.
  expect(google.fake.violations).toEqual([])
  expect(await refusedByPolicy(page).catch(() => [])).toEqual([])
  await google.stop()
})

const card = (page: Page) => page.locator('[data-drive-card]')
const dialog = (page: Page) => page.getByRole('dialog')
const backups = () => google.fake.filesOf(EMAIL).filter((file) => file.appProperties.airq === 'backup')

/** A competition with a name, open on the start page. */
async function withCompetition(page: Page, name = NAME) {
  await page.goto('/')
  await page.getByRole('textbox').fill(name)
  await page.getByRole('button', { name: 'Začít tratí' }).click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}
/** Click the sign-in of the card; Google's window answers by itself unless the test says otherwise. */
async function signIn(page: Page) {
  await card(page).locator('[data-action="google-sign-in"]').click()
  await expect(card(page)).toHaveAttribute('data-drive-card', 'signed-in')
}
async function backUp(page: Page) {
  await card(page).locator('[data-action="backup-back-up"]').click()
  await expect(dialog(page).locator('[data-backed-up]')).toBeVisible()
  await dialog(page).locator('[data-action="cancel"]').click()
  await expect(dialog(page)).toHaveCount(0)
}
async function shot(page: Page, name: string) {
  if (!SHOTS) return
  fs.mkdirSync(SHOTS, { recursive: true })
  const { width, height } = page.viewportSize()!
  // A whole page under an open dialog comes out with a cut backdrop: then only the window.
  const fullPage = (await page.getByRole('dialog').count()) === 0
  await page.screenshot({ path: path.join(SHOTS, `${name}-${width}x${height}.png`), fullPage })
}

test('nothing of Google is loaded or asked before the user clicks sign-in', async ({ page }) => {
  const start = await page.goto('/')
  // The policy that lets Google in is on this page, with exactly the hosts that are used.
  const policy = start!.headers()['content-security-policy']!
  expect(policy).toContain("script-src 'self' https://accounts.google.com/gsi/client;")
  expect(policy).toContain("frame-src 'none'")
  expect(policy.match(/https:\/\/[^ ;]+/g)!.filter((source) => /google/.test(source)).sort()).toEqual([
    'https://accounts.google.com', 'https://accounts.google.com/gsi/client', 'https://oauth2.googleapis.com', 'https://www.googleapis.com',
  ])
  // No opener policy: one could cut the page off from Google's window.
  expect(start!.headers()['cross-origin-opener-policy']).toBeUndefined()
  // It is in force, and the watcher of this file sees what it refuses.
  await expect(page.evaluate(() => fetch('https://drive.google.com/x').then(() => 'sent', () => 'refused'))).resolves.toBe('refused')
  expect(await refusedByPolicy(page)).toEqual(['connect-src https://drive.google.com/x'])
  expect(google.asked).toEqual([])

  await withCompetition(page)
  await expect(card(page)).toContainText('Přihlášení slouží jen k záloze soutěží na váš Disk Google')
  await expect(card(page)).toContainText('Nepovinné')
  // Long enough for anything that would load by itself.
  await page.waitForTimeout(1500)
  expect(google.asked).toEqual([])
  expect(await page.evaluate(() => 'google' in window)).toBe(false)
  expect(await page.locator('script[src*="google"]').count()).toBe(0)
  await shot(page, '01-signed-out')
})

test('signs in, backs the competition up and shows it as backed up', async ({ page }) => {
  await withCompetition(page)
  await signIn(page)
  await expect(card(page).locator('[data-account]')).toHaveText(EMAIL)
  await expect(card(page)).toContainText('Na Disku volných')
  await expect(card(page).locator('[data-backup-state]')).toHaveAttribute('data-backup-state', 'local')
  await shot(page, '03-signed-in-local')

  await card(page).locator('[data-action="backup-back-up"]').click()
  await expect(dialog(page).locator('[data-backed-up]')).toContainText(/Zazálohováno\. Soubor na Disku: AirQ záloha [A-Z2-9]{4}\.zip/)
  await shot(page, '06-backup-done')
  await dialog(page).locator('[data-action="cancel"]').click()

  await expect(card(page).locator('[data-backup-state]')).toHaveAttribute('data-backup-state', 'backed-up')
  await expect(card(page)).toContainText(/Zálohováno dnes \d{1,2}:\d{2}/)
  await shot(page, '04-backed-up')
  const [file] = backups()
  expect(file!.name).toMatch(/^AirQ záloha [A-Z2-9]{4}\.zip$/)
  expect(file!.appProperties).toMatchObject({ name: NAME, from: 'web' })
  // Only the library, the window, and the Drive API were asked; no permission was ever touched.
  expect(new Set(google.asked.map((url) => url.hostname))).toEqual(new Set(['accounts.google.com', 'www.googleapis.com']))
  expect(google.asked.filter((url) => url.pathname.includes('permissions'))).toEqual([])

  // After a reload nobody is signed in, and the page still knows the backup.
  await page.reload()
  await expect(card(page)).toHaveAttribute('data-drive-card', 'signed-out')
  await expect(card(page)).toContainText(/Zálohováno dnes/)
  await shot(page, '04b-backed-up-signed-out')
})

test('opens a backup on another computer, where it is then tied to the same file', async ({ page, browser, baseURL }) => {
  await withCompetition(page)
  await signIn(page)
  await backUp(page)

  const other: BrowserContext = await browser.newContext()
  await prepare(other, baseURL!)
  await watchPolicy(other)
  const there = await startGoogle(other, baseURL!, google.fake)
  const second = await other.newPage()
  await second.goto('/')
  await signIn(second)
  await card(second).locator('[data-action="open-from-drive"]').click()
  await expect(dialog(second).locator('[data-backup]')).toHaveCount(1)
  await expect(dialog(second)).toContainText(NAME)
  await expect(dialog(second)).toContainText('z webu')
  await shot(second, '07-open-list')
  await dialog(second).locator('[data-action="open-backup"]').click()
  await expect(second.getByRole('heading', { level: 1, name: NAME })).toBeVisible()
  await expect(second.getByRole('alert').filter({ hasText: 'je otevřená ze zálohy na Disku Google' })).toBeVisible()
  await expect(card(second).locator('[data-backup-state]')).toHaveAttribute('data-backup-state', 'backed-up')
  expect(await refusedByPolicy(second)).toEqual([])
  expect(there.asked.length).toBeGreaterThan(0)
  await other.close()
  expect(backups()).toHaveLength(1)
})

test('the line under a competition says what happened to its backup on Drive', async ({ page }) => {
  const state = card(page).locator('[data-backup-state]')
  const RENAMED = 'Podzimní rally Hosín'
  /** A new page: nobody is signed in, so the page learns about Drive when somebody signs in. */
  const again = async () => {
    await page.reload()
    await signIn(page)
  }
  await withCompetition(page)
  await signIn(page)
  await backUp(page)

  // Another computer backed the same competition up meanwhile.
  google.fake.changeElsewhere(EMAIL, backups()[0]!.id, new Uint8Array(2000), { from: 'windows' })
  await again()
  await expect(state).toHaveAttribute('data-backup-state', 'newer')
  await expect(state).toContainText(/Na Disku je novější verze z .+ \(z Windows\)/)
  await expect(state.locator('[data-action="backup-open-newer"]')).toBeVisible()
  await shot(page, '11-newer-on-drive')

  // And it was changed here too: neither version is overwritten, both stay on Drive.
  await page.getByRole('button', { name: 'Přejmenovat' }).click()
  await page.getByRole('textbox').first().fill(RENAMED)
  await page.getByRole('button', { name: 'Uložit název' }).click()
  await expect(state).toHaveAttribute('data-backup-state', 'changed')
  await shot(page, '11b-changed-here')
  await state.locator('[data-action="backup-back-up"]').click()
  await expect(dialog(page).locator('[data-backed-up]')).toBeVisible()
  await expect(dialog(page)).toContainText(/Na Disku je jiná verze z .+ \(z Windows\)\. Vaši jsme uložili vedle ní, zůstávají obě\./)
  await shot(page, '12-both-kept')
  await dialog(page).locator('[data-action="cancel"]').click()
  expect(backups().map((file) => file.appProperties.from).sort()).toEqual(['web', 'windows'])

  // The backup was deleted on Drive, or lies in the bin.
  for (const file of backups()) file.trashed = true
  await again()
  await expect(state).toHaveAttribute('data-backup-state', 'gone')
  await expect(state).toContainText('Záloha na Disku už není.')
  await shot(page, '15-gone')

  // Somebody shares the folder: a backup sends nothing there and says why.
  const folder = google.fake.filesOf(EMAIL).find((file) => file.mimeType === 'application/vnd.google-apps.folder')!
  folder.shared = true
  const before = google.asked.length
  await state.locator('[data-action="backup-again"]').click()
  await expect(dialog(page)).toContainText('Někdo sdílí složku se zálohami, novou zálohu jsme neposlali.')
  await shot(page, '13-folder-shared')
  await dialog(page).locator('[data-action="cancel"]').click()
  await expect(state).toHaveAttribute('data-backup-state', 'exposed')
  expect(google.asked.slice(before).filter((url) => url.pathname.startsWith('/upload/'))).toEqual([])
  await shot(page, '14-line-exposed')
})

test('a backup waits for the connection and goes on where it stopped; a full Drive is said before anything is sent', async ({ page }) => {
  await withCompetition(page)
  await signIn(page)
  // The connection is cut in the middle of the upload, and stays cut for a while.
  google.fake.fault({ op: 'part', action: 'cut', times: 2 })
  await card(page).locator('[data-action="backup-back-up"]').click()
  await expect(dialog(page).locator('[data-sending="waiting"]')).toBeVisible()
  await expect(dialog(page)).toContainText(/Čekáme na připojení, odesláno/)
  await shot(page, '16-waiting-for-connection')
  await expect(dialog(page).locator('[data-backed-up]')).toBeVisible({ timeout: 60_000 })
  await dialog(page).locator('[data-action="cancel"]').click()
  expect(backups()).toHaveLength(1)

  // Google refuses to start an upload: the Drive is full.
  google.fake.fault({ op: 'start', action: { status: 403, reason: 'storageQuotaExceeded' } })
  google.fake.fault({ op: 'update', action: { status: 403, reason: 'storageQuotaExceeded' } })
  for (const item of backups()) item.trashed = true
  await page.reload()
  await signIn(page)
  await card(page).locator('[data-action="backup-again"]').click()
  await expect(dialog(page)).toContainText(/Disk je plný|Na Disku/)
  await shot(page, '17-drive-full')
  await dialog(page).locator('[data-action="cancel"]').click()
  await expect(card(page).locator('[data-backup-state]')).toHaveAttribute('data-backup-state', 'failed')
  await shot(page, '18-line-failed')
})

test('says what to do when Google’s window is closed, refused or left without the permission', async ({ page }) => {
  await withCompetition(page)
  google.fake.consent.mode = 'wait'
  const [popup] = await Promise.all([page.waitForEvent('popup'), card(page).locator('[data-action="google-sign-in"]').click()])
  await expect(card(page)).toContainText('Přihlašování… Pokračujte v okně Googlu.')
  await expect(card(page).locator('[data-action="cancel-sign-in"]')).toBeVisible()
  await shot(page, '02-signing-in')
  await popup.close()
  // Closing the window is the user's own decision: the card is as before, without a reproach.
  await expect(card(page)).toHaveAttribute('data-drive-card', 'signed-out')
  await expect(card(page).locator('[data-sign-in-note]')).toHaveCount(0)

  // The way back without touching Google's window.
  const [second] = await Promise.all([page.waitForEvent('popup'), card(page).locator('[data-action="google-sign-in"]').click()])
  await card(page).locator('[data-action="cancel-sign-in"]').click()
  await expect(card(page)).toHaveAttribute('data-drive-card', 'signed-out')
  await second.close()

  for (const mode of ['deny', 'without-drive'] as const) {
    google.fake.consent.mode = mode
    await card(page).locator('[data-action="google-sign-in"]').click()
    await expect(card(page).locator('[data-sign-in-note="denied"]')).toContainText('Bez povolení pro Disk Google zálohovat nejde. Nic se nezměnilo.')
  }
  await shot(page, '02b-denied')
  expect(google.fake.filesOf(EMAIL)).toEqual([])
})

test('the menu of the map leads to the backup, which asks to sign in there', async ({ page }) => {
  await withCompetition(page)
  await page.goto(`/map-corridors/${await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const index = JSON.parse(await (await (await root.getFileHandle('competitions-index.json')).getFile()).text())
    return `?competitionId=${index.activeCompetitionId}&discipline=rally`
  })}`)
  await page.getByTestId('competition-menu').click()
  await page.getByRole('menuitem', { name: 'Zálohovat na Disk Google' }).click()
  await page.waitForURL((url) => url.pathname === '/')
  // Nothing about the competition or the wish is in the address.
  expect(new URL(page.url()).search + new URL(page.url()).hash).toBe('')
  await expect(dialog(page)).toContainText('K záloze se přihlaste účtem Google.')
  await shot(page, '05-backup-sign-in')
  expect(google.asked).toEqual([])
  await dialog(page).locator('[data-action="google-sign-in"]').click()
  await expect(dialog(page).locator('[data-backed-up]')).toBeVisible()
  expect(backups()).toHaveLength(1)
})

test('signing out offers to delete what Drive confirms, and disconnecting ends the permission at Google', async ({ page }) => {
  await withCompetition(page)
  await signIn(page)
  await backUp(page)
  await card(page).locator('[data-action="sign-out"]').click()
  await expect(dialog(page)).toContainText('Smazat z tohoto počítače soutěže, které jsou zálohované?')
  await expect(dialog(page).locator('[data-offered]')).toContainText(NAME)
  await shot(page, '08-sign-out')
  await dialog(page).locator('[data-action="sign-out-delete"]').click()
  await expect(card(page)).toHaveAttribute('data-drive-card', 'signed-out')
  await expect(page.getByRole('heading', { level: 1, name: NAME })).toHaveCount(0)
  // The backup itself is untouched.
  expect(backups()).toHaveLength(1)

  await signIn(page)
  await card(page).locator('[data-action="disconnect"]').click()
  await expect(dialog(page)).toContainText('Zálohy na Disku zůstanou, ale aplikace je už nemusí vidět.')
  await shot(page, '09-disconnect')
  await dialog(page).locator('[data-action="confirm-disconnect"]').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(card(page)).toHaveAttribute('data-drive-card', 'signed-out')
  expect(google.fake.requests.filter((request) => request.op === 'revoke').map((request) => request.status)).toEqual([200])
})

test('the privacy page names the operator, runs no script and asks nobody for anything', async ({ page }) => {
  await page.goto('/')
  const link = card(page).locator('[data-action="privacy"]')
  await expect(link).toHaveAttribute('href', '/privacy.html')
  await expect(link).toHaveAttribute('target', '_blank')
  const response = await page.goto('/privacy.html')
  expect(response!.headers()['content-security-policy']).toContain("default-src 'none'")
  await expect(page.locator('#cs')).toContainText('Provozovatel aplikace: Jméno Provozovatele')
  await expect(page.locator('#en')).toContainText('The app is run by Jméno Provozovatele')
  await expect(page.locator('#cs a[href^="mailto:"]')).toHaveText('info@example.com')
  expect(await page.locator('script').count()).toBe(0)
  expect(google.asked).toEqual([])
  await shot(page, '10-privacy')
})
