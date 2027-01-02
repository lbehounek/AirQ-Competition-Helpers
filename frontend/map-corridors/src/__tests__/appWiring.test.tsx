/**
 * What App itself does between the stored session and the screen: the answer sheet
 * and its print, the printed map, the exported KML, the picks for the editor, the edits
 * of points and signs, a photo without GPS placed by hand, the large preview, the
 * comparison, dropped files and the rebuild after a change of the rules. Written on
 * 2026-12-30, before this logic left App.tsx, to show that the move changed nothing.
 *
 * The children are replaced with recorders of their props. The session is a small
 * working one: a setter changes it and App renders again, like with the real hook.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { MapProviderViewHandle } from '../map/MapProviderView'
import type { CorridorsSession } from '../hooks/useCorridorSessionOPFS'
import type { FeatureCollection, LineString } from 'geojson'
import type { MapPicksFile } from '@airq/shared-handoff'
import type { NoGpsPhoto, PhotoMarker } from '@airq/shared-route-core'
import { buildCourse, fixture, loadCourse } from '../../../shared-route-core/__tests__/support/courseMatcher'
import { at, BESIDE, crossing, line, ROUTE } from '../../../shared-route-core/__tests__/support/crossingCourse'
import { PrintCancelledError, PrintNetworkError } from '../utils/printWait'

type Props = Record<string, any>
const rec = vi.hoisted(() => ({
  map: {} as Record<string, any>, panel: {} as Record<string, any>, compare: {} as Record<string, any>,
  preview: {} as Record<string, any>,
  handle: { captureForPrint: vi.fn(), getCenter: vi.fn(), flyToPhotoMarker: vi.fn(), fillRoom: vi.fn() },
}))

vi.mock('../map/MapProviderView', async () => {
  const { useImperativeHandle } = await import('react')
  return {
    MapProviderView: (p: Props) => {
      rec.map = p
      useImperativeHandle(p.ref, () => rec.handle as unknown as MapProviderViewHandle)
      return <div data-testid="map-stub" />
    },
  }
})
vi.mock('../components/PhotoListPanel', () => ({ PhotoListPanel: (p: Props) => { rec.panel = p; return null } }))
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null, NO_GPS_PHOTO_DRAG_TYPE: 'x' }))
vi.mock('../components/PhotoCompareModal', () => ({ PhotoCompareModal: (p: Props) => { rec.compare = p; return null } }))
vi.mock('../components/PhotoPreviewModal', () => ({ PhotoPreviewModal: (p: Props) => { rec.preview = p; return null } }))
const i18n = vi.hoisted(() => ({
  t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key),
  locale: 'en', setLocale: () => {},
}))
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => i18n }))
vi.mock('../hooks/useMapStyle', () => ({ useMapStyle: () => ['mapbox-streets', () => {}, []] }))
vi.mock('../config/mapProviders', () => ({
  getStyleForId: () => 'mapbox://styles/mapbox/streets-v12',
  setProviderToken: () => {},
  subscribeToProvider: () => () => {},
  getProviderSnapshot: () => 0,
  getMapboxAccessToken: () => '',
}))
const imported = vi.hoisted(() => ({ photos: vi.fn() }))
vi.mock('../photoImport/importPhotosInChunks', () => ({ importPhotosInChunks: imported.photos }))

/** The stored session; `change` replaces a part of it and renders App again. */
const store = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  const self = {
    session: null as Record<string, any> | null,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    change: (part: Record<string, any>) => {
      self.session = { ...self.session, ...part }
      listeners.forEach(l => l())
    },
  }
  return self
})
const api = vi.hoisted(() => {
  /** A setter like in the real hook: a value, or a function of the current one. */
  const setter = (field: string) => vi.fn(async (next: unknown) => {
    const value = typeof next === 'function' ? next(store.session![field]) : next
    store.change({ [field]: value })
    return true
  })
  return {
    backendAvailable: true, storage: { writeJSON: vi.fn(async () => {}) }, photosDir: { path: '/photos' },
    // Null keeps the picks for the editor from being written; `openCompetition` sets it.
    competitionDir: null as { path: string } | null,
    setMapStyleId: setter('mapStyleId'), setSetBreakWaypointName: setter('setBreakWaypointName'),
    setMarkers: setter('markers'), setGroundMarkers: setter('groundMarkers'), setNoGpsTrayOpen: setter('noGpsTrayOpen'),
    setUse1NmAfterSp: setter('use1NmAfterSp'),
    setComputedData: vi.fn(async (route: Record<string, unknown>) => { store.change(route) }),
    getExistingContentHashes: () => new Set<string>(),
    commitImportedPhotos: vi.fn(async () => true), placeNoGpsPhoto: vi.fn(), removePhoto: vi.fn(), findInEditor: vi.fn(),
    renamePhoto: vi.fn(), commitRoute: vi.fn(async () => 'saved'), loadOriginalKml: vi.fn(),
    getRouteSnapshot: async () => store.session && {
      route: { ...store.session }, originalKml: null, originalKmlLost: false, drawing: null, draft: null,
      setBreakWaypointName: store.session.setBreakWaypointName ?? null,
    },
    isLoading: false, loadError: null, saveStatus: 'idle', saveFailed: false, retryLoad: vi.fn(),
    flushSession: vi.fn(async () => true), flushSessionOnUnload: vi.fn(), hasUnsavedSession: () => false,
    getLiveSession: () => store.session, closeIfDeleted: vi.fn(async () => {}),
  }
})
vi.mock('../hooks/useCorridorSessionOPFS', async () => {
  const { useSyncExternalStore } = await import('react')
  return { useCorridorSessionOPFS: () => ({ ...api, session: useSyncExternalStore(store.subscribe, () => store.session) }) }
})

