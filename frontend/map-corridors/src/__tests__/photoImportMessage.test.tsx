/**
 * LMC-17 (2026-12-29): the map lost the reason of a refused photo. A type it does not
 * know was counted as damage ("0 photos are damaged"), its warning was replaced by the
 * result of the import a moment later, a batch that came in partly gave no reason at
 * all, and a JPG with a nonstandard type was refused.
 *
 * The whole app runs on a storage double; only the map canvas and the decoding of
 * images, which jsdom cannot do, are replaced.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'
import editorCs from '../../../photo-helper/src/locales/cs.json'
import editorEn from '../../../photo-helper/src/locales/en.json'
import cs from '../locales/cs.json'
import en from '../locales/en.json'

vi.mock('../map/MapProviderView', () => ({ MapProviderView: () => <div data-testid="map" /> }))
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
vi.mock('../onboarding/mapCorridorsTour', () => ({
  startMapCorridorsTour: () => {}, markTourSeen: () => {}, scheduleAutoStartTour: () => () => {},
}))
vi.mock('../photoImport/generateThumb', () => ({
  generateThumb: async (file: File) => {
    if ((await file.text()).startsWith('ROZBITA')) throw new DOMException('cannot decode', 'InvalidStateError')
    return new Blob(['thumb'])
  },
}))

import App from '../App'
import { I18nProvider } from '../contexts/I18nContext'

configure({ asyncUtilTimeout: 10_000 })
vi.setConfig({ testTimeout: 60_000 })

const SESSION = 'competitions/comp-1/corridors/session.json'
let opfs: MemoryDirectory
let uninstall: () => void

const JPEG = new Uint8Array([0xff, 0xd8, 0xff])
const HEIC = '\0\0\0\x18ftypheic\0\0\0\0mif1'
const file = (name: string, type: string, start: string | Uint8Array<ArrayBuffer>) => new File([start, name], name, { type })

/** Choose files, wait for the message and return its text. */
async function importFiles(...files: File[]): Promise<string> {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  await act(async () => { fireEvent.change(input) })
  return (await screen.findByText(/Naimportov|Nepřidáno/)).textContent!
}
const storedNames = async () => {
  const session = JSON.parse((await opfs.text(SESSION)) ?? '{}')
  return [...(session.markers ?? []), ...(session.noGpsPhotos ?? [])].map((p: { filename?: string; name?: string }) => p.filename ?? p.name)
}

beforeEach(async () => {
  opfs = new MemoryDirectory()
  uninstall = installOpfs(async () => opfs)
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} })
  window.localStorage.setItem('app-locale', 'cz')
  window.history.replaceState(null, '', '/?competitionId=comp-1&discipline=rally')
  for (const level of ['error', 'warn', 'log', 'info'] as const) vi.spyOn(console, level).mockImplementation(() => {})
  await opfs.putText(SESSION, JSON.stringify({
    id: 'corridors-comp-1', version: 1, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets',
    discipline: 'rally', use1NmAfterSp: false, geojson: null, leftSegments: null, rightSegments: null,
    gates: null, points: null, exactPoints: null, markers: [], groundMarkers: [], noGpsPhotos: [], noGpsTrayOpen: true,
  }))
  render(<I18nProvider><App /></I18nProvider>)
  await screen.findByTestId('map')
  await waitFor(() => expect((document.querySelector('input[type="file"]') as HTMLInputElement).disabled).toBe(false))
})
afterEach(() => {
  cleanup()
  uninstall()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('LMC-17 (2026-12-29): the message of a photo import on the map', () => {
  it('imports the good files and names every other one with its reason', async () => {
    const text = await importFiles(
      file('dobra.jpg', 'image/jpeg', JPEG),
      file('IMG_2041.HEIC', '', HEIC),
      file('prejmenovana.jpg', 'image/jpeg', HEIC),
      file('stary_typ.jfif', 'image/pjpeg', JPEG),
      file('bez_typu', '', JPEG),
      file('poznamky.txt', 'text/plain', 'text'),
      file('poskozena.jpg', 'image/jpeg', 'ROZBITA'),
    )
    expect(text).toContain('Naimportováno 3 z 7.')
    expect(text).toContain('Nepřidáno: 4.')
    expect(text).toMatch(/Formát HEIC z iPhonu: (IMG_2041\.HEIC, prejmenovana\.jpg|prejmenovana\.jpg, IMG_2041\.HEIC)\. JPG získáte/)
    expect(text).toContain('Není to fotka JPG ani PNG, ani trasa KML nebo GPX: poznamky.txt.')
    expect(text).toContain('Poškozený soubor, obrázek nejde zobrazit: poskozena.jpg.')
    await waitFor(async () => expect((await storedNames()).sort()).toEqual(['bez_typu', 'dobra.jpg', 'stary_typ.jfif']))
  })

  it('a refused file alone is not called damaged', async () => {
    const text = await importFiles(file('poznamky.txt', 'text/plain', 'text'))
    expect(text).toContain('Nepřidáno: 1.')
    expect(text).toContain('poznamky.txt')
    expect(text).not.toMatch(/poškozen/i)
  })

  it('a long list is shortened with a count', async () => {
    const text = await importFiles(...Array.from({ length: 30 }, (_, i) => file(`IMG_${i}.HEIC`, '', HEIC)))
    expect(text).toContain('IMG_4.HEIC a další (25).')
    expect(text).not.toContain('IMG_5.HEIC')
  })

  it('says the same as the editor', () => {
    for (const [map, editor] of [[cs, editorCs], [en, editorEn]] as const) {
      const { reason, heicHint } = map.photo.import
      expect(heicHint).toBe(editor.importResult.heicHint)
      expect([reason.heic, reason.corrupt, reason.read])
        .toEqual([editor.importResult.reason.heic, editor.importResult.reason.damaged, editor.importResult.reason.unreadable])
    }
  })
})
