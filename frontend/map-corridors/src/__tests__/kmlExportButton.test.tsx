/**
 * The export button in the real App. Regressions of 2026-12-29 (LMC-13): a route
 * from a GPX offered "Export KML" and then refused with "Original KML file not
 * available", and without corridors the button was missing altogether.
 *
 * The real App, session hook, import, translations and storage run here.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'

const { downloadKML } = vi.hoisted(() => ({ downloadKML: vi.fn() }))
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

import { competitionTab } from '@airq/shared-storage'
import App from '../App'
import { I18nProvider } from '../contexts/I18nContext'
import { DISCIPLINE_CONFIGS } from '@airq/shared-route-core'
import { markTourSeen } from '../onboarding/mapCorridorsTour'
import { parseTextToGeoJSON } from '../parsers/detect'
import { prepareRoute } from '../routeImport/prepareRoute'

const DIR = 'competitions/comp-1/corridors'
const fixture = (name: string) => readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures', name), 'utf-8')
const session = (more: object) => JSON.stringify({
  id: 'corridors-comp-1', version: 1, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets', discipline: 'rally', ...more,
})
const PHOTO = { id: 'm1', name: 'TP 1', lng: 13.6, lat: 50 }

let host: HTMLElement
let root: Root
let opfs: MemoryDirectory
let uninstall: () => void
const alerted = vi.fn()

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
/** Wait for a condition; the limit only has to survive a loaded machine. */
const until = async (condition: () => boolean) => {
  for (let i = 0; i < 500 && !condition(); i++) await wait(10)
  expect(condition()).toBe(true)
}
/** Open the app and wait until the stored session is there. */
const open = async () => {
  await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
  await until(() => host.querySelector('[data-testid="session-loading"]') === null)
}
/** Choose files in the toolbar. */
const choose = async (...files: File[]) => {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  await until(() => !document.body.textContent!.includes('Načítám trať'))
}
/** Click the export and give back the KML and its file name. */
const exportKml = async () => {
  await act(async () => { button('Exportovat KML')!.click() })
  await until(() => downloadKML.mock.calls.length > 0)
  return downloadKML.mock.calls[0] as [string, string]
}
const imported = async (kml: string) => {
  const result = await prepareRoute(new File([kml], 'x.kml'), DISCIPLINE_CONFIGS.rally)
  if (!result.ok) throw new Error(result.reason)
  return { ...result.route, geojson: null }
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  opfs = new MemoryDirectory()
  uninstall = installOpfs(async () => opfs)
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} })
  vi.stubGlobal('alert', alerted)
  window.history.replaceState(null, '', '/?competitionId=comp-1&discipline=rally')
  window.localStorage.clear()
  markTourSeen()
  for (const level of ['error', 'warn', 'log', 'info'] as const) vi.spyOn(console, level).mockImplementation(() => {})
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  uninstall()
  delete window.electronAPI
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  downloadKML.mockReset()
  alerted.mockReset()
})

