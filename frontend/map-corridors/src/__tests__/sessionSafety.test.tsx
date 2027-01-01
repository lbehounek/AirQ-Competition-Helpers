/**
 * Regression suite, 2026-12-23: the map must not lose the user's work, and must
 * say so when it could not store it.
 *
 * - STO-01, LMC-07, PAR-MC-06, SEC-02, ARC-01: an unreadable session.json was
 *   replaced by an empty one.
 * - LMC-N04, STO-N06, PAR-MC-07, UX-10: failed saves were never shown.
 * - PAR-MC-N11, UX-N04, LMC-16, STO-N08: a photo import claimed success, and a
 *   deletion removed the photo, although the session was not stored.
 * - LMC-08, PAR-MC-N02, UX-08, SEC-N04, LMC-N05, PAR-MC-N12: a damaged route file
 *   failed silently after replacing the stored original; extra files were ignored.
 * - STO-20, UX-N11, PAR-MC-19: leaving did not wait for the last save.
 * - Review of this very change, 2026-12-23: the photo selection for the editor
 *   (map-picks.json) went back to an older state when it was changed during that
 *   wait, and a failed write of it was neither shown nor retried.
 *
 * The real App, session hook, translations and OPFS storage run here. Replaced
 * are only the browser's file system (in memory, failing the way a browser does),
 * the map canvas and the photo panels, whose callbacks the tests call directly,
 * and the decoding of image files, which jsdom cannot do.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'
import type { MapProviderView } from '../map/MapProviderView'
import type { PhotoListPanel } from '../components/PhotoListPanel'
import type { CourseVariantsStore } from '../hooks/useCourseVariants'
import { addVariant, type VariantRefusal } from '../variants/variantEdits'
import type { VariantsSaveProblem } from '../variants/variantsFile'
import { EMPTY_DRAWING } from '@airq/shared-route-network'

type MapProps = Parameters<typeof MapProviderView>[0]
type PanelProps = Parameters<typeof PhotoListPanel>[0]
const latest: { map?: MapProps; panel?: PanelProps; variants?: CourseVariantsStore } = {}

vi.mock('../map/MapProviderView', () => ({
  MapProviderView: (props: MapProps) => { latest.map = props; return null },
}))
vi.mock('../components/PhotoListPanel', () => ({
  PhotoListPanel: (props: PanelProps) => { latest.panel = props; return null },
}))
// The real hook; the screen that will use it is not there yet, so the tests call it directly.
vi.mock('../hooks/useCourseVariants', async (original) => {
  const { useCourseVariants } = await original<typeof import('../hooks/useCourseVariants')>()
  return { useCourseVariants: (...args: Parameters<typeof useCourseVariants>) => (latest.variants = useCourseVariants(...args)) }
})
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null }))
vi.mock('../config/mapProviders', () => ({
  getStyleForId: () => 'style',
  setProviderToken: () => {},
  subscribeToProvider: () => () => {},
  getProviderSnapshot: () => 0,
  getMapboxAccessToken: () => '',
}))
vi.mock('../hooks/useMapStyle', () => ({ useMapStyle: () => ['mapbox-streets', () => {}, []] }))
vi.mock('../onboarding/mapCorridorsTour', () => ({
  startMapCorridorsTour: () => {}, markTourSeen: () => {}, scheduleAutoStartTour: () => () => {},
}))

/** Held back while set, to look at an import that is still running. */
let decodeGate: ((firstName: string) => Promise<void>) | null = null
vi.mock('../photoImport/importPhotoFiles', () => ({
  importPhotoFiles: async (files: File[], opts: { onProgress?: (done: number, total: number) => void }) => {
    await decodeGate?.(files[0].name)
    opts.onProgress?.(files.length, files.length)
    return {
      ok: files.filter((file) => !file.name.startsWith('bad')).map((file) => ({
        photoId: `pm-${file.name}`, file, thumbnail: new Blob(['thumb']), contentHash: `hash-${file.name}`,
        exif: { capturedAt: { lng: 14, lat: 50 } },
      })),
      failed: files.filter((file) => file.name.startsWith('bad')).map((file) => ({ filename: file.name, reason: 'corrupt' })),
    }
  },
}))

import { competitionTab } from '@airq/shared-storage'
import App from '../App'
import { createKmlExport } from '../kmlExport/createKmlExport'
import { I18nProvider } from '../contexts/I18nContext'
import cs from '../locales/cs.json'
import en from '../locales/en.json'

// Waits end on a condition; the limits only have to survive a loaded machine.
configure({ asyncUtilTimeout: 5000 })
vi.setConfig({ testTimeout: 30_000 })

const COMP = 'competitions/comp-1'
const SESSION = `${COMP}/corridors/session.json`
const OLD_KML = '<kml>old</kml>'

const route = (name: string) => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: { name }, geometry: { type: 'LineString', coordinates: [[14, 50], [14.2, 50.2]] } }],
})
const marker = (id: string) => ({ id, photoId: id, lng: 14, lat: 50, name: `${id}.jpg`, flag: 'pick-track' })
const storedSession = () => ({
  id: 'corridors-comp-1', version: 5, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets',
  discipline: 'rally', use1NmAfterSp: false, geojson: route('old'), leftSegments: null, rightSegments: null,
  gates: null, points: null, exactPoints: null, markers: [marker('pm-1')], groundMarkers: [], noGpsPhotos: [],
  noGpsTrayOpen: true,
})

/** A KML course of three legs, long enough for corridors. */
const kml = (name: string) => `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${name}</name>
  <Placemark><name>${name}</name><LineString><coordinates>14.0,50.0 14.3,50.0 14.6,50.2 14.9,50.2</coordinates></LineString></Placemark>
  <Placemark><name>SP</name><Point><coordinates>14.0,50.0</coordinates></Point></Placemark>
  <Placemark><name>TP1</name><Point><coordinates>14.3,50.0</coordinates></Point></Placemark>
  <Placemark><name>TP2</name><Point><coordinates>14.6,50.2</coordinates></Point></Placemark>
  <Placemark><name>FP</name><Point><coordinates>14.9,50.2</coordinates></Point></Placemark></Document></kml>`

