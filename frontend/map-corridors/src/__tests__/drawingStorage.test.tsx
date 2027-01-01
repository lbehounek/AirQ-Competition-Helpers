/**
 * The drawing of a course is stored with the competition, and no work of the user gets lost
 * or changed on the way: not his photos, not the course beside a damaged drawing, and not
 * the file of a competition nobody draws in.
 *
 * The real session hook runs over the real OPFS storage; only the file system of the browser
 * is in memory, failing the way a browser does.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  appendPoint, courseChecksum, drawingToGeojson, EMPTY_DRAWING, movePoint, settled, type CourseDrawing,
} from '@airq/shared-route-network'
import type { ComputedRoute, PhotoMarker } from '@airq/shared-route-core'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'
import {
  reverseRenames, useCorridorSessionOPFS, type CorridorSessionStore, type PhotoRenames, type RouteSnapshot,
} from '../hooks/useCorridorSessionOPFS'

const SESSION = 'competitions/comp-1/corridors/session.json'
const KML = '<kml>from a file</kml>'

const DRAWING = [[14, 50], [14.1, 50.1], [14.2, 50]].reduce<CourseDrawing>(
  (made, [lng, lat], i) => appendPoint(made, { id: `p${i}`, at: [lng, lat] }), EMPTY_DRAWING)
const DRAFT = movePoint(DRAWING, 'p1', [14.1, 50.2])
/** What the computation gives for a drawing, as far as the storage is concerned. */
const routeOf = (drawing: CourseDrawing): ComputedRoute => ({
  geojson: drawingToGeojson(settled(drawing)!, null).geojson,
  leftSegments: null, rightSegments: null, gates: { type: 'FeatureCollection', features: [] }, points: null, exactPoints: null,
})
const withChecksum = (drawing: CourseDrawing) => ({ ...drawing, course: courseChecksum(routeOf(drawing).geojson!) })

const FILE_COURSE = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'old' }, geometry: { type: 'LineString', coordinates: [[14, 50], [14.2, 50.2]] } }] }
const marker = (id: string, displayName?: string): PhotoMarker =>
  ({ id, photoId: id, lng: 14, lat: 50, name: `${id}.jpg`, flag: 'pick-turning', ...(displayName ? { displayName } : {}) })
const storedSession = () => ({
  id: 'corridors-comp-1', version: 5, createdAt: '2026-06-01T00:00:00.000Z', updatedAt: '2026-06-01T00:00:00.000Z',
  mapStyleId: 'mapbox-streets', discipline: 'rally', use1NmAfterSp: false, geojson: FILE_COURSE, leftSegments: null,
  rightSegments: null, gates: null, points: null, exactPoints: null, originalKmlFile: 'original-kml.json',
  markers: [marker('a', 'tp4'), marker('b', 'tp5')], groundMarkers: [],
  noGpsPhotos: [{ photoId: 'c', filename: 'c.jpg', displayName: 'tp6' }], noGpsTrayOpen: true, setBreakWaypointName: 'TP 4',
})

let opfs: MemoryDirectory
let uninstall: () => void
let refuseWrite: (name: string) => boolean
let held: Promise<void> | null
let api: CorridorSessionStore

/** The hook on a page of its own; `api` is what it gave with the last render. */
function Page() {
  const store = useCorridorSessionOPFS('comp-1')
  useLayoutEffect(() => { api = store })
  return null
}
const onDisk = async () => JSON.parse((await opfs.text(SESSION))!)
/** Close the page and open the competition again, as after a restart. */
async function reopen() {
  cleanup()
  render(<Page />)
  await waitFor(() => expect(api.session).not.toBeNull())
}
async function openWith(session: object) {
  await opfs.putText(SESSION, JSON.stringify(session))
  await reopen()
}
const names = (session: { markers: readonly PhotoMarker[]; noGpsPhotos: readonly { photoId: string; displayName?: string }[] }) =>
  Object.fromEntries([...session.markers, ...session.noGpsPhotos].map((p) => [p.photoId, p.displayName]))
const run = <T,>(what: () => Promise<T>): Promise<T> => act(what) as Promise<T>

