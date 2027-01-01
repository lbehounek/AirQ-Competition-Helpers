/**
 * The frame this app shares with the start page and the Photo Editor. Regressions
 * of 2026-12-28, when the three felt like three different products:
 *
 * - the name of the competition was read through Electron only, so on the web it
 *   was missing in the header, in the exported KML and in the names of files;
 * - the tour started by itself and dimmed a page the user had not seen yet;
 * - the language could be changed on the start page only.
 *
 * The real App, session hook, translations and storage run here. That leaving
 * saves first, and stays when saving fails, is in sessionSafety.test.tsx.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Config } from 'driver.js'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'

const { driver, downloadKML } = vi.hoisted(() => ({ driver: vi.fn(), downloadKML: vi.fn() }))
vi.mock('driver.js', () => ({ driver }))
vi.mock('driver.js/dist/driver.css', () => ({}))
vi.mock('../utils/exportKML', () => ({ downloadKML }))
vi.mock('../map/MapProviderView', () => ({ MapProviderView: () => null }))
vi.mock('../components/PhotoListPanel', () => ({ PhotoListPanel: () => null }))
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null }))
vi.mock('../config/mapProviders', () => ({
  getStyleForId: () => 'style',
  setProviderToken: () => {},
  subscribeToProvider: () => () => {},
  getProviderSnapshot: () => 0,
  getMapboxAccessToken: () => '',
}))
vi.mock('../hooks/useMapStyle', () => ({ useMapStyle: () => ['mapbox-streets', () => {}, []] }))

import App from '../App'
import { I18nProvider } from '../contexts/I18nContext'
import { markTourSeen, ONBOARDING_KEY } from '../onboarding/mapCorridorsTour'

const INDEX = 'competitions-index.json'
const index = (name: string) => JSON.stringify({
  version: 1,
  activeCompetitionId: 'comp-1',
  competitions: [
    { id: 'other', name: 'Jiná soutěž', createdAt: '2026-12-01T00:00:00Z', lastModified: '2026-12-01T00:00:00Z', photoCount: 0, isActive: false },
    { id: 'comp-1', name, createdAt: '2026-12-01T00:00:00Z', lastModified: '2026-12-01T00:00:00Z', photoCount: 0, isActive: true },
  ],
})

let host: HTMLElement
let root: Root
let opfs: MemoryDirectory
let uninstall: () => void
const send = vi.fn()
const page = window as unknown as { _t?: { send: typeof send } }

const find = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector)
const step = (id: 'home' | 'map' | 'editor') => find<HTMLButtonElement>(`[data-step="${id}"]`)!
const label = (id: 'home' | 'map' | 'editor') => step(id).getAttribute('aria-label')
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)
const click = (el: HTMLElement) => act(async () => { el.click() })
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
/** Wait for a condition; the limit only has to survive a loaded machine. */
const until = async (condition: () => boolean) => {
  for (let i = 0; i < 500 && !condition(); i++) await wait(10)
  expect(condition()).toBe(true)
}
/** Open the app and wait until the stored session is there. */
const open = async () => {
  await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
  await until(() => find('[data-testid="session-loading"]') === null)
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  opfs = new MemoryDirectory()
  uninstall = installOpfs(async () => opfs)
  // The browser "has" writable storage; jsdom does not define the class.
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} })
  window.history.replaceState(null, '', '/?competitionId=comp-1&discipline=precision')
  window.localStorage.clear()
  markTourSeen()
  page._t = { send }
  for (const level of ['error', 'warn', 'log', 'info'] as const) vi.spyOn(console, level).mockImplementation(() => {})
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  uninstall()
  delete window.electronAPI
  delete page._t
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const mock of [send, driver, downloadKML]) mock.mockReset()
})

