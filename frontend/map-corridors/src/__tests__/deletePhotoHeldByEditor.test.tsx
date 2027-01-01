/**
 * STO-12, LPH-06 (2026-12-29): deleting a photo on the map destroyed its file even when
 * Photo Editor had it on a sheet. The sheet then had no picture and the PDF failed.
 *
 * The real App, session hook, translations and OPFS storage run on a file system in
 * memory; the map canvas and the photo list are replaced, their callbacks called here.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeBrowser, installLocks } from '../../../shared-storage/__tests__/support/fakeBrowser'
import { showUnsavedEdits } from '../../../shared-storage/src/unsavedEdits'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'
import type { PhotoListPanel } from '../components/PhotoListPanel'

type PanelProps = Parameters<typeof PhotoListPanel>[0]
const latest: { panel?: PanelProps } = {}

vi.mock('../map/MapProviderView', () => ({ MapProviderView: () => null }))
vi.mock('../components/PhotoListPanel', () => ({
  PhotoListPanel: (props: PanelProps) => { latest.panel = props; return null },
}))
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null }))
vi.mock('../config/mapProviders', () => ({
  getStyleForId: () => 'style', setProviderToken: () => {}, subscribeToProvider: () => () => {},
  getProviderSnapshot: () => 0, getMapboxAccessToken: () => '',
}))
vi.mock('../hooks/useMapStyle', () => ({ useMapStyle: () => ['mapbox-streets', () => {}, []] }))
vi.mock('../onboarding/mapCorridorsTour', () => ({
  startMapCorridorsTour: () => {}, markTourSeen: () => {}, scheduleAutoStartTour: () => () => {},
}))

import App from '../App'
import { I18nProvider } from '../contexts/I18nContext'
import cs from '../locales/cs.json'

configure({ asyncUtilTimeout: 5000 })
vi.setConfig({ testTimeout: 30_000 })

const COMP = 'competitions/comp-1'
const MAP_SESSION = `${COMP}/corridors/session.json`
const EDITOR_SESSION = `${COMP}/session.json`
const texts = cs.photo.deleteConfirm

let opfs: MemoryDirectory
let uninstall: () => void

const marker = (id: string) => ({ id, photoId: id, lng: 14, lat: 50, name: `${id}.jpg`, flag: 'pick-track' })
const sheets = (set1: string[] = [], set2: string[] = []) => ({
  set1: { title: '', photos: set1.map(id => ({ id })) }, set2: { title: '', photos: set2.map(id => ({ id })) },
})
/** Store the editor's session. */
const editorHas = (parts: object) =>
  opfs.putText(EDITOR_SESSION, JSON.stringify({ id: 's', mode: 'track', sets: sheets(), ...parts }))
const fileOf = (id: string) => opfs.text(`${COMP}/photos/${id}`)
const settle = (ms = 30) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })

/** Open the map and ask to delete pm-1; returns the question once it is answerable. */
async function askToDelete() {
  render(<StrictMode><I18nProvider><App /></I18nProvider></StrictMode>)
  await waitFor(() => expect(latest.panel?.markers.map(m => m.photoId)).toEqual(['pm-1', 'pm-2']))
  await act(async () => { latest.panel!.onPhotoDelete('pm-1') })
  const dialog = await screen.findByRole('dialog')
  await waitFor(() => expect(within(dialog).getByRole('button', { name: texts.confirm })).toBeEnabled())
  return dialog
}
/** Confirm it and wait until the photo is gone from the stored map. */
async function confirm(dialog: HTMLElement) {
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: texts.confirm })) })
  await waitFor(async () => {
    const { markers } = JSON.parse((await opfs.text(MAP_SESSION))!) as { markers: { photoId: string }[] }
    expect(markers.map(m => m.photoId)).toEqual(['pm-2'])
  })
  await settle()
}

