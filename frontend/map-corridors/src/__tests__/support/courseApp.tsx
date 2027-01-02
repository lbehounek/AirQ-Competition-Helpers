// The real App over a competition stored in memory, for the tests of drawing and changing
// the course. Mocks of modules have to stay in the test files; everything else is here.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MemoryDirectory, installOpfs } from '../../../../shared-storage/__tests__/support/inMemoryOpfs'
import { corridorConfig, type ComputedRoute } from '@airq/shared-route-core'
import type { CourseVariants } from '@airq/shared-project-file/variants'
import { prepareRoute } from '../../routeImport/prepareRoute'
import type { CorridorsSession } from '../../hooks/useCorridorSessionOPFS'
import App from '../../App'
import { I18nProvider } from '../../contexts/I18nContext'

const COMPETITION = 'competitions/comp-1'
const SESSION = `${COMPETITION}/corridors/session.json`
const EDITOR = `${COMPETITION}/session.json`

let opfs: MemoryDirectory
let uninstall: () => void

/** Before each test: an empty disk, and the address of a competition. */
export function setUpDisk(discipline: 'rally' | 'precision' = 'rally'): void {
  opfs = new MemoryDirectory()
  uninstall = installOpfs(async () => opfs)
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} })
  localStorage.setItem('app-locale', 'cz')
  window.history.replaceState(null, '', `/?competitionId=comp-1&discipline=${discipline}`)
  for (const level of ['error', 'warn', 'log', 'info'] as const) vi.spyOn(console, level).mockImplementation(() => {})
}
export function tearDownDisk(): void {
  uninstall()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
}

/**
 * Run `before` each time the app asks for a file, to hold it for a while or to throw what a
 * browser throws then. `isWriting` says whether the file is going to be written.
 */
export function whenFileIsOpened(before: (name: string, isWriting: boolean) => unknown): void {
  const original = MemoryDirectory.prototype.getFileHandle
  vi.spyOn(MemoryDirectory.prototype, 'getFileHandle').mockImplementation(async function (this: MemoryDirectory, name, options) {
    // The storage reads with `create: false`; to write it first looks for the file, without options.
    await before(name, options?.create !== false)
    return original.call(this, name, options)
  })
}

const readJson = async (path: string) => JSON.parse((await opfs.text(path)) ?? 'null')
/** Any file, for what is stored outside of the competition of the tests. */
export const storedJson = readJson
export const storedSession = (): Promise<CorridorsSession> => readJson(SESSION)
/** The file of the variants; null before the first one is saved. */
export const storedVariantsFile = (): Promise<CourseVariants | null> => readJson(`${COMPETITION}/corridors/variants.json`)
export const storedText = () => opfs.text(SESSION)
export const storedPicks = async (): Promise<string[]> => ((await readJson(`${COMPETITION}/map-picks.json`))?.picks ?? []).map((p: { photoId: string }) => p.photoId)
/** The KML an export would be based on; null for a course without one. */
export const storedOriginal = async (): Promise<string | null> => {
  const { originalKmlFile } = await storedSession()
  return originalKmlFile ? (await readJson(`${COMPETITION}/corridors/${originalKmlFile}`)).text : null
}
export const editorText = () => opfs.text(EDITOR)
/** What Photo Editor has stored: the titles of the sheets, of both kinds. */
export const putEditor = (titles: [string, string]) => opfs.putText(EDITOR, JSON.stringify({
  id: 's', version: 3, mode: 'track',
  sets: { set1: { title: titles[0], photos: [] }, set2: { title: titles[1], photos: [] } },
  setsTrack: { set1: { title: 'TP 1 an old copy', photos: [] }, set2: { title: '', photos: [] } },
}))

export const fixture = (name: string) => readFileSync(join(import.meta.dirname, '../../../../shared-route-core/__tests__/fixtures', name), 'utf8')
export const kmlFile = (name: string, text = fixture(name)) => new File([text], name)

/** A photo on the map; by default one chosen for the track. */
export const photo = (id: string, lng: number, lat: number, more: object = {}) =>
  ({ id, photoId: id, lng, lat, name: `${id}.jpg`, flag: 'pick-track', ...more })

/** Store a competition as an import of this course would leave it. */
export async function putCompetition(kml: string | null, more: Partial<Record<keyof CorridorsSession, unknown>> = {}): Promise<ComputedRoute | null> {
  const read = kml === null ? null : await prepareRoute(new File([kml], 'course.kml'), corridorConfig('rally', false))
  if (read && !read.ok) throw read.error
  const none = { geojson: null, leftSegments: null, rightSegments: null, gates: null, points: null, exactPoints: null }
  await opfs.putText(SESSION, JSON.stringify({
    id: 'corridors-comp-1', version: 5, createdAt: '', updatedAt: '', mapStyleId: 'esri-streets', discipline: 'rally',
    use1NmAfterSp: false, ...(read?.route ?? none), markers: [], groundMarkers: [], noGpsPhotos: [], noGpsTrayOpen: true,
    ...(kml !== null && { originalKmlFile: 'original-kml.json' }), ...more,
  }))
  if (kml !== null) await opfs.putText(`${COMPETITION}/corridors/original-kml.json`, JSON.stringify({ text: kml }))
  return read?.route ?? null
}

/** A moment for work in promises and timers. */
export const settle = (ms = 30) => act(async () => { await new Promise((done) => setTimeout(done, ms)) })
export const button = (name: string | RegExp) => screen.getByRole('button', { name })
export const click = async (name: string | RegExp) => { await act(async () => { fireEvent.click(button(name)) }) }

/** Open the map and wait until the competition is on it. */
export async function openApp(): Promise<void> {
  render(<I18nProvider><App /></I18nProvider>)
  // The language is read first, then the competition; only then the button can be pressed.
  await waitFor(() => { if (document.querySelector<HTMLButtonElement>('[data-tour="draw"]')?.disabled !== false) throw new Error('loading') })
  await settle()
}

/** Choose files as with the import button. Does not wait for the import, which may be asking. */
export async function choose(...files: File[]): Promise<void> {
  const input = document.querySelector('[data-testid="map-tools"] input[type="file"]') as HTMLInputElement
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  Object.defineProperty(input, 'value', { set: () => {}, get: () => '', configurable: true })
  await act(async () => { fireEvent.change(input) })
}

/** The lines of the open question. */
export const asked = async (): Promise<string[]> =>
  Array.from((await screen.findByTestId('course-changes')).children, (line) => line.textContent ?? '')
export const isAsking = () => screen.queryByTestId('course-changes') !== null
