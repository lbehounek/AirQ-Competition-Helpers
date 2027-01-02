/**
 * The backup to Google Drive on the start page (2027-01-01): a build without a Google
 * client shows nothing of it, and a build with one contacts Google only after a click.
 * What the sign-in and the backup then do is tested against a stand-in for Google, in
 * shared-drive and in the browser (e2e-web/drive-backup.spec.ts).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLocks, FakeBrowser } from '../../../shared-storage/__tests__/support/fakeBrowser'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'

const ID = 'comp-1790000000000-aaaaaa'
let opfs: MemoryDirectory
let undo: Array<() => void>
let container: HTMLElement
let root: Root
let asked: string[]

const until = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check() }, { timeout: 15_000 })
const openPage = async () => {
  vi.resetModules()
  const [{ default: App }, { I18nProvider }] = await Promise.all([import('../App'), import('../contexts/I18nContext')])
  await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
  await until(() => expect(container.querySelector('main [role="status"]')).toBeNull())
}
const googleScripts = () => [...document.querySelectorAll('script')].filter((script) => /google/.test(script.src))

beforeAll(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await import('../App')
}, 60_000)
beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  opfs = new MemoryDirectory()
  undo = [installOpfs(async () => opfs), installLocks(new FakeBrowser().open('start page'))]
  await opfs.putText('competitions-index.json', JSON.stringify({
    competitions: [{ id: ID, name: 'Jarní rally', discipline: 'rally', createdAt: new Date().toISOString(), lastModified: new Date().toISOString(), photoCount: 0, isActive: true }],
    activeCompetitionId: ID, version: 1,
  }))
  asked = []
  vi.stubGlobal('fetch', vi.fn(async (address: unknown) => { asked.push(String(address)); throw new TypeError('no network in this test') }))
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  for (const script of googleScripts()) script.remove()
  for (const back of undo) back()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the backup to Google Drive on the start page', { timeout: 60_000 }, () => {
  it('is not there at all in a build without a Google client', async () => {
    await openPage()
    await until(() => expect(container.textContent).toContain('Jarní rally'))
    expect(container.querySelector('[data-drive-card]')).toBeNull()
    expect(container.querySelector('[data-action="google-sign-in"]')).toBeNull()
    expect(document.body.textContent).not.toMatch(/Google|Disk/)
    expect(document.body.innerHTML).not.toMatch(/google|privacy\.html/i)
    expect(googleScripts()).toEqual([])
    expect(asked.filter((address) => /google/.test(address))).toEqual([])
  })

  it.each(['', 'true', 'GOCSPX-a-secret-by-mistake', '1234567890-web.apps.googleusercontent.com.example.com'])('is not there when the build was given %j instead of a client id', async (value) => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID_WEB', value)
    await openPage()
    await until(() => expect(container.textContent).toContain('Jarní rally'))
    expect(container.querySelector('[data-drive-card]')).toBeNull()
  })

  it('with a client, says what it is good for and contacts Google only after the click', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID_WEB', '1234567890-webwebweb.apps.googleusercontent.com')
    await openPage()
    await until(() => expect(container.querySelector('[data-drive-card="signed-out"]')).not.toBeNull())
    const card = container.querySelector('[data-drive-card]')!
    expect(card.textContent).toContain('Přihlášení slouží jen k záloze soutěží na váš Disk Google')
    expect(card.textContent).toContain('Nepovinné')
    expect(card.querySelector('[data-action="privacy"]')!.getAttribute('href')).toBe('/privacy.html')
    // The page is there and nothing of Google's has been loaded or asked.
    expect(googleScripts()).toEqual([])
    expect(asked).toEqual([])
    expect('google' in window).toBe(false)

    await act(async () => card.querySelector<HTMLElement>('[data-action="google-sign-in"]')!.click())
    expect(googleScripts().map((script) => script.src)).toEqual(['https://accounts.google.com/gsi/client'])
    await until(() => expect(container.querySelector('[data-sign-in="waiting"]')).not.toBeNull())
    // The way back works even though Google never answers here.
    await act(async () => container.querySelector<HTMLElement>('[data-action="cancel-sign-in"]')!.click())
    await until(() => expect(container.querySelector('[data-drive-card="signed-out"]')).not.toBeNull())
  })

  it('the rest of the page works the same with the card as without it', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID_WEB', '1234567890-webwebweb.apps.googleusercontent.com')
    await openPage()
    await until(() => expect(container.querySelector('[data-drive-card]')).not.toBeNull())
    // Nobody is nagged: no dialog, no notice, and the steps of the work are where they were.
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.querySelector('[role="alert"]')).toBeNull()
    expect(container.textContent).toContain('Trať a fotky')
    expect(container.textContent).toContain('Foto editor')
  })
})