describe('the competition in the bar', () => {
  it('has its name on the web, and so does the exported KML', async () => {
    const text = index('Jarní rally')
    await opfs.putText(INDEX, text)
    await opfs.putText('competitions/comp-1/corridors/session.json', JSON.stringify({
      id: 'corridors-comp-1', version: 1, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets', discipline: 'precision',
      // Enough for the export button; without a route nothing is computed.
      markers: [{ id: 'm1', name: 'Most', lng: 14, lat: 50 }],
    }))
    await opfs.putText('competitions/comp-1/corridors/original-kml.json', JSON.stringify({
      text: '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>x</name></Document></kml>',
    }))
    await open()
    await until(() => label('home') === 'Jarní rally')
    expect(step('home').textContent).toContain('Přesné létání')
    expect(step('map').getAttribute('aria-current')).toBe('page')

    await click(button('Exportovat KML')!)
    await until(() => downloadKML.mock.calls.length > 0)
    expect(downloadKML.mock.calls[0][1]).toBe('corridors-jarni-rally.kml')
    expect(downloadKML.mock.calls[0][0]).toContain('<name>Jarní rally</name>')
    // Showing the name must not touch the list.
    expect(await opfs.text(INDEX)).toBe(text)
  })

  // The name was read once, when the map opened, and a later rename in another
  // tab or window stayed out of the bar and of the exported files.
  it.each([
    ['a tab shown again', () => document.dispatchEvent(new Event('visibilitychange'))],
    ['a window next to the start page', () => window.dispatchEvent(new Event('focus'))],
    ['the Back button', () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))],
  ])('takes over a new name: %s', async (_what, comeBack) => {
    await opfs.putText(INDEX, index('Původní'))
    await open()
    await until(() => label('home') === 'Původní')
    await opfs.putText(INDEX, index('Nový název'))
    await act(async () => { comeBack() })
    await until(() => label('home') === 'Nový název')
  })

  it('has its name in the desktop app', async () => {
    window.electronAPI = {
      competitions: { list: async () => JSON.parse(index('Plasy 2026')) },
    } as unknown as typeof window.electronAPI
    await open()
    await until(() => label('home') === 'Plasy 2026')
  })

  it.each([
    ['is missing', undefined],
    ['is damaged', '{"competitions":['],
  ])('keeps both steps open under a neutral name when the list %s', async (_what, text) => {
    if (text !== undefined) await opfs.putText(INDEX, text)
    await open()
    await wait(50)
    expect(label('home')).toBe('Soutěž')
    expect(step('editor').hasAttribute('aria-disabled')).toBe(false)
  })

  // Review of 2026-12-28: the map stayed usable after the start page had deleted
  // its competition, and an old bookmark made a new folder for it.
  it('closes when the competition was deleted meanwhile, and writes nothing more', async () => {
    await opfs.putText(INDEX, index('Smazaná'))
    await opfs.putText('competitions/comp-1/session.json', '{}')
    await open()
    await until(() => label('home') === 'Smazaná')
    // As the start page does it on the web: the empty folder stays.
    const folder = await (await opfs.getDirectoryHandle('competitions')).getDirectoryHandle('comp-1')
    for (const name of [...folder.children.keys()]) await folder.removeEntry(name)
    const list = JSON.parse(index('x'))
    await opfs.putText(INDEX, JSON.stringify({ ...list, competitions: list.competitions.slice(0, 1) }))

    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await until(() => document.body.textContent!.includes('Soutěž nenalezena'))
    await act(async () => { window.dispatchEvent(new Event('pagehide')) })
    await wait(50)
    expect([...folder.children.keys()]).toEqual([])
  })

  // Second review of 2026-12-28: leaving wrote the photo selection into the emptied folder.
  it('writes nothing when it is left after its competition was deleted', async () => {
    const goHome = vi.fn()
    window.electronAPI = { goHome } as unknown as typeof window.electronAPI
    await opfs.putText(INDEX, index('Smazaná'))
    await opfs.putText('competitions/comp-1/session.json', '{}')
    await open()
    await until(() => label('home') === 'Smazaná')
    // The selection written on opening must not be mistaken for a later one.
    await wait(400)
    const folder = await (await opfs.getDirectoryHandle('competitions')).getDirectoryHandle('comp-1')
    for (const name of [...folder.children.keys()]) await folder.removeEntry(name)
    const list = JSON.parse(index('x'))
    await opfs.putText(INDEX, JSON.stringify({ ...list, competitions: list.competitions.slice(0, 1) }))

    await click(step('home'))
    await until(() => goHome.mock.calls.length > 0)
    expect([...folder.children.keys()]).toEqual([])
    expect(document.body.textContent).toContain('Soutěž nenalezena')
  })

  it('makes no folder for a competition that does not exist', async () => {
    const list = JSON.parse(index('x'))
    await opfs.putText(INDEX, JSON.stringify({ ...list, competitions: list.competitions.slice(0, 1) }))
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
    await until(() => document.body.textContent!.includes('Soutěž nenalezena'))
    expect(await opfs.text('competitions/comp-1/corridors/session.json')).toBeNull()
    expect(opfs.children.has('competitions')).toBe(false)
  })

  it('leads to the start page when there is no competition', async () => {
    window.history.replaceState(null, '', '/')
    const goHome = vi.fn()
    window.electronAPI = { goHome } as unknown as typeof window.electronAPI
    await open()
    expect(step('editor').getAttribute('aria-disabled')).toBe('true')
    await click(step('home'))
    await until(() => goHome.mock.calls.length > 0)
  })
})