import App from '../App'
import { _resetMapPicksWriterForTests } from '../handoff/mapPicksWriter'

const course = loadCourse(fixture('RED.kml'))
/** A vertex of the course a good way after its first turning point. */
const onTrack = course.waypoints[1].trackToNext!.at(-2)!
const photo = (id: string, more: Partial<PhotoMarker> = {}): PhotoMarker =>
  ({ id, photoId: id, name: `${id}.jpg`, lng: onTrack[0], lat: onTrack[1], ...more })
const session = (more: Partial<CorridorsSession> = {}) => ({
  id: 's', version: 1, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets',
  discipline: 'rally', use1NmAfterSp: false, ...course.route,
  markers: [], groundMarkers: [], noGpsPhotos: [], noGpsTrayOpen: true, ...more,
}) as unknown as CorridorsSession

/** Start App on a session. */
function open(more: Partial<CorridorsSession> = {}): void {
  store.session = session(more)
  render(<App />)
}
/** The same in the Windows app, with a competition called "Plzeň 2026" and `more` of its bridge. */
async function openCompetition(more: Partial<CorridorsSession>, bridge: object = {}): Promise<void> {
  window.history.replaceState({}, '', '/?competitionId=c1')
  window.electronAPI = {
    isElectron: true, navigateToApp: vi.fn(async () => {}), getConfig: async () => undefined,
    competitions: {
      list: async () => ({ competitions: [{ id: 'c1', name: 'Plzeň 2026' }] }), getWorkingDir: async () => null,
      rename: async () => {},
    },
    ...bridge,
  } as unknown as typeof window.electronAPI
  api.competitionDir = { path: '/competition' }
  open(more)
  // The name comes from the list, after the first render.
  await screen.findAllByText('Plzeň 2026')
}
const run = (action: () => unknown) => act(async () => { await action() })
const click = (name: string) => run(() => { fireEvent.click(screen.getByRole('button', { name })) })
const markers = () => rec.map.markers as PhotoMarker[]
const signs = () => rec.map.groundMarkerProps.groundMarkers as { id: string; type: string; lng: number }[]