let opfs: MemoryDirectory
let uninstall: () => void
let storageError: Error | null
/** Which files refuse to be written, as on a full disk. */
let refuseWrite: (name: string) => boolean
/** When set, a write of this file waits for the returned promise first. */
let holdWrite: ((name: string) => Promise<void> | undefined) | null
const goHome = vi.fn()
const navigateToApp = vi.fn()

const PICKS = `${COMP}/map-picks.json`
/** The photos the editor would open with. */
const storedPicks = async () => ((await readJson(PICKS))?.picks ?? []).map((p: { photoId: string }) => p.photoId)
/** Store a second photo next to pm-1, one that is not selected for the editor. */
const addUnselectedPhoto = () => opfs.putText(SESSION, JSON.stringify({
  ...storedSession(), markers: [marker('pm-1'), { ...marker('pm-2'), flag: undefined }],
}))

const readJson = async (path: string) => JSON.parse((await opfs.text(path)) ?? 'null')
/** The KML text an export after a reload would be based on. */
const storedOriginal = async () => {
  const file = (await readJson(SESSION)).originalKmlFile ?? 'original-kml.json'
  return (await readJson(`${COMP}/corridors/${file}`)).text
}
const corridorFiles = async () => {
  const comp = await (await opfs.getDirectoryHandle('competitions')).getDirectoryHandle('comp-1')
  return [...(await comp.getDirectoryHandle('corridors')).children.keys()]
}
/** Wait for a condition, but leave the verdict to the assertions that follow. */
const until = (condition: () => boolean) =>
  waitFor(() => expect(condition()).toBe(true)).catch(() => {})
/** For "nothing happened" checks and other fixed delays. */
const settle = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })

/** Open the competition; ready once it shows the stored markers or an error. */
async function openMap() {
  delete latest.map
  render(<StrictMode><I18nProvider><App /></I18nProvider></StrictMode>)
  await until(() => screen.queryByRole('dialog') !== null || (latest.map?.markers?.length ?? 0) > 0)
  await settle()
}
const markersAreLoaded = () =>
  waitFor(() => expect(latest.map!.markers!.map((m) => m.id)).toEqual(['pm-1']))
const saveFailedIsShown = async () =>
  expect(await screen.findByText(/Poslední změny se nepodařilo uložit/)).toBeInTheDocument()
const saveSucceeded = () =>
  waitFor(() => expect(screen.getByTestId('save-status')).toHaveTextContent('Uloženo'))
const button = (name: RegExp) => screen.getByRole('button', { name })
const click = async (name: RegExp) => { await act(async () => { fireEvent.click(button(name)) }) }
/**
 * Pick files the way the file dialog does and wait for the import, which ends by
 * resetting the input. Returns the spy of that reset.
 */
async function pick(...files: File[]) {
  const reset = await startPicking(...files)
  await until(() => reset.mock.calls.length > 0)
  await settle()
  return reset
}
async function startPicking(...files: File[]) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  const reset = vi.fn()
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  Object.defineProperty(input, 'value', { set: reset, get: () => '', configurable: true })
  await act(async () => { fireEvent.change(input) })
  return reset
}
const file = (name: string, text = 'x') => new File([text], name)
/**
 * Start importing a route and stop it while its original text is being stored; the map
 * does not have the new route yet. Returns what lets it finish.
 */
async function startRouteImport() {
  let release: (() => void) | null = null
  holdWrite = (name) => (name.startsWith('original-kml') ? new Promise((r) => { release = r }) : undefined)
  await startPicking(file('new.kml', kml('NEW')))
  await until(() => release !== null)
  return () => act(async () => { release!() })
}

beforeEach(async () => {
  opfs = new MemoryDirectory()
  storageError = null
  refuseWrite = () => false
  holdWrite = null
  decodeGate = null
  uninstall = installOpfs(async () => {
    if (storageError) throw storageError
    return opfs
  })
  const original = MemoryDirectory.prototype.getFileHandle
  vi.spyOn(MemoryDirectory.prototype, 'getFileHandle').mockImplementation(async function (this: MemoryDirectory, name, options) {
    const handle = await original.call(this, name, options)
    const write = Object.getPrototypeOf(handle).createWritable as typeof handle.createWritable
    return Object.assign(handle, {
      createWritable: async () => {
        const refused = refuseWrite(name)
        await holdWrite?.(name)
        if (refused) throw new DOMException('Quota exceeded', 'QuotaExceededError')
        return write.call(handle)
      },
    })
  })
  // The browser "has" writable storage; jsdom does not define the class.
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} })
  window.electronAPI = { goHome, navigateToApp } as unknown as typeof window.electronAPI
  window.history.replaceState(null, '', '/?competitionId=comp-1&discipline=rally')
  for (const level of ['error', 'warn', 'log', 'info'] as const) vi.spyOn(console, level).mockImplementation(() => {})
  await opfs.putText(SESSION, JSON.stringify(storedSession()))
  await opfs.putText(`${COMP}/corridors/original-kml.json`, JSON.stringify({ text: OLD_KML }))
  await opfs.putText(`${COMP}/photos/pm-1`, 'JPEG')
})

afterEach(() => {
  cleanup()
  uninstall()
  delete window.electronAPI
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  goHome.mockReset()
  navigateToApp.mockReset()
})