beforeEach(async () => {
  opfs = new MemoryDirectory()
  uninstall = installOpfs(async () => opfs)
  refuseWrite = () => false
  held = null
  const original = MemoryDirectory.prototype.getFileHandle
  vi.spyOn(MemoryDirectory.prototype, 'getFileHandle').mockImplementation(async function (this: MemoryDirectory, name, options) {
    const handle = await original.call(this, name, options)
    const write = Object.getPrototypeOf(handle).createWritable as typeof handle.createWritable
    return Object.assign(handle, {
      createWritable: async () => {
        if (refuseWrite(name)) throw new DOMException('Quota exceeded', 'QuotaExceededError')
        if (name.startsWith('original-kml')) await held
        return write.call(handle)
      },
    })
  })
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} })
  for (const level of ['error', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {})
  await opfs.putText('competitions-index.json', JSON.stringify({ competitions: [{ id: 'comp-1' }], activeCompetitionId: 'comp-1', version: 1 }))
  await opfs.putText('competitions/comp-1/corridors/original-kml.json', JSON.stringify({ text: KML }))
})
afterEach(() => {
  cleanup()
  uninstall()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a competition nobody draws in', () => {
  it('opens and is stored exactly as before', async () => {
    await openWith(storedSession())
    expect(api.session).toEqual(storedSession())
    expect(api.draftIsOutdated).toBe(false)
    await run(() => api.setNoGpsTrayOpen(false))
    expect(await onDisk()).toEqual({ ...storedSession(), noGpsTrayOpen: false, version: 6, updatedAt: expect.any(String) })
  })

  it('a new one and an imported course have no field about drawing either', async () => {
    await reopen()
    expect(Object.keys(await onDisk()).filter((key) => key.startsWith('drawing'))).toEqual([])
    await run(() => api.commitRoute(routeOf(DRAWING), KML))
    expect(Object.keys(await onDisk()).filter((key) => key.startsWith('drawing'))).toEqual([])
  })
})

describe('the draft', () => {
  it('is stored beside the course and comes back', async () => {
    await openWith(storedSession())
    expect(await run(() => api.saveDrawingDraft(DRAFT))).toBe(true)
    expect(await onDisk()).toEqual({ ...storedSession(), drawingDraft: DRAFT, version: 6, updatedAt: expect.any(String) })
    await reopen()
    expect(api.session!.drawingDraft).toEqual(DRAFT)
    await run(() => api.saveDrawingDraft(null))
    expect(await onDisk()).not.toHaveProperty('drawingDraft')
  })

  it('an unchanged one is not written again, unless it could not be stored before', async () => {
    await openWith(storedSession())
    refuseWrite = (name) => name === 'session.json'
    expect(await run(() => api.saveDrawingDraft(DRAFT))).toBe(false)
    expect(await run(() => api.saveDrawingDraft(DRAFT))).toBe(false)
    refuseWrite = () => false
    expect(await run(() => api.saveDrawingDraft(DRAFT))).toBe(true)
    expect(await onDisk()).toMatchObject({ drawingDraft: DRAFT, version: 6 })
    await run(() => api.saveDrawingDraft(DRAFT))
    expect((await onDisk()).version).toBe(6)
  })

  it('a drawing that was only opened is not stored', async () => {
    await reopen()
    const before = await onDisk()
    expect(await run(() => api.saveDrawingDraft(EMPTY_DRAWING))).toBe(true)
    expect(await onDisk()).toEqual(before)
  })

  it('is kept and marked when the course has changed meanwhile', async () => {
    const drawn = { ...storedSession(), ...routeOf(DRAWING), drawing: withChecksum(DRAWING), drawingDraft: withChecksum(DRAWING) }
    await openWith(drawn)
    expect(api.draftIsOutdated).toBe(false)
    // An older app on the same folder replaces the course and keeps the fields it does not know.
    await openWith({ ...drawn, geojson: FILE_COURSE })
    expect(api.session!.drawing).toBeUndefined()
    expect(api.session!.drawingDraft).toEqual(withChecksum(DRAWING))
    expect(api.draftIsOutdated).toBe(true)
  })

  it('stays when a course from a file is loaded; only the drawing of the old course goes', async () => {
    await openWith({ ...storedSession(), ...routeOf(DRAWING), drawing: withChecksum(DRAWING), drawingDraft: DRAFT })
    await run(() => api.commitRoute({ ...routeOf(DRAWING), geojson: FILE_COURSE as ComputedRoute['geojson'] }, KML))
    expect(await onDisk()).toMatchObject({ geojson: FILE_COURSE, drawingDraft: DRAFT })
    expect(await onDisk()).not.toHaveProperty('drawing')
  })
})

it('a damaged drawing is dropped with a log, and everything else stays', async () => {
  await openWith({ ...storedSession(), drawing: { version: 1, points: 'none' }, drawingDraft: { ...DRAFT, legs: [] } })
  expect(api.session).toEqual(storedSession())
  expect(console.warn).toHaveBeenCalledTimes(2)
  // Opening alone writes nothing.
  expect(await onDisk()).toHaveProperty('drawingDraft')
})