beforeEach(() => {
  for (const level of ['error', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {})
  vi.spyOn(window, 'alert').mockImplementation(() => {})
  rec.handle.getCenter.mockReturnValue({ lng: 14.5, lat: 50.5 })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  document.querySelectorAll('iframe').forEach(f => f.remove())
  _resetMapPicksWriterForTests()
  api.competitionDir = null
  delete window.electronAPI
  window.history.replaceState({}, '', '/')
})

describe('the answer sheet', () => {
  it('has a line for each letter and each sign, with the distance from its turning point', async () => {
    open({
      markers: [photo('a', { label: 'A' }), photo('t', { label: 'B', flag: 'pick-turning' }), photo('far', { label: 'C', lng: 0, lat: 0 })],
      groundMarkers: [{ id: 'g', type: 'WANG', lng: onTrack[0], lat: onTrack[1] }],
    })
    await click('app.answerSheet')
    const lines = [...screen.getByRole('dialog').querySelectorAll('tr')].map(r => [...r.children].map(c => c.textContent))
    expect(lines).toHaveLength(1 + 20 + 1 + 1)
    const [, a, b, c, d] = lines
    const [distance, from] = [rec.map.markerDistanceNmById.a.toFixed(2), course.match([photo('a')]).a!.startName]
    expect(Number(distance)).toBeGreaterThan(1)
    expect(a).toEqual(['A', distance, from])
    expect(b).toEqual(['B', '', ''])
    expect(c).toEqual(['C', '', ''])
    expect(d).toEqual(['D', '', ''])
    expect(lines.slice(-2)).toEqual([['sheet.signs'], ['1.', distance, from]])
  })

  /** Replace the window of the print frame, which jsdom cannot print. */
  const printWith = (print: () => void) =>
    vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue({ focus: () => {}, print } as unknown as Window & typeof globalThis)

  it('is printed from a hidden frame with the table as it is on the screen', async () => {
    const print = vi.fn()
    printWith(print)
    open({ markers: [photo('a', { label: 'A' })] })
    await click('app.answerSheet')
    await click('sheet.print')
    const frame = document.querySelector('iframe')!
    expect(frame.getAttribute('aria-hidden')).toBe('true')
    expect(frame.srcdoc).toContain('<title>app.title - sheet.print</title>')
    expect(frame.srcdoc).toContain('@page { size: A4 portrait; margin: 12mm; }')
    expect(frame.srcdoc).toContain(screen.getByRole('dialog').querySelector('table')!.outerHTML)
    await waitFor(() => expect(print).toHaveBeenCalled())
    // The frame has to outlive the print dialog.
    expect(frame.isConnected).toBe(true)
    await waitFor(() => expect(frame.isConnected).toBe(false), { timeout: 5000 })
    expect(print).toHaveBeenCalledOnce()
  })

  it('says why it could not be printed', async () => {
    printWith(() => { throw new Error('No printer') })
    open()
    await click('app.answerSheet')
    await click('sheet.print')
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith('No printer'))
    await waitFor(() => expect(document.querySelector('iframe')).toBeNull(), { timeout: 5000 })
  })

  it('does not exist in precision', () => {
    open({ discipline: 'precision' })
    expect(screen.queryByRole('button', { name: 'app.answerSheet' })).toBeNull()
    expect(rec.map.availableLabels[0]).toBe('1')
  })
})