describe('an unreadable session.json (STO-01, LMC-07, PAR-MC-06, SEC-02, ARC-01)', () => {
  it.each([
    ['truncated', '{"id":"corridors-comp-1","markers":[{"id":"pm-'],
    ['empty', ''],
    ['not an object', 'null'],
  ])('is left untouched when it is %s, and opens after a repair', async (_kind, text) => {
    await opfs.putText(SESSION, text)
    await opfs.putText(`${COMP}/map-picks.json`, 'PICKS')
    await openMap()
    await settle(400) // longer than the debounce of map-picks.json

    expect(await opfs.text(SESSION)).toBe(text)
    expect(await opfs.text(`${COMP}/map-picks.json`)).toBe('PICKS')
    expect(screen.getByText('Uložená data mapy jsou poškozená')).toBeInTheDocument()

    await opfs.putText(SESSION, JSON.stringify(storedSession()))
    await click(/Zkusit znovu/)
    await markersAreLoaded()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('is left untouched when the file cannot be read, without an offer to start over', async () => {
    const handle = await opfs.putText(SESSION, JSON.stringify(storedSession()))
    handle.readError = new DOMException('Locked', 'NotReadableError')
    await openMap()

    expect(screen.getByText('Data soutěže se nepodařilo načíst')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /prázdnou mapou/ })).toBeNull()

    handle.readError = null
    expect((await readJson(SESSION)).markers).toHaveLength(1)
    await click(/Zkusit znovu/)
    await markersAreLoaded()
  })

  // 2026-12-31: for a moment it looked missing, and an empty map was written over it.
  it.each([['for a moment', 2], ['for good', Infinity]])('is not replaced while another tab swaps it %s', async (_how, swaps) => {
    const handle = await opfs.putText(SESSION, JSON.stringify(storedSession()))
    handle.swapsLeft = swaps
    await openMap()
    if (swaps === Infinity) {
      await screen.findByText('Data soutěže se nepodařilo načíst')
      handle.swapsLeft = 0
      expect((await readJson(SESSION)).markers).toHaveLength(1)
      await click(/Zkusit znovu/)
    }
    await markersAreLoaded()
    expect((await readJson(SESSION)).markers).toHaveLength(1)
  })

  it('reports a storage that does not open, instead of showing an empty map', async () => {
    storageError = new DOMException('Denied', 'SecurityError')
    await openMap()
    expect(screen.getByText('Data soutěže se nepodařilo načíst')).toBeInTheDocument()

    storageError = null
    await click(/Zkusit znovu/)
    await markersAreLoaded()
  })

  it('is replaced only on request, after a copy was stored', async () => {
    await opfs.putText(SESSION, '{"half')
    await openMap()
    await click(/Začít s prázdnou mapou/)
    expect(await opfs.text(SESSION), 'nothing may happen before the confirmation').toBe('{"half')
    await click(/Začít s prázdnou mapou/)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const copy = (await corridorFiles()).find((name) => name.startsWith('session.damaged-'))
    expect(await readJson(`${COMP}/corridors/${copy}`)).toBe('{"half')
    expect((await readJson(SESSION)).markers).toEqual([])

    // The KML of the damaged session is kept as well: with the copy, it is what
    // the old state could be repaired from.
    await pick(file('new.kml', kml('NEW')))
    expect(await storedOriginal()).toBe(kml('NEW'))
    expect((await readJson(`${COMP}/corridors/original-kml.json`)).text).toBe(OLD_KML)
  })

  it('stays when the copy cannot be stored', async () => {
    await opfs.putText(SESSION, '{"half')
    refuseWrite = (name) => name.startsWith('session.damaged-')
    await openMap()
    await click(/Začít s prázdnou mapou/)
    await click(/Začít s prázdnou mapou/)

    expect(await screen.findByText(/Kopii poškozeného souboru se nepodařilo uložit/)).toBeInTheDocument()
    expect(await opfs.text(SESSION)).toBe('{"half')
  })
})

describe('the first load (review, 2026-12-23)', () => {
  it('is shown, and a file dropped meanwhile does not blame the disk', async () => {
    // Hold back the first read of the session, as on a slow start.
    let release = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const handle = await opfs.putText(SESSION, JSON.stringify(storedSession()))
    const read = handle.getFile.bind(handle)
    handle.getFile = async () => { await gate; return read() }
    render(<StrictMode><I18nProvider><App /></I18nProvider></StrictMode>)
    await settle()

    expect.soft(screen.queryByTestId('session-loading')).toHaveTextContent('Načítám…')
    expect.soft(button(/Načíst KML nebo fotky/)).toBeDisabled()
    const dropped = file('early.kml', kml('EARLY'))
    const canvas = document.querySelector('.MuiContainer-root > div')!
    const dataTransfer = { types: ['Files'], files: [dropped] }
    await act(async () => {
      fireEvent.dragOver(canvas, { dataTransfer })
      // `false` = default prevented; otherwise the browser would open the file.
      expect(fireEvent.drop(canvas, { dataTransfer })).toBe(false)
    })
    await settle(100)
    expect(screen.queryByTestId('route-notice')).toBeNull()

    await act(async () => { release() })
    await markersAreLoaded()
    expect(screen.queryByTestId('session-loading')).toBeNull()
    expect((await readJson(SESSION)).geojson).toEqual(route('old'))

    // The very same drop works once the session is open.
    await act(async () => { fireEvent.drop(canvas, { dataTransfer }) })
    await waitFor(async () => expect(await storedOriginal()).toBe(kml('EARLY')))
  })
})

