// Airspace beside the photos (2026-12-30): the same data, picker and warnings as while
// drawing the course, but only once somebody asks for it.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeMap, resetFakeMap } from '../drawing/__tests__/support/fakeMap'
import { smallNetwork } from '../drawing/__tests__/support/smallNetwork'

vi.mock('../mapEngine', async () => (await import('../drawing/__tests__/support/fakeMap')).fakeMapEngine)
const network = vi.hoisted(() => ({ read: null as ((path: string) => Promise<ArrayBuffer>) | null }))
vi.mock('../drawing/courseData', () => ({ readCourseData: (path: string) => network.read!(path) }))

import { storeAirspaceChoice } from '../airspaceChoice/airspaceChoice'
import { FIRST_GROUPS } from '../drawing/airspace'
import { createNoticeBoard } from '../components/notices'
import { MapNotices } from '../drawing/MapNotice'
import { PhotoMapAirspace } from '../map/PhotoMapAirspace'
import { I18nProvider } from '../contexts/I18nContext'

const map = {
  hasImage: () => false, addImage: vi.fn(), setMissingStyleImageResolver: vi.fn(), on: vi.fn(), off: vi.fn(),
  getContainer: () => document.body, unproject: () => ({ lng: 0, lat: 0 }), getZoom: () => 9, getBounds: () => null,
} as never
const onReload = vi.fn()
const open = (loaded = true) => {
  const board = createNoticeBoard()
  render(<I18nProvider><PhotoMapAirspace map={loaded ? map : null} onReload={onReload} board={board} /><MapNotices place="top" notices={[]} board={board} /></I18nProvider>)
}
const button = () => screen.getByRole('button', { name: 'Letecké prostory' })
const shown = () => (fakeMap.sources.airspace as { features: unknown[] } | undefined)?.features.length

let files: ReturnType<typeof smallNetwork>
beforeEach(() => { localStorage.clear(); localStorage.setItem('app-locale', 'cz'); resetFakeMap(); files = smallNetwork(); network.read = files.read; onReload.mockReset() })
afterEach(cleanup)

describe('airspace on the photo map', () => {
  it('is not read before it is asked for, then drawn, and the button opens the choice', async () => {
    open()
    expect(files.read).not.toHaveBeenCalled()
    fireEvent.click(button())
    // The first press used to switch everything on and only the second one opened the choice (2026-12-31).
    const picker = await screen.findByRole('dialog', { name: 'Letecké prostory' }, { timeout: 10_000 })
    await waitFor(() => expect(shown()).toBe(1), { timeout: 10_000 })
    for (const box of within(picker).getAllByRole('checkbox', { checked: true })) fireEvent.click(box)
    expect(shown()).toBe(0)
  })

  it('is there again at the next visit, without the choice being opened', async () => {
    storeAirspaceChoice([...FIRST_GROUPS])
    open()
    await waitFor(() => expect(shown()).toBe(1), { timeout: 10_000 })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(button()).toBeEnabled()
  })

  it('waits for the map', () => {
    open(false)
    expect(button()).toBeDisabled()
  })

  // 2026-12-31: while the areas were on their way, the map looked like one without any.
  it('says that it is being loaded until it is drawn', async () => {
    files.hold({ airspace: true })
    open()
    fireEvent.click(button())
    // Over the map and in the choice.
    expect((await screen.findAllByText('Načítám letecké prostory…', {}, { timeout: 10_000 })).length).toBeGreaterThan(0)
    files.release()
    await waitFor(() => expect(screen.queryByText('Načítám letecké prostory…')).toBeNull())
    expect(shown()).toBe(1)
  })

  it('says that it is missing, and after an update of the app loads the page anew', async () => {
    files.breakFiles('airspace', 'missing')
    open()
    fireEvent.click(button())
    expect(await screen.findByText(/Letecké prostory se nezobrazují/, {}, { timeout: 10_000 })).toBeInTheDocument()
    // Whoever wants no areas is not told that they are missing.
    for (const box of within(screen.getByRole('dialog')).getAllByRole('checkbox', { checked: true })) fireEvent.click(box)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Zavřít' }))
    await waitFor(() => expect(screen.queryByText(/se nezobrazují/)).toBeNull())
    fireEvent.click(button())
    fireEvent.click(within(await screen.findByRole('dialog')).getAllByRole('checkbox')[0])
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Zavřít' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Uložit a načíst znovu' }))
    expect(onReload).toHaveBeenCalledOnce()
  })
})