describe('the printed map', () => {
  it('is downloaded under the date, and its warnings are shown', async () => {
    rec.handle.captureForPrint.mockResolvedValue({ blob: new Blob(['png']), warnings: ['one', 'two'] })
    Object.assign(URL, { createObjectURL: () => 'blob:map', revokeObjectURL: vi.fn() })
    const names: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download) })
    open()
    await click('app.printMap')
    expect(names).toEqual([`map-print-${new Date().toISOString().slice(0, 10)}.png`])
    expect(window.alert).toHaveBeenCalledWith('app.printMap:\n\none\ntwo')
    // Not at once: a big picture needs a moment to start.
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:map'), { timeout: 5000 })
  })

  it('is named after the competition', async () => {
    rec.handle.captureForPrint.mockResolvedValue({ blob: new Blob(['png']), warnings: [] })
    const saveMapImage = vi.fn(async () => 'C:/map.png')
    await openCompetition({}, { saveMapImage })
    await click('app.printMap')
    await waitFor(() => expect(saveMapImage).toHaveBeenCalledOnce())
    expect(saveMapImage.mock.lastCall).toEqual([
      expect.any(Uint8Array), undefined, `map-print-plzen-2026-${new Date().toISOString().slice(0, 10)}.png`,
    ])
  })

  it('says that its base map is another one than on the screen (2026-12-30)', async () => {
    rec.handle.captureForPrint.mockResolvedValue({ blob: new Blob(['png']), warnings: [], isOtherMap: true })
    Object.assign(URL, { createObjectURL: () => 'blob:map', revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    open()
    await click('app.printMap')
    expect(await screen.findByText('app.printOtherMap')).toBeVisible()
  })

  it('shows that it is being prepared, and is not started twice (2026-12-31)', async () => {
    let finish = (_: unknown) => {}
    rec.handle.captureForPrint.mockClear().mockReturnValue(new Promise((resolve) => { finish = resolve }))
    Object.assign(URL, { createObjectURL: () => 'blob:map', revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    open()
    const button = screen.getByRole('button', { name: 'app.printMap' })
    // Both before anything is drawn again.
    act(() => { button.click(); button.click() })
    expect(await screen.findByRole('button', { name: 'app.printingMap' })).toBeDisabled()
    expect(rec.handle.captureForPrint).toHaveBeenCalledOnce()
    await act(async () => finish({ blob: new Blob(['png']), warnings: [], isOtherMap: false }))
    expect(screen.getByRole('button', { name: 'app.printMap' })).toBeEnabled()
  })

  it('says why it could not be made', async () => {
    rec.handle.captureForPrint.mockRejectedValue(new Error('No tiles'))
    open()
    await click('app.printMap')
    // In the words of the app; those of the error are English and only for the log. It is
    // the print of the course: it must not speak of a sheet (second review, 2027-01-02).
    expect(window.alert).toHaveBeenCalledWith('The map could not be prepared. Please try again.')
  })

  // Second review, 2027-01-02: the wiring of the cancel and of the print without some squares.
  it('shows its wait with a cancel, gives the print up by it, and says nothing of a failure then', async () => {
    rec.handle.captureForPrint.mockClear().mockImplementation((_page: unknown, how: { signal: AbortSignal }) => new Promise((_, reject) => {
      how.signal.addEventListener('abort', () => reject(new PrintCancelledError('given up')))
    }))
    open()
    const button = screen.getByRole('button', { name: 'app.printMap' })
    button.focus()
    act(() => button.click())
    expect(await screen.findByTestId('print-wait')).toHaveTextContent('Loading the base map for the print…')
    const [, how] = rec.handle.captureForPrint.mock.lastCall as [unknown, { signal: AbortSignal; acceptsMissing: boolean }]
    expect([how.signal.aborted, how.acceptsMissing]).toEqual([false, false])
    fireEvent.click(screen.getByRole('button', { name: 'Cancel the print' }))
    expect(how.signal.aborted).toBe(true)
    await waitFor(() => expect(screen.getByRole('button', { name: 'app.printMap' })).toBeEnabled())
    expect(window.alert).not.toHaveBeenCalled()
    // The keyboard is back on the button that began it, not on the page.
    await waitFor(() => expect(screen.getByRole('button', { name: 'app.printMap' })).toHaveFocus())
  })

  it('asks whether to print without the squares that did not come, and prints so only after a yes', async () => {
    Object.assign(URL, { createObjectURL: () => 'blob:map', revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const confirm = vi.fn<(question: string) => boolean>(() => false)
    vi.stubGlobal('confirm', confirm)
    rec.handle.captureForPrint.mockClear().mockRejectedValue(new PrintNetworkError('some missing', 3))
    open()
    await click('app.printMap')
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce())
    expect(confirm.mock.lastCall![0]).toMatch(/3 squares of the map will be blurred[\s\S]*Print anyway \(3 squares of the map will be blurred\)\?/)
    // No: nothing more happens.
    await waitFor(() => expect(screen.getByRole('button', { name: 'app.printMap' })).toBeEnabled())
    expect(rec.handle.captureForPrint).toHaveBeenCalledOnce()

    confirm.mockReturnValue(true)
    rec.handle.captureForPrint.mockRejectedValueOnce(new PrintNetworkError('some missing', 3)).mockResolvedValue({ blob: new Blob(['png']), warnings: [], isOtherMap: false, missing: 3 })
    await click('app.printMap')
    await waitFor(() => expect(rec.handle.captureForPrint).toHaveBeenCalledTimes(3))
    expect((rec.handle.captureForPrint.mock.lastCall as [unknown, { acceptsMissing: boolean }])[1].acceptsMissing).toBe(true)
    expect(await screen.findByText('Mind that a part of the base map is missing: 3 squares of the map will be blurred.')).toBeVisible()
    vi.unstubAllGlobals()
  })

  it('offers no print without squares when there is no network at all', async () => {
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    rec.handle.captureForPrint.mockClear().mockRejectedValue(new PrintNetworkError('nothing came'))
    open()
    await click('app.printMap')
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith('The base map did not load completely, so nothing was made. Check your internet connection and try again.'))
    expect(confirm).not.toHaveBeenCalled()
    expect(rec.handle.captureForPrint).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })
})

describe('the exported KML', () => {
  /** Coordinates of a line as they stand in a KML. */
  const written = (route: CorridorsSession['leftSegments']) => (route as FeatureCollection<LineString>).features
    .map(f => f.geometry.coordinates.map(c => c.join(',')).join('\n'))

  // The border on the right is in the stored route of precision too, on the track itself.
  it.each([['rally', true], ['precision', false]] as const)('has the corridor lines that %s has on the map', async (discipline, onTheRight) => {
    const { route } = loadCourse(fixture('RED.kml'), discipline)
    const saveKml = vi.fn<(kml: string) => Promise<string>>(async () => 'C:/course.kml')
    api.loadOriginalKml.mockResolvedValue({ text: null, expected: false })
    await openCompetition({ discipline, ...route }, { saveKml })
    await click('app.exportKml')
    await waitFor(() => expect(saveKml).toHaveBeenCalledOnce())
    const kml = saveKml.mock.lastCall![0].replace(/\s+/g, '\n')
    const [left, right] = [written(route.leftSegments), written(route.rightSegments)]
    expect(left.length).toBeGreaterThan(0)
    expect(left.filter(l => !kml.includes(l))).toEqual([])
    expect(right.map(l => kml.includes(l))).toEqual(right.map(() => onTheRight))
  })
})

describe('the picks for the editor', () => {
  /** The set of each pick, in every file written so far. */
  const writtenSets = () => (api.storage.writeJSON.mock.calls as unknown as [unknown, string, MapPicksFile][])
    .map(([, , file]) => file.picks.map(p => [p.photoId, p.set]))

  // The save on leaving builds the course again. With the rules of 5 NM the photo would
  // be of the last leg, which crosses the first one there.
  it.each([[true, 'SP', 'set1'], [false, 'TP 3', 'set2']] as const)(
    'on leaving, a photo 2 NM after SP goes to the leg of the answer sheet (from 1 NM: %s)', async (use1NmAfterSp, leg, set) => {
      const { route } = buildCourse(crossing([line(...ROUTE)]), 'rally', use1NmAfterSp)
      const [lng, lat] = at(BESIDE[0])
      await openCompetition({
        ...route, use1NmAfterSp, setBreakWaypointName: 'TP 3', markers: [photo('a', { flag: 'pick-track', lng, lat })],
      })
      expect(rec.panel.trackMatchById.a.startName).toBe(leg)
      await waitFor(() => expect(writtenSets()).toEqual([[['a', set]]]))
      api.storage.writeJSON.mockClear()
      await run(() => rec.panel.onSendToEditor())
      await waitFor(() => expect(window.electronAPI!.navigateToApp).toHaveBeenCalledWith('photo-helper', 'c1'))
      expect(writtenSets()).toEqual([[['a', set]]])
    })

  it('of the sample are written with their sets', async () => {
    const rename = vi.fn(async () => {})
    const [lng, lat] = at(BESIDE[0])
    const { route } = buildCourse(crossing([line(...ROUTE)]))
    await openCompetition({ ...route, setBreakWaypointName: 'TP 3', markers: [photo('a', { lng, lat })] }, {
      competitions: { list: async () => ({ competitions: [{ id: 'c1', name: 'Plzeň 2026' }] }), getWorkingDir: async () => null, rename },
      sample: {
        manifest: async () => ({ available: true, files: [{ name: 'a.jpg', type: 'image/jpeg' }] }),
        readFile: async () => btoa('x'), isPending: async () => false,
      },
    })
    imported.photos.mockResolvedValue({ ok: [], failed: [], duplicates: [], notSaved: 0 })
    await screen.findByRole('button', { name: 'app.loadSample' })
    // The empty list from the start is out of the way, so what follows is the sample's.
    await waitFor(() => expect(writtenSets()).toEqual([[]]))
    api.storage.writeJSON.mockClear()
    await click('app.loadSample')
    // Renamed as its last step, after the picks were stored.
    await waitFor(() => expect(rename).toHaveBeenCalledOnce())
    expect(markers()[0].flag).toBe('pick-track')
    expect(writtenSets().at(-1)).toEqual([['a', 'set2']])
  })

  // 2026-12-30: the sets were those of the route the sample had just replaced.
  it('of a sample with a route of its own are written with the sets of that route', async () => {
    const rename = vi.fn(async () => {})
    const { route } = buildCourse(crossing([line(...ROUTE)]))
    await openCompetition({ ...route, setBreakWaypointName: 'TP 1', markers: [photo('a')] }, {
      competitions: { list: async () => ({ competitions: [{ id: 'c1', name: 'Plzeň 2026' }] }), getWorkingDir: async () => null, rename },
      sample: {
        manifest: async () => ({ available: true, files: [{ name: 'RED.kml', type: '' }, { name: 'a.jpg', type: 'image/jpeg' }] }),
        readFile: async (name: string) => (name === 'RED.kml' ? readFileSync(fixture('RED.kml'), 'base64') : btoa('x')),
        isPending: async () => false,
      },
    })
    imported.photos.mockResolvedValue({ ok: [], failed: [], duplicates: [], notSaved: 0 })
    api.commitRoute.mockImplementationOnce(async (...[next]: unknown[]) => {
      store.change(next as Record<string, unknown>)
      return 'saved'
    })
    await screen.findByRole('button', { name: 'app.loadSample' })
    await waitFor(() => expect(writtenSets()).toEqual([[]]))
    api.storage.writeJSON.mockClear()
    await click('app.loadSample')
    // There is a course already, and a photo that would go to another leg.
    fireEvent.click(await screen.findByRole('button', { name: 'course.question.file.confirm' }))
    await waitFor(() => expect(rename).toHaveBeenCalledOnce())
    // The photo lies on TP 1 of the new route, which the answer sheet counts to the leg from SP.
    expect(course.match([photo('a')]).a!.startName).toBe('SP')
    expect(writtenSets().at(-1)).toEqual([['a', 'set1']])
  })
})

// 2027-01-01: "no" to the question about the course ended with "the sample could not be loaded".
describe('the sample is refused when it asks about the course that is there', () => {
  const clearPending = vi.fn(async () => {}), rename = vi.fn(async () => {})
  const withSample = async (isPending: boolean) => {
    const { route } = buildCourse(crossing([line(...ROUTE)]))
    await openCompetition({ ...route, setBreakWaypointName: 'TP 1', markers: [photo('a')] }, {
      competitions: { list: async () => ({ competitions: [{ id: 'c1', name: 'Plzeň 2026' }] }), getWorkingDir: async () => null, rename },
      sample: {
        manifest: async () => ({ available: true, files: [{ name: 'RED.kml', type: '' }, { name: 'b.jpg', type: 'image/jpeg' }] }),
        readFile: async (name: string) => (name === 'RED.kml' ? readFileSync(fixture('RED.kml'), 'base64') : btoa('x')),
        isPending: async () => isPending, clearPending,
      },
    })
  }
  const refuse = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'course.question.file.cancel' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'course.question.file.cancel' })).toBeNull())
  }
  const nothingHappened = () => {
    expect(screen.queryByText('app.loadSampleFailed')).toBeNull()
    expect(imported.photos).not.toHaveBeenCalled()
    expect(api.commitRoute).not.toHaveBeenCalled()
    expect(rename).not.toHaveBeenCalled()
    expect(markers()[0].flag).toBeUndefined()
  }
  beforeEach(() => { clearPending.mockClear(); rename.mockClear(); imported.photos.mockClear(); api.commitRoute.mockClear() })

  it('by its button: nothing is loaded and nothing has failed', async () => {
    await withSample(false)
    await screen.findByRole('button', { name: 'app.loadSample' })
    await click('app.loadSample')
    await refuse()
    nothingHappened()
  })

  it('by itself: it does not ask again at the next opening', async () => {
    await withSample(true)
    await refuse()
    await waitFor(() => expect(clearPending).toHaveBeenCalledExactlyOnceWith('c1'))
    nothingHappened()
  })
})