describe('save status (LMC-N04, STO-N06, PAR-MC-07, UX-10)', () => {
  it('shows a failed save until a retry has stored the edit', async () => {
    await openMap()
    refuseWrite = (name) => name === 'session.json'
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await saveFailedIsShown()
    expect(screen.getByTestId('save-status')).toHaveTextContent('Neuloženo')

    // Still failing: the message stays.
    await click(/Uložit znovu/)
    await settle()
    await saveFailedIsShown()

    refuseWrite = () => false
    await click(/Uložit znovu/)
    await saveSucceeded()
    expect((await readJson(SESSION)).markers).toHaveLength(2)
    expect(screen.queryByText(/Poslední změny se nepodařilo uložit/)).toBeNull()
    expect(screen.getByTestId('save-status')).toHaveTextContent('Uloženo')
  })

  it('puts the button of the "not saved" message below its text on a phone (review, 2026-12-23)', async () => {
    await openMap()
    refuseWrite = (name) => name === 'session.json'
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    const alert = await screen.findByTestId('save-failed')

    // jsdom has no layout and ignores the width in media queries, so this reads
    // the rules themselves: `min-width:0` is every width, phones included.
    const className = [...alert.classList].find((c) => /^css-/.test(c))!
    const phoneRules = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .filter((rule): rule is CSSMediaRule => 'media' in rule && /min-width:\s*0/.test((rule as CSSMediaRule).media.mediaText))
      .flatMap((rule) => [...rule.cssRules].map((inner) => inner.cssText))
      .filter((text) => text.includes(className))
      .join(' ')
    expect(phoneRules).toMatch(/flex-wrap:\s*wrap/)
    expect(phoneRules).toMatch(/\.MuiAlert-action[^}]*flex-basis:\s*100%/)
  })

  it('shows that a save is running for as long as the write takes', async () => {
    await openMap()
    let release = () => {}
    holdWrite = (name) => (name === 'session.json' ? new Promise((r) => { release = r }) : undefined)
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await settle()
    expect(screen.getByTestId('save-status')).toHaveTextContent('Ukládám…')
    await act(async () => { release() })
    await saveSucceeded()
  })
})

describe('the photo selection for the editor (review of STO-N06 / STO-20, 2026-12-23)', () => {
  beforeEach(async () => {
    await addUnselectedPhoto()
    await openMap()
    await waitFor(async () => expect(await storedPicks()).toEqual(['pm-1'])) // the write of every open
  })
  const isPicks = (name: string) => name === 'map-picks.json'

  it('is not reported as saved before a retry has stored it as well', async () => {
    refuseWrite = (name) => isPicks(name) || name === 'session.json'
    await act(async () => { latest.map!.onPhotoIncludeTrack!('pm-2') })
    await settle(400) // the debounced write of the selection fails too

    // Only the session can be stored now: that is not enough.
    refuseWrite = isPicks
    await click(/Uložit znovu/)
    await settle()
    expect(screen.queryByText('Změny jsou uložené.')).toBeNull()
    await saveFailedIsShown()

    refuseWrite = () => false
    await click(/Uložit znovu/)
    expect(await screen.findByText('Změny jsou uložené.')).toBeInTheDocument()
    expect(await storedPicks()).toEqual(['pm-1', 'pm-2'])
    expect(screen.getByTestId('save-status')).toHaveTextContent('Uloženo')
    expect(screen.queryByTestId('save-failed')).toBeNull()
  })

  it('is shown as not saved when only its own write fails, and the browser asks', async () => {
    refuseWrite = isPicks
    await act(async () => { latest.map!.onPhotoIncludeTrack!('pm-2') })
    await saveFailedIsShown()
    expect(screen.getByTestId('save-status')).toHaveTextContent('Neuloženo')
    const closing = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(closing)
    expect(closing.defaultPrevented).toBe(true)
  })

  it('is written once more on pagehide after a failed write', async () => {
    refuseWrite = isPicks
    await act(async () => { latest.map!.onPhotoIncludeTrack!('pm-2') })
    await settle(400)
    refuseWrite = () => false
    // The desktop menu shortcut: the editor opens without asking this page.
    await act(async () => { window.dispatchEvent(new Event('pagehide')) })
    await settle()
    expect(await storedPicks()).toEqual(['pm-1', 'pm-2'])
  })

  it.each([
    ['the session is being saved', 'session.json'],
    ['the selection itself is being saved', 'map-picks.json'],
  ])('keeps a photo selected while %s before leaving', async (_when, heldFile) => {
    let release = () => {}
    holdWrite = (name) => (name === heldFile ? new Promise((r) => { release = r }) : undefined)
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await click(/^Foto editor$/)
    await settle()
    expect(navigateToApp).not.toHaveBeenCalled()
    await act(async () => { latest.map!.onPhotoIncludeTrack!('pm-2') })

    // What the editor finds at the moment it opens, not some time later.
    let atOpening: Promise<string[]> | undefined
    navigateToApp.mockImplementation(() => { atOpening = storedPicks() })
    holdWrite = null
    await act(async () => { release() })
    await waitFor(() => expect(navigateToApp).toHaveBeenCalledTimes(1))
    expect(await atOpening).toEqual(['pm-1', 'pm-2'])
    expect((await readJson(SESSION)).markers.find((m: { id: string }) => m.id === 'pm-2').flag).toBe('pick-track')
  })
})

