/**
 * The discipline the map starts with (2026-12-30). An address written before it was
 * changed on the start page, as in a bookmark or behind the Back button, won over the
 * list of competitions: the corridors were computed by the rules of the other
 * discipline and saved, and the editor got the wrong labels with "Send to editor".
 *
 * The real App and matcher run here; the session hook is a double, so that every
 * computed route that would be saved can be seen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { resetStorage } from '@airq/shared-storage'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'
import { fixture, readCourseFile, buildCourse } from '../../../shared-route-core/__tests__/support/courseMatcher'

const rec = vi.hoisted(() => ({ map: [] as Record<string, unknown>[] }))
vi.mock('../map/MapProviderView', () => ({
  MapProviderView: (p: Record<string, unknown>) => { rec.map.push(p); return null },
}))
vi.mock('../components/PhotoListPanel', () => ({ PhotoListPanel: () => null }))
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null, NO_GPS_PHOTO_DRAG_TYPE: 'x' }))
const i18n = vi.hoisted(() => ({ t: (k: string) => k, locale: 'en', setLocale: () => {} }))
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => i18n }))
vi.mock('../hooks/useMapStyle', () => ({ useMapStyle: () => ['mapbox-streets', vi.fn(), []] }))
vi.mock('../config/mapProviders', () => ({
  getStyleForId: () => 'style', setProviderToken: vi.fn(), subscribeToProvider: () => () => {},
  getProviderSnapshot: () => 0, getMapboxAccessToken: () => '',
}))
const state = vi.hoisted(() => ({ session: null as unknown }))
const setComputedData = vi.hoisted(() => vi.fn())
const setDiscipline = vi.hoisted(() => vi.fn(async () => true))
vi.mock('../hooks/useCorridorSessionOPFS', () => ({
  useCorridorSessionOPFS: () => ({
    session: state.session, getLiveSession: () => state.session, setComputedData, setDiscipline,
    backendAvailable: true, storage: null, photosDir: null, competitionDir: null,
    isLoading: false, loadError: null, saveStatus: 'idle', saveFailed: false,
    hasUnsavedSession: () => false, flushSession: async () => true, flushSessionOnUnload: () => {},
    closeIfDeleted: async () => {}, getExistingContentHashes: () => new Set<string>(),
  }),
}))

import { Boot } from '../Boot'

type Discipline = 'rally' | 'precision' | 'ul'
const geojson = readCourseFile(fixture('RF_RED.kml'))
/** What is computed and saved for a course flown as this discipline. */
const routeOf = (discipline: Discipline) => buildCourse(geojson, discipline).route
const INDEX = 'competitions-index.json'
const listWith = (discipline?: unknown, ulClass?: string) => JSON.stringify({
  version: 1, activeCompetitionId: 'c1',
  competitions: [{ id: 'c1', name: 'Závod', createdAt: '2026-12-01T00:00:00Z', lastModified: '2026-12-01T00:00:00Z', photoCount: 0, isActive: true, ...(discipline ? { discipline } : {}), ...(ulClass ? { ulClass } : {}) }],
})
const address = (discipline?: Discipline) =>
  window.history.replaceState(null, '', `/?competitionId=c1${discipline ? `&discipline=${discipline}` : ''}`)
const sessionOf = (discipline: Discipline) => ({
  id: 's', version: 1, createdAt: '', updatedAt: '', mapStyleId: 'mapbox-streets', discipline, geojson,
  markers: [], groundMarkers: [], noGpsPhotos: [], noGpsTrayOpen: false,
})