describe('the course on the map', () => {
  const layers = () => (rec.map.geojsonOverlays as { id: string; data: unknown }[]).map(o => o.id)

  it.each([
    ['rally', ['uploaded-geojson', 'left-segments', 'right-segments', 'gates', 'waypoints', 'exact-points']],
    ['precision', ['uploaded-geojson', 'left-segments', 'gates', 'waypoints', 'exact-points']],
  ] as const)('is drawn for %s', async (discipline, expected) => {
    open({ discipline })
    await run(() => {})
    expect(layers()).toEqual(expected)
    // How they are drawn; the data is that of the session.
    expect(rec.map.geojsonOverlays.map(({ data: _data, ...look }: Props) => look)).toMatchSnapshot()
  })

  it('is built again after a change of the first mile, and says what to check', async () => {
    open()
    await run(() => {})
    const before = api.setComputedData.mock.calls.length
    await run(() => { fireEvent.click(screen.getByRole('checkbox')) })
    expect(api.setUse1NmAfterSp).toHaveBeenCalledWith(true)
    expect(api.setComputedData).toHaveBeenCalledTimes(before + 1)
    const [route] = api.setComputedData.mock.lastCall as unknown as [CorridorsSession]
    expect(route.leftSegments).not.toEqual(course.route.leftSegments)
  })

  it('stays without corridors when they cannot be built, and that is said until it is closed', async () => {
    open({ geojson: { type: 'FeatureCollection', features: null } as unknown as CorridorsSession['geojson'] })
    await run(() => {})
    expect(api.setComputedData).toHaveBeenLastCalledWith(expect.objectContaining({ gates: null, leftSegments: null, exactPoints: null }))
    const warning = screen.getByTestId('course-warnings')
    expect(warning.textContent).toContain('courseWarning.failed')
    fireEvent.click(warning.querySelector('button')!)
    expect(screen.queryByTestId('course-warnings')).toBeNull()
  })

  it('shows where set 2 starts, not in precision', () => {
    const at = course.waypoints[3]
    open({ setBreakWaypointName: at.name })
    expect(rec.map.setBreakWaypointCoord).toEqual(at.coord)
    expect(rec.panel.setBreakWaypointName).toBe(at.name)
    cleanup()
    open({ setBreakWaypointName: at.name, discipline: 'precision' })
    expect(rec.map.setBreakWaypointCoord).toBeNull()
    expect(rec.panel.setBreakWaypointName).toBeNull()
    expect(rec.panel.onSetBreakChange).toBeUndefined()
  })
})