beforeEach(async () => {
  delete latest.panel
  opfs = new MemoryDirectory()
  uninstall = installOpfs(async () => opfs)
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} })
  window.history.replaceState(null, '', '/?competitionId=comp-1&discipline=rally')
  for (const level of ['error', 'warn', 'log', 'info'] as const) vi.spyOn(console, level).mockImplementation(() => {})
  await opfs.putText(MAP_SESSION, JSON.stringify({
    id: 'corridors-comp-1', version: 5, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets', discipline: 'rally',
    use1NmAfterSp: false, geojson: null, leftSegments: null, rightSegments: null, gates: null, points: null, exactPoints: null,
    markers: [marker('pm-1'), marker('pm-2')], groundMarkers: [], noGpsPhotos: [], noGpsTrayOpen: true,
  }))
  for (const id of ['pm-1', 'pm-2']) await opfs.putText(`${COMP}/photos/${id}`, 'JPEG')
})
afterEach(() => {
  cleanup()
  uninstall()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('STO-12, LPH-06 2026-12-29: a photo deleted on the map that Photo Editor still has', () => {
  it.each([
    ['on the sheet on screen', { sets: sheets(['pm-1']) }, texts.onSheet],
    ['on the second sheet of the other mode', { setsTurning: sheets([], ['pm-1']) }, texts.onSheet],
    ['in Candidates', { candidates: { photos: [{ id: 'pm-1' }] } }, texts.inCandidates],
    ['in Candidates, put there from a sheet', { candidates: { photos: [{ id: 'pm-1', keptOff: 'track' }] } }, texts.putAside],
    ['among the removed ones that can be returned', { removedMapPhotos: [{ id: 'pm-1' }] }, texts.removedInEditor],
    ['just removed there, which can be undone (2026-12-31)', { unusedPhotoFiles: ['pm-1'] }, texts.removedInEditor],
  ])('%s: the picture stays, and the question says what happens', async (_where, parts, text) => {
    await editorHas(parts)
    const dialog = await askToDelete()
    const said = dialog.textContent
    await confirm(dialog)
    expect(await fileOf('pm-1')).toBe('JPEG')
    expect(said).toContain(text)
  })

  it.each([
    ['is missing', null],
    ['is damaged', '{"id":'],
    ['is something else', '{"version":1}'],
  ])('the picture stays when the session of the editor %s', async (_why, stored) => {
    if (stored !== null) await opfs.putText(EDITOR_SESSION, stored)
    const dialog = await askToDelete()
    const said = dialog.textContent
    await confirm(dialog)
    expect(await fileOf('pm-1')).toBe('JPEG')
    expect(said).toContain(texts.editorUnknown)
  })

  it('the picture goes when the editor does not have the photo', async () => {
    await editorHas({ sets: sheets(['pm-2']) })
    const dialog = await askToDelete()
    for (const text of [texts.onSheet, texts.inCandidates, texts.removedInEditor, texts.editorUnknown]) {
      expect(dialog).not.toHaveTextContent(text)
    }
    await confirm(dialog)
    await waitFor(async () => expect(await fileOf('pm-1')).toBeNull())
    expect(await fileOf('pm-2')).toBe('JPEG')
  })

  it('2027-01-01: the editor cannot store what it has on screen: the picture stays', async () => {
    const browser = new FakeBrowser()
    const uninstallLocks = installLocks(browser.open('map'))
    const editor = browser.open('editor')
    try {
      // A full storage: the stored session does not know the photo on the sheet.
      await editorHas({})
      showUnsavedEdits('comp-1', editor.environment())
      const dialog = await askToDelete()
      const said = dialog.textContent
      await confirm(dialog)
      expect(said).toContain(texts.editorUnknown)
      expect(await fileOf('pm-1')).toBe('JPEG')
    } finally {
      uninstallLocks()
    }
  })

  it('once that editor is closed, a picture nobody needs goes again', async () => {
    const browser = new FakeBrowser()
    const uninstallLocks = installLocks(browser.open('map'))
    const editor = browser.open('editor')
    try {
      await editorHas({})
      showUnsavedEdits('comp-1', editor.environment())
      editor.close()
      await confirm(await askToDelete())
      await waitFor(async () => expect(await fileOf('pm-1')).toBeNull())
    } finally {
      uninstallLocks()
    }
  })

  it('the editor takes the photo between the question and the answer: the picture stays', async () => {
    await editorHas({})
    const dialog = await askToDelete()
    await editorHas({ sets: sheets(['pm-1']) })
    await confirm(dialog)
    expect(await fileOf('pm-1')).toBe('JPEG')
  })
})