describe('the KML export button (2026-12-29)', () => {
  it('exports a route that came as a GPX, with its photo and corridors', async () => {
    await opfs.putText(`${DIR}/session.json`, session({ markers: [PHOTO] }))
    await open()
    await choose(new File([fixture('gpx/course.gpx')], 'course.gpx'))
    const [kml] = await exportKml()
    expect(alerted).not.toHaveBeenCalled()
    expect(kml).toContain('TP 1 "Říčany" &amp; &lt;most&gt;')
    expect(kml).toContain('<value>track_photos</value>')
    expect(kml).toContain('<value>corridor</value>')
    expect(await imported(kml)).toEqual(await imported(fixture('gpx/course.gpx')))
  })

  it('is there for a map with a marker only, and not for an empty one', async () => {
    await open()
    expect(button('Exportovat KML')).toBeUndefined()
    await act(async () => root.unmount())
    root = createRoot(host)
    await opfs.putText(`${DIR}/session.json`, session({ markers: [PHOTO] }))
    await open()
    const [kml, name] = await exportKml()
    expect(name).toBe('corridors_export.kml')
    expect(kml).toContain('<name>TP 1</name>')
    expect(alerted).not.toHaveBeenCalled()
  })

  it('is there for a route whose corridors could not be built', async () => {
    const line = { type: 'Feature', properties: { name: 'Trať' }, geometry: { type: 'LineString', coordinates: [[14, 50], [14.2, 50.1]] } }
    await opfs.putText(`${DIR}/session.json`, session({ geojson: { type: 'FeatureCollection', features: [line] }, originalKmlFile: null }))
    await open()
    expect((await exportKml())[0]).toContain('14,50\n14.2,50.1')
  })

  it('exports from the map and says so when the stored original is lost', async () => {
    await open()
    await choose(new File([fixture('RED.kml')], 'RED.kml'))
    await until(() => button('Exportovat KML') !== undefined)
    const stored = JSON.parse((await opfs.text(`${DIR}/session.json`))!)
    await opfs.putText(`${DIR}/${stored.originalKmlFile}`, '{"text":')
    const [kml] = await exportKml()
    expect(await imported(kml)).toEqual(await imported(fixture('RED.kml')))
    await until(() => document.body.textContent!.includes('Původní soubor trati se nepodařilo přečíst'))
  })

  // A session from before 2.31.10 does not say whether its route had a KML.
  it.each([
    ['is damaged', '{"text":', true],
    ['is missing', null, true],
    ['never existed, the route was a GPX', '{"text":""}', false],
    ['is fine', JSON.stringify({ text: fixture('RED.kml') }), false],
  ])('warns for an older session only when the source is lost: it %s', async (_what, original, warns) => {
    const route = await prepareRoute(new File([fixture('RED.kml')], 'x.kml'), DISCIPLINE_CONFIGS.rally)
    if (!route.ok) throw new Error(route.reason)
    await opfs.putText(`${DIR}/session.json`, session(route.route))
    if (original !== null) await opfs.putText(`${DIR}/original-kml.json`, original)
    await open()
    expect(JSON.parse((await opfs.text(`${DIR}/session.json`))!)).not.toHaveProperty('originalKmlFile')
    await exportKml()
    await until(() => button('Exportovat KML')?.disabled === false)
    expect(document.body.textContent!.includes('Původní soubor trati se nepodařilo přečíst')).toBe(warns)
  })

  it('keeps the start of a stored route that an old export came from', async () => {
    const old = fixture('export-2.0.1/RED.kml')
    await opfs.putText(`${DIR}/original-kml.json`, JSON.stringify({ text: old }))
    await opfs.putText(`${DIR}/session.json`, session({ geojson: parseTextToGeoJSON(old, 'x.kml') }))
    await open()
    const stored = async () => JSON.parse((await opfs.text(`${DIR}/session.json`))!)
    // Opening computes the route again and stores it.
    for (let i = 0; i < 500 && !(await stored()).exactPoints; i++) await wait(10)
    expect((await stored()).leftSegments.features).toHaveLength(6)
    expect((await stored()).exactPoints.features[0].properties.name).toBe('SP')
    const [kml] = await exportKml()
    expect(kml.match(/<name>SP<\/name>/g)).toHaveLength(1)
  })

  it('shows that it works, takes no second click and reports a failure in the chosen language', async () => {
    let fail!: (e: Error) => void
    const saveKml = vi.fn(() => new Promise((_ok, reject) => { fail = reject }))
    window.electronAPI = { saveKml } as unknown as typeof window.electronAPI
    // In Electron the session comes through its own storage; only the marker matters here.
    await opfs.putText(`${DIR}/session.json`, session({ markers: [PHOTO] }))
    await open()
    await act(async () => { button('Exportovat KML')!.click() })
    await until(() => saveKml.mock.calls.length > 0)
    const busy = button('Exportuji KML…')!
    expect(busy.disabled).toBe(true)
    expect(busy.querySelector('[role="progressbar"]')).not.toBeNull()
    await act(async () => { fail(new Error('ENOSPC')) })
    await until(() => button('Exportovat KML')?.disabled === false)
    expect(alerted).toHaveBeenCalledExactlyOnceWith('KML se nepodařilo uložit. Zkontrolujte volné místo na disku a zkuste to znovu.')
    expect(downloadKML).not.toHaveBeenCalled()
  })

  it('exports nothing from a tab that lost the competition while the original was read (2026-12-30)', async () => {
    await opfs.putText(`${DIR}/session.json`, session({ markers: [PHOTO] }))
    await open()
    vi.spyOn(competitionTab, 'getState').mockReturnValue({ phase: 'moved', reason: 'take-over', saved: true })
    await act(async () => { button('Exportovat KML')!.click() })
    await until(() => button('Exportovat KML')?.disabled === false)
    expect(downloadKML).not.toHaveBeenCalled()
    expect(alerted).not.toHaveBeenCalled()
  })

  it('says that photos of an earlier export in the route file are not loaded', async () => {
    await opfs.putText(`${DIR}/session.json`, session({ markers: [PHOTO] }))
    await open()
    await choose(new File([fixture('RED.kml')], 'RED.kml'))
    const [kml] = await exportKml()
    expect(host.querySelector('[data-testid="route-notice"]')).toBeNull()
    await choose(new File([kml], 'export.kml'))
    await until(() => host.querySelector('[data-testid="route-notice"]') !== null)
    expect(host.querySelector('[data-testid="route-notice"]')!.textContent)
      .toBe('Soubor export.kml obsahuje i fotky a znaky z dřívějšího exportu (1). Do trati nepatří a na mapu se nenačetly.')
    // The photo on the map stays where it was, once.
    const stored = JSON.parse((await opfs.text(`${DIR}/session.json`))!)
    expect(stored.markers).toHaveLength(1)
    expect(stored.exactPoints.features).toHaveLength(7)
  })
})