let opfs: MemoryDirectory
let uninstall: () => void
beforeEach(() => {
  resetStorage()
  opfs = new MemoryDirectory()
  uninstall = installOpfs(async () => opfs)
  rec.map.length = 0
  setComputedData.mockClear()
  setDiscipline.mockClear()
  state.session = sessionOf('rally')
  for (const level of ['warn', 'log', 'info'] as const) vi.spyOn(console, level).mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  uninstall()
  delete window.electronAPI
  resetStorage()
  window.history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** The first letter or number offered for a photo tells the discipline the page works with. */
const firstLabels = () => rec.map.map(p => (p.availableLabels as string[])[0])
/** The only discipline that was ever on the page and in a saved route. */
async function expectOnly(discipline: Discipline) {
  await waitFor(() => expect(setComputedData).toHaveBeenCalled())
  expect(new Set(firstLabels())).toEqual(new Set([discipline === 'rally' ? 'A' : '1']))
  expect(setComputedData.mock.calls.map(([route]) => route)).toEqual([routeOf(discipline)])
}

describe('the discipline at the start of the map (2026-12-30)', () => {
  it('the two disciplines give another route, so the checks below mean something', () => {
    expect(routeOf('rally')).not.toEqual(routeOf('precision'))
  })

  it.each<[Discipline, Discipline]>([['precision', 'rally'], ['rally', 'precision']])(
    'the list (%s) wins over the address (%s), and nothing is computed by the other', async (listed, inAddress) => {
      await opfs.putText(INDEX, listWith(listed))
      address(inAddress)
      state.session = sessionOf(inAddress)
      render(<Boot />)
      await expectOnly(listed)
    })

  it.each<[string, unknown]>([['records none', undefined], ['has nonsense', 42]])('a list that %s: the address, then the session', async (_name, listed) => {
    await opfs.putText(INDEX, listWith(listed))
    address('precision')
    render(<Boot />)
    await expectOnly('precision')

    cleanup()
    rec.map.length = 0
    setComputedData.mockClear()
    address()
    state.session = sessionOf('precision')
    render(<Boot />)
    await expectOnly('precision')
  })

  it.each<[string, () => Promise<unknown>]>([
    ['is damaged', () => opfs.putText(INDEX, '{')], ['is not there', async () => {}],
  ])('a list that %s: the address', async (_name, prepare) => {
    await prepare()
    address('precision')
    render(<Boot />)
    await expectOnly('precision')
  })

  it('nothing is on the page while the list is being read, and it does not wait for ever', async () => {
    vi.useFakeTimers()
    uninstall()
    uninstall = installOpfs(() => new Promise<never>(() => {}))
    address('precision')
    render(<Boot />)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(rec.map).toEqual([])
    expect(setComputedData).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(new Set(firstLabels())).toEqual(new Set(['1']))
  })

  it('Windows: the address has it from the list already, and the list is not read here', async () => {
    window.electronAPI = { isElectron: true } as typeof window.electronAPI
    await opfs.putText(INDEX, listWith('rally'))
    address('precision')
    render(<Boot />)
    await expectOnly('precision')
  })
})

// 2027-01-02: a discipline this version does not know was taken for "none", and the competition of a
// later version opened as a rally: its corridors were computed by the rules of a rally and saved.
describe('a competition with a discipline of a newer version is not opened', () => {
  const expectRefused = async () => {
    await screen.findByText('The competition is from a newer version of the app')
    expect(rec.map).toEqual([])
    expect(setComputedData).not.toHaveBeenCalled()
    expect(setDiscipline).not.toHaveBeenCalled()
  }

  it('the list names it: the address and the session of a rally do not count', async () => {
    await opfs.putText(INDEX, listWith('glider'))
    address('rally')
    render(<Boot />)
    await expectRefused()
    expect(screen.getByText(/Reload the page/)).toBeTruthy()
  })

  it('Windows: the address has the value of the list, and the text says to update the app', async () => {
    window.electronAPI = { isElectron: true } as typeof window.electronAPI
    window.history.replaceState(null, '', '/?competitionId=c1&discipline=glider')
    render(<Boot />)
    await expectRefused()
    expect(screen.getByText(/Update the app/)).toBeTruthy()
  })

  it('a known discipline in the list outweighs an unknown one in an old address', async () => {
    await opfs.putText(INDEX, listWith('precision'))
    window.history.replaceState(null, '', '/?competitionId=c1&discipline=glider')
    state.session = sessionOf('precision')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Boot />)
    await expectOnly('precision')
  })
})

// 2027-01-02: a lost list is rebuilt from the folders, and only the map's session can tell there
// that the competition is one of ultralights and of which class.
describe('a competition of ultralights is noted in the session of the map', () => {
  it.each<[string, string | undefined, object, unknown[][]]>([
    ['a session of a new competition', 'A', sessionOf('rally'), [['ul', 'A']]],
    ['a list without a class: the default', undefined, sessionOf('rally'), [['ul', 'B']]],
    ['another class was chosen on the start page', 'A', { ...sessionOf('ul'), ulClass: 'B' }, [['ul', 'A']]],
    ['nothing has changed', 'A', { ...sessionOf('ul'), ulClass: 'A' }, []],
  ])('%s', async (_what, ulClass, session, written) => {
    await opfs.putText(INDEX, listWith('ul', ulClass))
    address()
    state.session = session
    render(<Boot />)
    await expectOnly('ul')
    expect(setDiscipline.mock.calls).toEqual(written)
  })

  it('the class in the session is used when neither the list nor the address has one', async () => {
    address()
    state.session = { ...sessionOf('ul'), ulClass: 'A' }
    render(<Boot />)
    await expectOnly('ul')
    expect(setDiscipline).not.toHaveBeenCalled()
  })

  it('Windows: the address has the class', async () => {
    window.electronAPI = { isElectron: true } as typeof window.electronAPI
    window.history.replaceState(null, '', '/?competitionId=c1&discipline=ul&ulClass=A')
    render(<Boot />)
    await expectOnly('ul')
    expect(setDiscipline.mock.calls).toEqual([['ul', 'A']])
  })

  it('a competition that is none any more is noted too, the others are never rewritten', async () => {
    await opfs.putText(INDEX, listWith('rally'))
    address()
    state.session = { ...sessionOf('ul'), ulClass: 'A' }
    render(<Boot />)
    await expectOnly('rally')
    expect(setDiscipline.mock.calls).toEqual([['rally', undefined]])

    cleanup()
    rec.map.length = 0
    setComputedData.mockClear()
    setDiscipline.mockClear()
    await opfs.putText(INDEX, listWith('precision'))
    state.session = sessionOf('rally')
    render(<Boot />)
    await expectOnly('precision')
    expect(setDiscipline).not.toHaveBeenCalled()
  })
})