describe('applying a drawing', () => {
  const renames: PhotoRenames = { a: { from: 'tp4', to: 'tp5' }, b: { from: 'tp5', to: 'tp6' }, c: { from: 'tp6', to: 'tp7' } }
  /** Without a draft beside it; those who have one say which. */
  const extras = { drawing: DRAWING, draft: { from: null as CourseDrawing | null, to: null }, split: { from: 'TP 4', to: 'TP 5' }, renames }

  it('stores course, drawing, split and names in one write', async () => {
    await openWith({ ...storedSession(), drawingDraft: DRAWING })
    const writes: unknown[] = []
    const write = api.storage!.writeJSON.bind(api.storage)
    vi.spyOn(api.storage!, 'writeJSON').mockImplementation(async (dir, name, data) => { writes.push([name, data]); return write(dir, name, data) })
    expect(await run(() => api.commitRoute(routeOf(DRAWING), null, { ...extras, draft: { from: api.session!.drawingDraft!, to: null } }))).toBe('saved')
    expect(writes).toHaveLength(1)
    const now = await onDisk()
    expect(now).toMatchObject({ geojson: routeOf(DRAWING).geojson, drawing: withChecksum(DRAWING), setBreakWaypointName: 'TP 5', originalKmlFile: null })
    expect(now).not.toHaveProperty('drawingDraft')
    expect(names(now)).toEqual({ a: 'tp5', b: 'tp6', c: 'tp7' })
    await reopen()
    expect(api.session!.drawing).toEqual(withChecksum(DRAWING))
  })

  it('or none of them, when that write fails', async () => {
    await openWith({ ...storedSession(), drawingDraft: DRAWING })
    const before = await onDisk()
    refuseWrite = (name) => name === 'session.json'
    expect(await run(() => api.commitRoute(routeOf(DRAWING), null, extras))).toBe('not-saved')
    expect(await onDisk()).toEqual(before)
    refuseWrite = () => false
    expect(await run(() => api.flushSession())).toBe(true)
    expect(await onDisk()).toMatchObject({ drawing: withChecksum(DRAWING), setBreakWaypointName: 'TP 5' })
  })

  it('changes nothing when the file of the course cannot be stored', async () => {
    await openWith(storedSession())
    refuseWrite = (name) => name.startsWith('original-kml')
    const onRenamed = vi.fn()
    expect(await run(() => api.commitRoute(routeOf(DRAWING), KML, { ...extras, onRenamed }))).toBe('rejected')
    expect(api.session).toEqual(storedSession())
    expect(onRenamed).not.toHaveBeenCalled()
  })

  it('works on the photos there are at that moment, not on those of the question', async () => {
    await openWith(storedSession())
    let release = () => {}
    held = new Promise((r) => { release = r })
    await act(async () => {
      // A course with a file, because storing that takes the time in which all this happens.
      const committing = api.commitRoute(routeOf(DRAWING), KML, extras)
      await new Promise((r) => setTimeout(r, 0))
      await api.commitImportedPhotos([marker('new', 'tp4')], [])
      await api.renamePhoto('a', 'kostel')
      await api.removePhoto('b')
      await api.setSetBreakWaypointName('TP 9')
      release()
      expect(await committing).toBe('saved')
    })
    expect(names(await onDisk())).toEqual({ a: 'kostel', new: 'tp4', c: 'tp7' })
    // Another start of set 2 was chosen meanwhile, so that one stays, too.
    expect(await onDisk()).toMatchObject({ drawing: withChecksum(DRAWING), setBreakWaypointName: 'TP 9' })
  })

  // Found by a review on 2026-12-31: a file dropped on the open drawing took these steps away.
  it('keeps the steps of a drawing made while the file is being stored', async () => {
    await openWith({ ...storedSession(), drawingDraft: DRAWING })
    let release = () => {}
    held = new Promise((r) => { release = r })
    await act(async () => {
      const committing = api.commitRoute(routeOf(DRAWING), KML, { draft: { from: api.session!.drawingDraft!, to: null } })
      await new Promise((r) => setTimeout(r, 0))
      await api.saveDrawingDraft(DRAFT)
      release()
      expect(await committing).toBe('saved')
    })
    expect((await onDisk()).drawingDraft).toEqual(DRAFT)
  })

  // 2026-12-31: new rules went through the file of the course, and one failed read lost it.
  it('stores new rules with the drawing alone', async () => {
    await openWith({ ...storedSession(), drawingDraft: DRAWING })
    const writes: string[] = []
    const write = api.storage!.writeJSON.bind(api.storage)
    vi.spyOn(api.storage!, 'writeJSON').mockImplementation(async (dir, name, data) => { writes.push(name); return write(dir, name, data) })
    expect(await run(() => api.saveDrawing(DRAWING, null))).toBe(true)
    expect(writes).toEqual(['session.json'])
    expect(await onDisk()).toEqual({
      ...storedSession(), drawing: { ...DRAWING, course: courseChecksum(FILE_COURSE as Parameters<typeof courseChecksum>[0]) }, version: 6, updatedAt: expect.any(String),
    })
  })
})

