/**
 * What App itself does between the stored session and the screen: the answer sheet
 * and its print, the printed map, the edits of points and signs, a photo without GPS
 * placed by hand, the large preview, the comparison, dropped files and the rebuild
 * after a change of the rules. Written on 2026-12-30, before this logic left App.tsx,
 * to show that the move changed nothing.
 *
 * The children are replaced with recorders of their props. The session is a small
 * working one: a setter changes it and App renders again, like with the real hook.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { MapProviderViewHandle } from '../map/MapProviderView'
import type { CorridorsSession } from '../hooks/useCorridorSessionOPFS'
import type { NoGpsPhoto, PhotoMarker } from '@airq/shared-route-core'
import { fixture, loadCourse } from '../../../shared-route-core/__tests__/support/courseMatcher'

type Props = Record<string, any>
const rec = vi.hoisted(() => ({
  map: {} as Record<string, any>, panel: {} as Record<string, any>, compare: {} as Record<string, any>,
  preview: {} as Record<string, any>,
  handle: { captureForPrint: vi.fn(), getCenter: vi.fn(), flyToPhotoMarker: vi.fn() },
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
    backendAvailable: true, storage: { writeJSON: vi.fn(async () => {}) }, photosDir: { path: '/photos' }, competitionDir: null,
    setMapStyleId: setter('mapStyleId'), setSetBreakWaypointName: setter('setBreakWaypointName'),
    setMarkers: setter('markers'), setGroundMarkers: setter('groundMarkers'), setNoGpsTrayOpen: setter('noGpsTrayOpen'),
    setUse1NmAfterSp: setter('use1NmAfterSp'),
    setComputedData: vi.fn(async (route: Record<string, unknown>) => { store.change(route) }),
    getExistingContentHashes: () => new Set<string>(),
    commitImportedPhotos: vi.fn(async () => true), placeNoGpsPhoto: vi.fn(), removePhoto: vi.fn(), findInEditor: vi.fn(),
    renamePhoto: vi.fn(), commitRoute: vi.fn(async () => 'saved'), loadOriginalKml: vi.fn(),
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

  it('says why it could not be made', async () => {
    rec.handle.captureForPrint.mockRejectedValue(new Error('No tiles'))
    open()
    await click('app.printMap')
    expect(window.alert).toHaveBeenCalledWith('No tiles')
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
    expect(warning.querySelectorAll('li')).toHaveLength(1)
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