describe('photos and a session that cannot be stored (PAR-MC-N11, UX-N04, LMC-16, STO-N08)', () => {
  it('does not report an import as done', async () => {
    await openMap()
    refuseWrite = (name) => name === 'session.json'
    await pick(file('a.jpg'), file('b.jpg'))

    expect(screen.queryByText(/^Naimportov/)).toBeNull()
    expect(screen.getByText(/Fotky se nepodařilo uložit do soutěže \(počet: 2\)/)).toBeInTheDocument()

    refuseWrite = () => false
    await click(/Uložit znovu/)
    await saveSucceeded()
    expect((await readJson(SESSION)).markers).toHaveLength(3)
    expect(screen.getByText('Změny jsou uložené.')).toBeInTheDocument()
  })

  it('does not count the bundled sample as loaded, and does not import it in a loop', async () => {
    const clearPending = vi.fn(async () => {})
    const readFile = vi.fn(async (name: string) => btoa(name.endsWith('.kml') ? kml('SAMPLE') : 'x'))
    window.electronAPI = {
      goHome, navigateToApp,
      sample: {
        isPending: async () => true,
        clearPending,
        manifest: async () => ({ available: true, files: [{ name: 's.kml', type: '' }, { name: 's.jpg', type: 'image/jpeg' }] }),
        readFile,
      },
    } as unknown as typeof window.electronAPI
    refuseWrite = (name) => name === 'session.json'
    await openMap()
    await saveFailedIsShown()
    await settle(300)
    expect(clearPending).not.toHaveBeenCalled()
    expect(readFile).toHaveBeenCalledTimes(2)

    // The next open tries again.
    cleanup()
    refuseWrite = () => false
    await openMap()
    await waitFor(() => expect(clearPending).toHaveBeenCalledTimes(1))
    expect((await readJson(SESSION)).markers).toHaveLength(2)
  })

  it('records a large import as it goes, and 100 % means recorded', async () => {
    await openMap()
    let release = () => {}
    decodeGate = async (first) => { if (first !== 'p0.jpg') await new Promise<void>((r) => { release = r }) }
    await startPicking(...Array.from({ length: 25 }, (_, i) => file(`p${i}.jpg`)))

    // The app could be closed here: what has been imported is in the session.
    await waitFor(async () => expect((await readJson(SESSION)).markers).toHaveLength(1 + 20))

    let releaseSave = () => {}
    holdWrite = (name) => (name === 'session.json' ? new Promise((r) => { releaseSave = r }) : undefined)
    await act(async () => { release() })
    // The save of the last chunk is held back, so the import is not complete.
    await until(() => screen.queryByText('Importuji 24 z 25 fotek…') !== null)
    await settle()
    expect(screen.getByText('Importuji 24 z 25 fotek…')).toBeInTheDocument()
    await act(async () => { releaseSave() })
    await waitFor(() => expect(screen.getByText('25 fotek na mapě')).toBeInTheDocument())
    expect((await readJson(SESSION)).markers).toHaveLength(1 + 25)
  })

  it('counts only the photos that are really not stored (review, 2026-12-23)', async () => {
    await openMap()
    // 25 photos are recorded as 20 + 5; the disk fills up in between.
    decodeGate = async (first) => { if (first === 'p20.jpg') refuseWrite = (name) => name === 'session.json' }
    await pick(...Array.from({ length: 25 }, (_, i) => file(`p${i}.jpg`)))
    expect((await readJson(SESSION)).markers).toHaveLength(1 + 20)
    expect(screen.getByText(/Fotky se nepodařilo uložit do soutěže \(počet: 5\)/)).toBeInTheDocument()
  })

  it('keeps the photo file when its removal could not be stored', async () => {
    await openMap()
    refuseWrite = (name) => name === 'session.json'
    await act(async () => { latest.panel!.onPhotoDelete!('pm-1') })
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Smazat' })) })
    await settle(100)
    expect((await readJson(SESSION)).markers).toHaveLength(1)
    expect(await opfs.text(`${COMP}/photos/pm-1`)).toBe('JPEG')
  })
})

describe('route files (LMC-08, PAR-MC-N02, UX-08, SEC-N04, LMC-N05, PAR-MC-N12)', () => {
  const oldRouteIsIntact = async () => {
    expect(await storedOriginal()).toBe(OLD_KML)
    expect((await readJson(SESSION)).geojson).toEqual(route('old'))
  }

  it.each([
    ['damaged', 'broken.kml', '<kml><Document>', /broken\.kml je poškozený/],
    ['without a track', 'points.kml', kml('X').replace(/<LineString>.*<\/LineString>/s, ''), /points\.kml není žádná trať/],
    ['a damaged GPX', 'broken.gpx', '<gpx><trk>', /broken\.gpx je poškozený/],
  ])('%s: the current route stays and the user is told', async (_kind, name, text, message) => {
    await openMap()
    const reset = await pick(file(name, text))
    await oldRouteIsIntact()
    expect(screen.getByTestId('route-notice')).toHaveTextContent(message)
    // Otherwise the repaired file could not be picked again under the same name.
    expect(reset).toHaveBeenCalledWith('')
  })

  it('stores the original text and the route together', async () => {
    await openMap()
    // The text can be written, the session cannot.
    refuseWrite = (name) => name === 'session.json'
    await pick(file('new.kml', kml('NEW')))
    await oldRouteIsIntact()

    refuseWrite = () => false
    await click(/Uložit znovu/)
    await saveSucceeded()
    expect(await storedOriginal()).toBe(kml('NEW'))
    expect(JSON.stringify((await readJson(SESSION)).geojson)).toContain('NEW')

    // And back again: the next route must not overwrite the text in use either.
    refuseWrite = (name) => name === 'session.json'
    await pick(file('third.kml', kml('THIRD')))
    expect(await storedOriginal()).toBe(kml('NEW'))
  })

  it('keeps the current route when the original text cannot be stored', async () => {
    await openMap()
    refuseWrite = (name) => name.startsWith('original-kml')
    await pick(file('new.kml', kml('NEW')))
    await oldRouteIsIntact()
    expect(screen.getByTestId('route-notice')).toHaveTextContent(/new\.kml se nepodařilo uložit/)
  })

  // The map computes a new route once more as soon as it has it, with the right rules in
  // any case. But the warnings of the import are shown after the session is stored, so
  // wrong ones would replace those and stay.
  it.each([['rally', true], ['precision', false]])('builds a new route by the rules of %s', async (discipline, warned) => {
    window.history.replaceState(null, '', `/?competitionId=comp-1&discipline=${discipline}`)
    await openMap()
    // A real disk takes longer than the computing.
    holdWrite = (name) => (name === 'session.json' ? new Promise((r) => { setTimeout(r, 30) }) : undefined)
    // A first leg of 3 NM: too short for photos from 5 NM after SP, long enough for 0.5 NM.
    await pick(file('short.kml', kml('SHORT').replaceAll('14.3,50.0', '14.08,50.0')))
    expect(JSON.stringify((await readJson(SESSION)).geojson)).toContain('SHORT')
    // The points without a gate line are named in both.
    const notice = await screen.findByTestId('course-warnings')
    const details = within(notice).queryByRole('button', { name: 'Podrobnosti' })
    if (details) fireEvent.click(details)
    const warnings = notice.textContent!
    expect(warnings.includes('SP → TP1: úsek má jen')).toBe(warned)
  })

  it('names the files that were not used', async () => {
    await openMap()
    await pick(file('RED.kml', kml('RED')), file('BLUE.kml', kml('BLUE')))
    expect(await storedOriginal()).toBe(kml('RED'))
    expect(screen.getByTestId('route-notice')).toHaveTextContent(/Načetla se RED\.kml, ostatní soubory ne: BLUE\.kml/)
  })
})