describe('points and signs on the map', () => {
  it('a point is added, moved, named, lettered and deleted', async () => {
    open()
    await run(() => rec.map.onMarkerAdd(14, 50))
    const [{ id }] = markers()
    expect(id).toMatch(/^pm-/)
    expect(markers()).toEqual([{ id, lng: 14, lat: 50, name: '' }])
    expect(rec.map.activeMarkerId).toBe(id)
    await run(() => rec.map.onMarkerDragEnd(id, 15, 51))
    await run(() => rec.map.onMarkerNameChange(id, 'x'.repeat(40)))
    await run(() => rec.map.onMarkerLabelChange(id, 'C'))
    expect(markers()[0]).toMatchObject({ lng: 15, lat: 51, name: 'x'.repeat(30), label: 'C', labelUpdatedAt: expect.any(String) })
    expect(rec.map.usedLabels).toEqual(['C'])
    await run(() => rec.map.onMarkerLabelClear(id))
    expect(markers()[0].label).toBeUndefined()
    await run(() => rec.map.onMarkerDelete(id))
    expect(markers()).toEqual([])
    expect(rec.map.activeMarkerId).toBeNull()
  })

  it('a sign is added, moved, changed and deleted', async () => {
    open()
    const props = () => rec.map.groundMarkerProps
    await run(() => props().onGroundMarkerAdd(14, 50))
    const [{ id }] = signs()
    expect(id).toMatch(/^gm-/)
    expect(signs()).toEqual([{ id, lng: 14, lat: 50, type: 'LETTER_A' }])
    expect(props().activeGroundMarkerId).toBe(id)
    await run(() => props().onGroundMarkerDragEnd(id, 15, 51))
    await run(() => props().onGroundMarkerTypeChange(id, 'HOOK'))
    expect(signs()).toEqual([{ id, lng: 15, lat: 51, type: 'HOOK' }])
    await run(() => props().onGroundMarkerDelete(id))
    expect(signs()).toEqual([])
    expect(props().activeGroundMarkerId).toBeNull()
  })

  it.each([
    ['onPhotoIncludeTrack', 'pick-track'], ['onPhotoIncludeTurning', 'pick-turning'], ['onPhotoReject', 'reject'], ['onPhotoSkip', undefined],
  ])('%s gives a photo its category', async (action, flag) => {
    open({ markers: [photo('a', { flag: 'reject' }), photo('b')] })
    await run(() => rec.map[action]('a'))
    expect(markers().map(m => m.flag)).toEqual([flag, undefined])
  })
})