describe('the tour', () => {
  /** How the tours of this test were started, as reported. */
  const starts = () => send.mock.calls.filter(([name]) => name === 'tour_started').map(([, data]) => data.start)
  beforeEach(() => {
    driver.mockImplementation(() => ({ drive: vi.fn(), getActiveIndex: () => 0 }))
  })

  it('is only offered on the first visit, and starts from the offer', async () => {
    window.localStorage.removeItem(ONBOARDING_KEY)
    await open()
    await until(() => find('[data-testid="tour-offer"]') !== null)
    await wait(50)
    expect(driver).not.toHaveBeenCalled()

    await click(button('Spustit prohlídku')!)
    await until(() => driver.mock.calls.length > 0)
    expect(find('[data-testid="tour-offer"]')).toBeNull()
    expect((driver.mock.calls[0][0] as Config).progressText).toBe('{{current}} z {{total}}')
    expect(starts()).toEqual(['auto'])
  })

  it('is not offered again after it was refused', async () => {
    window.localStorage.removeItem(ONBOARDING_KEY)
    await open()
    await until(() => find('[data-testid="tour-offer"]') !== null)
    await click(find('[aria-label="Zavřít nabídku prohlídky"]')!)
    expect(find('[data-testid="tour-offer"]')).toBeNull()
    expect(window.localStorage.getItem(ONBOARDING_KEY)).not.toBeNull()
    expect(driver).not.toHaveBeenCalled()
  })

  it('starts from the help button', async () => {
    await open()
    await click(find('[data-tour="help"]')!)
    await until(() => driver.mock.calls.length > 0)
    expect(starts()).toEqual(['manual'])
  })
})

describe('the language', () => {
  it('can be changed here, for the page, the next visit and the statistics', async () => {
    await open()
    expect(document.documentElement.lang).toBe('cs')
    expect(label('editor')).toBe('Foto editor')

    await click(find('[data-testid="language"]')!)
    expect(label('editor')).toBe('Photo Editor')
    expect(button('Select KML or photos')).toBeDefined()
    expect(document.documentElement.lang).toBe('en')
    expect(document.title).toBe('Course and photos · AirQ')
    expect(window.localStorage.getItem('app-locale')).toBe('en')
    expect(send.mock.calls).toContainEqual(['language_changed', { language: 'en' }])
  })
})