describe('going back to the course before', () => {
  /** Apply a drawing the way the app will: look first, then write. Gives what the way back needs. */
  async function apply(renames: PhotoRenames) {
    let snapshot: RouteSnapshot | null = null
    let applied: PhotoRenames = {}
    await run(async () => {
      snapshot = await api.getRouteSnapshot()
      await api.commitRoute(routeOf(DRAWING), null, { drawing: DRAWING, draft: { from: snapshot!.draft, to: null }, split: { from: 'TP 4', to: 'TP 5' }, renames, onRenamed: (done) => { applied = done } })
    })
    return { snapshot: snapshot!, applied }
  }
  const goBack = ({ snapshot, applied }: Awaited<ReturnType<typeof apply>>) => run(() => api.commitRoute(snapshot.route, snapshot.originalKml, {
    drawing: snapshot.drawing, draft: { from: api.session!.drawingDraft ?? null, to: snapshot.draft }, split: { from: 'TP 5', to: snapshot.setBreakWaypointName }, renames: reverseRenames(applied),
  }))

  it('gives back the course, its file, the draft, the split and the names', async () => {
    await openWith({ ...storedSession(), drawingDraft: DRAFT })
    const undo = await apply({ a: { from: 'tp4', to: 'tp5' }, b: { from: 'tp5', to: 'tp6' } })
    expect(undo.snapshot).toMatchObject({ originalKml: KML, originalKmlLost: false, drawing: null, draft: DRAFT, setBreakWaypointName: 'TP 4' })
    await goBack(undo)
    expect(await onDisk()).toEqual({
      ...storedSession(), drawingDraft: DRAFT, version: 7, updatedAt: expect.any(String),
      originalKmlFile: expect.any(String), // the other one of the two; the text in it is checked below
    })
    expect(await run(() => api.loadOriginalKml())).toEqual({ text: KML, expected: true })
  })

  it('gives back the drawing of the course before, and it is accepted after a restart', async () => {
    const other = movePoint(DRAWING, 'p2', [14.3, 50])
    await openWith({ ...storedSession(), ...routeOf(other), originalKmlFile: null, drawing: withChecksum(other) })
    await goBack(await apply({}))
    await reopen()
    expect(api.session!.drawing).toEqual(withChecksum(other))
    expect(api.session!.geojson).toEqual(routeOf(other).geojson)
  })

  it('gives back an empty map after the first course', async () => {
    await reopen()
    const empty = await onDisk()
    await goBack(await apply({}))
    expect(await onDisk()).toEqual({ ...empty, version: 3, updatedAt: expect.any(String) })
  })

  it('leaves alone what the user did with the photos and the split meanwhile', async () => {
    await openWith(storedSession())
    // He has renamed `a` himself while the question was open, so the change did not touch it.
    await run(() => api.renamePhoto('a', 'tp5'))
    const undo = await apply({ a: { from: 'tp4', to: 'tp5' }, b: { from: 'tp5', to: 'tp6' }, c: { from: 'tp6', to: 'tp7' } })
    await run(async () => {
      await api.commitImportedPhotos([marker('new', 'tp6')], [])
      await api.renamePhoto('c', 'rybník')
      await api.setSetBreakWaypointName('TP 2')
    })
    await goBack(undo)
    expect(names(await onDisk())).toEqual({ a: 'tp5', b: 'tp5', new: 'tp6', c: 'rybník' })
    expect(await onDisk()).toMatchObject({ geojson: FILE_COURSE, setBreakWaypointName: 'TP 2' })
  })

  // 2026-12-31: what was done while the file was being read was missing after going back.
  it('remembers also what was done while the file of the course was being read', async () => {
    await openWith({ ...storedSession(), drawingDraft: DRAWING })
    let release = () => {}
    const reading = new Promise<void>((r) => { release = r })
    const read = api.storage!.readJSONResult.bind(api.storage) as (...args: unknown[]) => Promise<never>
    vi.spyOn(api.storage!, 'readJSONResult').mockImplementation(async (...args: unknown[]) => { await reading; return read(...args) })
    await act(async () => {
      const looking = api.getRouteSnapshot()
      await api.saveDrawingDraft(DRAFT)
      await api.setSetBreakWaypointName('TP 2')
      release()
      expect(await looking).toMatchObject({ originalKml: KML, draft: DRAFT, setBreakWaypointName: 'TP 2' })
    })
  })

  it('says when the file of the course before cannot be read', async () => {
    await openWith(storedSession())
    await opfs.putText('competitions/comp-1/corridors/original-kml.json', '{"te')
    expect(await run(() => api.getRouteSnapshot())).toMatchObject({ originalKml: null, originalKmlLost: true })
  })
})