describe('a photo without GPS', () => {
  const [one, two]: NoGpsPhoto[] = [{ photoId: 'n1', filename: 'one.jpg', displayName: 'TP 1' }, { photoId: 'n2', filename: 'two.jpg' }]
  const pin = () => rec.map.provisionalPlacement

  it('gets a pin in the middle of the map, which stays where the user moved it', async () => {
    open({ noGpsPhotos: [one, two] })
    await run(() => rec.panel.onNoGpsPhotoClick('n1'))
    expect(pin()).toEqual({ photoId: 'n1', filename: 'TP 1', lng: 14.5, lat: 50.5 })
    await run(() => rec.map.onProvisionalDrag(15, 51))
    await run(() => rec.panel.onNoGpsPhotoClick('n1'))
    expect(pin()).toMatchObject({ lng: 15, lat: 51 })
    await run(() => rec.panel.onNoGpsPhotoClick('n2'))
    expect(pin()).toEqual({ photoId: 'n2', filename: 'two.jpg', lng: 14.5, lat: 50.5 })
    await run(() => rec.map.onProvisionalCancel())
    expect(pin()).toBeNull()
  })

  it('is placed with its category', async () => {
    api.placeNoGpsPhoto.mockResolvedValue(true)
    open({ noGpsPhotos: [one] })
    await run(() => rec.panel.onNoGpsPhotoClick('n1'))
    await run(() => rec.map.onProvisionalCommit('pick-track'))
    expect(api.placeNoGpsPhoto).toHaveBeenCalledWith('n1', 14.5, 50.5, 'pick-track')
    expect(pin()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('that could not be placed is reported, from the pin and from the tray', async () => {
    api.placeNoGpsPhoto.mockResolvedValue(false)
    open({ noGpsPhotos: [one] })
    await run(() => rec.panel.onNoGpsPhotoClick('n1'))
    await run(() => rec.map.onProvisionalCommit(null))
    expect(screen.getByRole('alert').textContent).toContain('photo.tray.placeFailed')
    api.placeNoGpsPhoto.mockRejectedValue(new Error('Disk full'))
    await run(() => rec.map.onNoGpsPhotoPlaced('n1', 1, 2))
    expect(screen.getByRole('alert').textContent).toContain('Disk full')
  })

  it('loses its pin when it leaves the list another way', async () => {
    open({ noGpsPhotos: [one, two] })
    await run(() => rec.panel.onNoGpsPhotoClick('n1'))
    await run(() => store.change({ noGpsPhotos: [two] }))
    expect(pin()).toBeNull()
  })
})

describe('the large preview and the comparison', () => {
  it('names the photo as it is called now, and closes when the photo is gone', async () => {
    const taken = { lng: 14, lat: 50, timestamp: '2026-05-01T10:00:00Z' }
    open({ markers: [photo('a', { displayName: 'TP 1', capturedAt: taken })], noGpsPhotos: [{ photoId: 'n', filename: 'n.jpg' }] })
    await run(() => rec.panel.onPreviewPhoto('a'))
    expect(rec.preview).toMatchObject({ open: true, photoId: 'a', filename: 'TP 1', originalFilename: 'a.jpg', timestamp: taken.timestamp })
    await run(() => rec.panel.onPreviewPhoto('n'))
    expect(rec.preview).toMatchObject({ open: true, photoId: 'n', filename: 'n.jpg', originalFilename: 'n.jpg', timestamp: undefined })
    await run(() => store.change({ noGpsPhotos: [] }))
    expect(rec.preview).toMatchObject({ open: false, photoId: null })
  })

  it('needs two photos, and rejects those that lost', async () => {
    const [a, b] = [photo('a', { label: 'A' }), photo('b')]
    open({ markers: [a, b] })
    await run(() => rec.panel.onCompareVariants([a]))
    expect(rec.compare.open).toBe(false)
    await run(() => rec.panel.onCompareVariants([a, b]))
    expect(rec.compare).toMatchObject({ open: true, markers: [a, b] })
    await run(() => rec.compare.onResolve('b', ['a']))
    expect(markers().map(m => [m.id, m.flag, m.label])).toEqual([['a', 'reject', undefined], ['b', 'pick-track', 'A']])
  })
})

describe('dropped files', () => {
  const area = () => screen.getByTestId('map-stub').parentElement!
  const [route, image, other] = ['course.KML', 'a.jpg', 'notes.txt'].map(name => new File(['x'], name))
  const importResult = { ok: [], failed: [], duplicates: [], notSaved: 0 }

  it.each([
    ['items', { items: [route, image, other].map(f => ({ kind: 'file', getAsFile: () => f })).concat({ kind: 'string' } as never) }],
    ['files', { files: [route, image, other] }],
  ])('go to the route and to the photos by their name (%s)', async (_from, transfer) => {
    imported.photos.mockResolvedValue(importResult)
    open()
    fireEvent.dragOver(area(), { dataTransfer: { types: ['Files'] } })
    expect(screen.getByText('app.dropHint')).toBeTruthy()
    await run(() => { fireEvent.drop(area(), { dataTransfer: { types: ['Files'], ...transfer } }) })
    expect(screen.queryByText('app.dropHint')).toBeNull()
    await waitFor(() => expect(imported.photos).toHaveBeenCalledOnce())
    expect(imported.photos.mock.lastCall![2]).toEqual([image, other])
    expect((await screen.findByTestId('route-notice')).textContent).toContain('route.failed.damaged {"name":"course.KML"}')
  })

  it('of the map itself are left to the map', () => {
    open()
    fireEvent.dragOver(area(), { dataTransfer: { types: ['Files', 'application/x-photo-marker'] } })
    expect(screen.queryByText('app.dropHint')).toBeNull()
  })

  it('leave when the pointer leaves', () => {
    open()
    fireEvent.dragOver(area(), { dataTransfer: { types: ['Files'] } })
    fireEvent.dragLeave(area())
    expect(screen.queryByText('app.dropHint')).toBeNull()
  })
})
