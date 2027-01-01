/**
 * The map sheet is stored with the competition (2027-01-01): in its session, beside the
 * course and the photos, and nothing else changes when it is laid, moved or removed.
 *
 * The real session hook runs over the real OPFS storage; only the file system of the browser
 * is in memory.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryDirectory, installOpfs } from '../../../../shared-storage/__tests__/support/inMemoryOpfs'
import { useCorridorSessionOPFS, type CorridorSessionStore } from '../../hooks/useCorridorSessionOPFS'
import { SLANY_SHEET } from './support/slany'

const SESSION = 'competitions/comp-1/corridors/session.json'
/** A competition as a version of the app from before the sheet stored it. */
const storedSession = () => ({
  id: 'corridors-comp-1', version: 5, createdAt: '2026-06-01T00:00:00.000Z', updatedAt: '2026-06-01T00:00:00.000Z',
  mapStyleId: 'mapbox-streets', discipline: 'rally', use1NmAfterSp: false,
  geojson: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'old' }, geometry: { type: 'LineString', coordinates: [[14, 50], [14.2, 50.2]] } }] },
  leftSegments: null, rightSegments: null, gates: null, points: null, exactPoints: null, originalKmlFile: null,
  markers: [{ id: 'a', photoId: 'a', lng: 14, lat: 50, name: 'a.jpg', flag: 'pick-turning' }], groundMarkers: [],
  noGpsPhotos: [], noGpsTrayOpen: true, setBreakWaypointName: 'TP 4',
})

let opfs: MemoryDirectory
let uninstall: () => void
let api: CorridorSessionStore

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
const run = <T,>(what: () => Promise<T>): Promise<T> => act(what) as Promise<T>

beforeEach(async () => {
  opfs = new MemoryDirectory()
  uninstall = installOpfs(async () => opfs)
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} })
  for (const level of ['error', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {})
  await opfs.putText('competitions-index.json', JSON.stringify({ competitions: [{ id: 'comp-1' }], activeCompetitionId: 'comp-1', version: 1 }))
})
afterEach(() => {
  cleanup()
  uninstall()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the map sheet of a competition', () => {
  it('a competition without one has no field about it, before and after another change', async () => {
    await openWith(storedSession())
    expect(api.session).not.toHaveProperty('mapSheet')
    await run(() => api.setNoGpsTrayOpen(false))
    expect(await onDisk()).toEqual({ ...storedSession(), noGpsTrayOpen: false, version: 6, updatedAt: expect.any(String) })
  })

  it('is stored beside everything else, which stays as it was, and comes back', async () => {
    await openWith(storedSession())
    expect(await run(() => api.saveMapSheet(SLANY_SHEET))).toBe(true)
    expect(await onDisk()).toEqual({ ...storedSession(), mapSheet: SLANY_SHEET, version: 6, updatedAt: expect.any(String) })
    await reopen()
    expect(api.session!.mapSheet).toEqual(SLANY_SHEET)
  })

  it('stays when something else of the competition changes', async () => {
    await openWith({ ...storedSession(), mapSheet: SLANY_SHEET })
    await run(() => api.setNoGpsTrayOpen(false))
    await run(() => api.saveDrawingDraft(null))
    expect((await onDisk()).mapSheet).toEqual(SLANY_SHEET)
  })

  it('an unchanged one is not written again', async () => {
    await openWith({ ...storedSession(), mapSheet: SLANY_SHEET })
    expect(await run(() => api.saveMapSheet({ ...SLANY_SHEET }))).toBe(true)
    expect((await onDisk()).version).toBe(5)
  })

  it('is removed without a trace', async () => {
    await openWith({ ...storedSession(), mapSheet: SLANY_SHEET })
    expect(await run(() => api.saveMapSheet(null))).toBe(true)
    expect(await onDisk()).toEqual({ ...storedSession(), version: 6, updatedAt: expect.any(String) })
  })

  it.each([
    ['a paper only a newer version knows', { ...SLANY_SHEET, paper: 'letter' }],
    ['a place that is none', { ...SLANY_SHEET, lat: 'north' }],
    ['something else entirely', 'A4'],
  ])('with %s the competition opens whole and without a sheet', async (_, mapSheet) => {
    await openWith({ ...storedSession(), mapSheet })
    expect(api.session).toEqual(storedSession())
  })

  it('a nonsense band is put right and the place of the sheet is kept', async () => {
    await openWith({ ...storedSession(), mapSheet: { ...SLANY_SHEET, marginNm: 400 } })
    expect(api.session!.mapSheet).toEqual({ ...SLANY_SHEET, marginNm: 10 })
  })
})