describe('leaving the map (STO-20, UX-N11, PAR-MC-19)', () => {
  // The steps of the shared bar. The start page is named after the competition,
  // here by the neutral word, because this storage holds no list of competitions.
  const destinations = [
    ['the start page', /^Soutěž$/, goHome],
    ['the editor', /^Foto editor$/, navigateToApp],
  ] as const

  it.each(destinations)('waits for the last save before opening %s', async (_where, name, opened) => {
    await openMap()
    let release = () => {}
    holdWrite = (n) => (n === 'session.json' ? new Promise((r) => { release = r }) : undefined)
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    expect(latest.panel!.sending).toBe(false)
    await click(name)
    await settle()
    expect(opened).not.toHaveBeenCalled()
    // The wait is visible on the button in the photo panel and on the step in the bar.
    expect(latest.panel!.sending).toBe(true)
    expect(button(name).querySelector('[role="progressbar"]')).not.toBeNull()

    holdWrite = null
    await act(async () => { release() })
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
    expect((await readJson(SESSION)).markers).toHaveLength(2)
  })

  // 2026-12-30: the rest of a running import was lost without a question.
  it.each(destinations)('waits for a photo import still running before opening %s', async (_where, name, opened) => {
    await openMap()
    let decoded!: () => void
    decodeGate = () => new Promise((r) => { decoded = r })
    await startPicking(file('late.jpg'))
    await until(() => decoded !== undefined)
    await click(name)
    await settle(50)
    expect(opened).not.toHaveBeenCalled()
    expect(button(name).querySelector('[role="progressbar"]')).not.toBeNull()

    await act(async () => { decoded() })
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
    expect((await readJson(SESSION)).markers).toHaveLength(2)
  })

  // 2026-12-31: with the start page the map refused files for 15 s, saying that it was closing.
  it.each(destinations)('takes files again at once when it fails to open %s', async (_where, name, opened) => {
    await openMap()
    opened.mockRejectedValue(new Error('refused'))
    await click(name)
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
    await settle()
    await pick(file('new.kml', kml('NEW')))
    expect(JSON.stringify((await readJson(SESSION)).geojson)).toContain('NEW')
    expect(screen.queryByText(/protože se tato stránka právě zavírá/)).toBeNull()
  })

  it.each(destinations)('waits for a route import still running before opening %s (2026-12-30)', async (_where, name, opened) => {
    await openMap()
    const release = await startRouteImport()
    await click(name)
    await settle(50)
    expect(opened).not.toHaveBeenCalled()

    await release()
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
    expect(JSON.stringify((await readJson(SESSION)).geojson)).toContain('NEW')
  })

  // Review, 2026-12-31: the page waited, but opened the next one over the message.
  it.each(destinations)('stays when photos were refused meanwhile, and opens %s on the next click', async (_where, name, opened) => {
    await openMap()
    let decoded!: () => void
    decodeGate = () => new Promise((r) => { decoded = r })
    await startPicking(file('late.jpg'), file('bad.jpg'))
    await until(() => decoded !== undefined)
    await click(name)
    await act(async () => { decoded() })
    expect(await screen.findByText(/bad\.jpg/)).toBeInTheDocument()
    await waitFor(() => expect(latest.panel!.sending).toBe(false))
    expect(opened).not.toHaveBeenCalled()
    expect((await readJson(SESSION)).markers).toHaveLength(2)

    await click(name)
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
  })

  it.each(destinations)('stays when the route was refused meanwhile, and opens %s on the next click (2026-12-31)', async (_where, name, opened) => {
    await openMap()
    refuseWrite = (n) => n.startsWith('original-kml')
    const release = await startRouteImport()
    await click(name)
    await release()
    await waitFor(() => expect(screen.getByTestId('route-notice')).toHaveTextContent(/new\.kml se nepodařilo uložit/))
    await waitFor(() => expect(latest.panel!.sending).toBe(false))
    expect(opened).not.toHaveBeenCalled()

    await click(name)
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
  })

  it.each(destinations)('stays when the only photo was refused meanwhile, and opens %s on the next click (2026-12-31)', async (_where, name, opened) => {
    await openMap()
    let decoded!: () => void
    decodeGate = () => new Promise((r) => { decoded = r })
    await startPicking(file('bad.jpg'))
    await until(() => decoded !== undefined)
    await click(name)
    await act(async () => { decoded() })
    expect(await screen.findByText(/bad\.jpg/)).toBeInTheDocument()
    await waitFor(() => expect(latest.panel!.sending).toBe(false))
    expect(opened).not.toHaveBeenCalled()
    expect((await readJson(SESSION)).markers).toHaveLength(1)

    await click(name)
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
  })

  // The course is loaded, but the user has to read that the photos in its file were not.
  it.each(destinations)('stays when the pins of the file were ignored, and opens %s on the next click (2026-12-31)', async (_where, name, opened) => {
    await openMap()
    const { kml: withPins } = await createKmlExport({
      originalKml: kml('NEW'), route: route('NEW') as unknown as Parameters<typeof createKmlExport>[0]['route'], corridorLines: [],
      markers: [marker('pm-9')] as Parameters<typeof createKmlExport>[0]['markers'], groundMarkers: [], docName: 'NEW',
    })
    let release: (() => void) | null = null
    holdWrite = (n) => (n.startsWith('original-kml') ? new Promise((r) => { release = r }) : undefined)
    await startPicking(file('new.kml', withPins))
    await until(() => release !== null)
    await click(name)
    await act(async () => { release!() })
    await waitFor(() => expect(screen.getByTestId('route-notice')).toHaveTextContent(/fotky a znaky z dřívějšího exportu \(1\)/))
    await waitFor(() => expect(latest.panel!.sending).toBe(false))
    expect(opened).not.toHaveBeenCalled()
    expect(JSON.stringify((await readJson(SESSION)).geojson)).toContain('NEW')

    await click(name)
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
  })

  it('stays for the refused route also after a failed save has worked on the second try (2026-12-31)', async () => {
    await openMap()
    refuseWrite = (n) => n.startsWith('original-kml') || n === 'session.json'
    const release = await startRouteImport()
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await click(/^Foto editor$/)
    await release()
    const question = await screen.findByRole('dialog')
    refuseWrite = () => false
    await act(async () => { fireEvent.click(within(question).getByRole('button', { name: /Uložit znovu/ })) })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByTestId('route-notice')).toHaveTextContent(/new\.kml se nepodařilo uložit/)
    expect(navigateToApp).not.toHaveBeenCalled()

    await click(/^Foto editor$/)
    await waitFor(() => expect(navigateToApp).toHaveBeenCalledTimes(1))
  })

  it('does not stay for photos that leaving itself has saved (2026-12-31)', async () => {
    await openMap()
    let decoded!: () => void
    decodeGate = () => new Promise((r) => { decoded = r })
    await startPicking(file('late.jpg'))
    await until(() => decoded !== undefined)
    let refusals = 1
    refuseWrite = (n) => n === 'session.json' && refusals-- > 0
    await click(/^Foto editor$/)
    await act(async () => { decoded() })
    await waitFor(() => expect(navigateToApp).toHaveBeenCalledTimes(1))
    expect(refusals).toBeLessThan(1)
    expect((await readJson(SESSION)).markers).toHaveLength(2)
  })

  it('waits for a route dropped while it was waiting for photos (2026-12-31)', async () => {
    await openMap()
    let decoded!: () => void
    decodeGate = () => new Promise((r) => { decoded = r })
    await startPicking(file('late.jpg'))
    await until(() => decoded !== undefined)
    await click(/^Foto editor$/)
    await settle()
    const release = await startRouteImport()
    await act(async () => { decoded() })
    await settle(50)
    expect(navigateToApp).not.toHaveBeenCalled()

    await release()
    await waitFor(() => expect(navigateToApp).toHaveBeenCalledTimes(1))
    expect(JSON.stringify((await readJson(SESSION)).geojson)).toContain('NEW')
  })

  it.each(destinations)('asks when the last save failed before opening %s, and does not trap the user', async (_where, name, opened) => {
    await openMap()
    refuseWrite = (name) => name === 'session.json'
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await settle()
    await click(name)
    await settle()
    expect(opened).not.toHaveBeenCalled()
    expect(await screen.findByText('Změny se nepodařilo uložit')).toBeInTheDocument()

    await click(/Odejít bez uložení/)
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('writes the newest state on pagehide, even behind a save that hangs', async () => {
    // What the desktop menu shortcuts leave us: no question, just pagehide.
    await openMap()
    let first = true
    holdWrite = (name) => {
      if (name !== 'session.json' || !first) return undefined
      first = false
      return new Promise(() => {})
    }
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await act(async () => { latest.map!.onMarkerAdd!(16, 49) })
    await act(async () => { window.dispatchEvent(new Event('pagehide')) })
    await settle()
    expect((await readJson(SESSION)).markers).toHaveLength(3)
  })

  it('lets the browser ask before a tab with unsaved work is closed', async () => {
    await openMap()
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(closing()).toBe(false)
    refuseWrite = (name) => name === 'session.json'
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await settle()
    expect(closing()).toBe(true)

    // Not in the Windows app: it shows no question there and refuses to close the window.
    cleanup()
    window.electronAPI = { ...window.electronAPI, isElectron: true } as unknown as typeof window.electronAPI
    refuseWrite = () => false
    await openMap()
    refuseWrite = (name) => name === 'session.json'
    await act(async () => { latest.map!.onMarkerAdd!(16, 49) })
    await saveFailedIsShown()
    expect(closing()).toBe(false)
  })
})

describe('texts', () => {
  it('has every message in both languages', () => {
    const keys = (value: unknown, prefix = ''): string[] =>
      typeof value === 'object' && value !== null
        ? Object.entries(value).flatMap(([k, v]) => keys(v, `${prefix}.${k}`))
        : [prefix]
    // Czech has one more form of a word after a number (2 fotky, 5 fotek).
    expect(keys(cs).filter(key => !key.endsWith('.few')).sort()).toEqual(keys(en).sort())
  })
})

// 2027-01-01: variants of a course are in a file of their own. Whatever looks after the
// session has to look after them as well, or the last one saved is lost.
describe('variants of the course', () => {
  const VARIANTS = `${COMP}/corridors/variants.json`
  const storedNames = async () => ((await readJson(VARIANTS))?.variants ?? []).map((v: { name: string }) => v.name)
  /** What "save as a new variant" will do. */
  const addNamed = (name: string) => act(async () => {
    const change = latest.variants!.change((before) => addVariant(before, EMPTY_DRAWING, { name, fallback: 'X' }))
    expect(change.ok).toBe(true)
  })
  const refuseVariants = () => { refuseWrite = (name) => name === 'variants.json' }
  const handedOver = () => {
    const register = vi.spyOn(competitionTab, 'onHandOver')
    return () => register.mock.lastCall![0]()
  }

  it('one that was not stored is shown like any other edit, and "try again" stores it', async () => {
    await openMap()
    refuseVariants()
    await addNamed('A')
    // It says what is not stored; the work on the map is.
    expect(await screen.findByTestId('save-failed')).toHaveTextContent('Variantu se nepodařilo uložit')
    const closing = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(closing)
    expect(closing.defaultPrevented).toBe(true)

    refuseWrite = () => false
    await click(/Uložit znovu/)
    await saveSucceeded()
    expect(await storedNames()).toEqual(['A'])
  })

  it('another tab gets the competition only once they are stored', async () => {
    const handOver = handedOver()
    await openMap()
    refuseVariants()
    await addNamed('A')
    expect(await act(handOver)).toBe(false)
    refuseWrite = () => false
    expect(await act(handOver)).toBe(true)
    expect(await storedNames()).toEqual(['A'])
  })

  it('are written once more when the page is closed during a save', async () => {
    await openMap()
    let isFirst = true
    holdWrite = (name) => {
      if (name !== 'variants.json' || !isFirst) return undefined
      isFirst = false
      return new Promise(() => {})
    }
    await addNamed('A')
    await addNamed('B')
    await act(async () => { window.dispatchEvent(new Event('pagehide')) })
    await settle()
    expect(await storedNames()).toEqual(['A', 'B'])
  })

  it('a save of the map does not write them', async () => {
    const text = '{"version":1,"open":null,"variants":[]}   '
    await opfs.putText(VARIANTS, text)
    await openMap()
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await saveSucceeded()
    expect(await opfs.text(VARIANTS)).toBe(text)
  })

  it('have a text for everything that can go wrong', () => {
    const problems: Record<string, string[]> = {
      load: ['damaged', 'newer', 'unavailable', 'lost', 'unnamed'],
      refused: ['not-ready', 'too-many', 'too-large', 'unusable', 'missing'] satisfies Array<VariantRefusal | 'not-ready'>,
      save: ['no-space', 'failed'] satisfies VariantsSaveProblem[],
    }
    for (const [group, kinds] of Object.entries(problems)) {
      expect(Object.keys(cs.variants[group as 'save']).sort()).toEqual([...kinds].sort())
    }
  })
})

// STO-09, 2026-12-29: the same competition open in a second tab was overwritten.
// Before the second tab may continue, the first one has to save all it has.
describe('another tab takes the competition over (STO-09)', () => {
  /** What the app offers to do before it gives the competition up. */
  async function openAndGetHandOver() {
    let save: (() => Promise<boolean>) | null = null
    vi.spyOn(competitionTab, 'onHandOver').mockImplementation((next) => {
      save = next
      return () => {}
    })
    await openMap()
    return () => save!()
  }

  it('stores the last change and an import still running, then agrees', async () => {
    const handOver = await openAndGetHandOver()
    let decoded!: () => void
    decodeGate = () => new Promise((r) => { decoded = r })
    await startPicking(file('late.jpg'))
    await until(() => decoded !== undefined)

    let agreed: boolean | null = null
    await act(async () => {
      latest.map!.onMarkerAdd!(15, 49)
      void handOver().then((ok) => { agreed = ok })
    })
    await settle(50)
    expect(agreed, 'the import is still running').toBeNull()

    await act(async () => { decoded() })
    await until(() => agreed !== null)
    expect(agreed).toBe(true)
    const { markers } = await readJson(SESSION)
    expect(markers).toHaveLength(3)
    expect(markers.map((m: { id: string }) => m.id)).toContain('pm-late.jpg')
    expect(await storedPicks()).toEqual(['pm-1'])
  })

  it('waits for a route import still running (2026-12-30)', async () => {
    const handOver = await openAndGetHandOver()
    const release = await startRouteImport()
    let agreed: boolean | null = null
    await act(async () => { void handOver().then((ok) => { agreed = ok }) })
    await settle(50)
    expect(agreed, 'the import is still running').toBeNull()

    await release()
    await until(() => agreed !== null)
    expect(agreed).toBe(true)
    expect(JSON.stringify((await readJson(SESSION)).geojson)).toContain('NEW')
  })

  it('refuses when the last change cannot be stored', async () => {
    const handOver = await openAndGetHandOver()
    refuseWrite = (name) => name === 'session.json'
    let agreed: boolean | null = null
    await act(async () => {
      latest.map!.onMarkerAdd!(15, 49)
      agreed = await handOver()
    })
    expect(agreed).toBe(false)
  })
})

describe('saving the whole competition to a file (2026-12-29)', () => {
  const dialogText = () => document.querySelector('[data-project-dialog="save"]')?.textContent ?? ''
  const saveToFile = async () => {
    await click(/^Nabídka soutěže$/)
    await act(async () => { fireEvent.click(await screen.findByRole('menuitem', { name: 'Uložit soutěž do souboru' })) })
  }

  it('waits for the last change and an import still running', async () => {
    await openMap()
    let decoded!: () => void
    decodeGate = () => new Promise((r) => { decoded = r })
    await startPicking(file('late.jpg'))
    await until(() => decoded !== undefined)
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await saveToFile()
    await settle(50)
    expect(dialogText()).toContain('Dokončuji ukládání posledních změn…')

    await act(async () => { decoded() })
    await waitFor(() => expect(dialogText()).not.toContain('Dokončuji'))
    expect((await readJson(SESSION)).markers).toHaveLength(3)
  })

  it('waits for a route import still running (2026-12-30)', async () => {
    await openMap()
    const release = await startRouteImport()
    await saveToFile()
    await settle(50)
    expect(dialogText()).toContain('Dokončuji ukládání posledních změn…')

    await release()
    await waitFor(() => expect(dialogText()).not.toContain('Dokončuji'))
    expect(JSON.stringify((await readJson(SESSION)).geojson)).toContain('NEW')
  })

  it('makes no file when the last change cannot be stored', async () => {
    await openMap()
    refuseWrite = (name) => name === 'session.json'
    await act(async () => { latest.map!.onMarkerAdd!(15, 49) })
    await saveToFile()
    await waitFor(() => expect(dialogText()).toContain('Poslední změny se nepodařilo uložit'))
    expect(document.querySelector('[data-action="write"]')).toBeNull()
  })
})
