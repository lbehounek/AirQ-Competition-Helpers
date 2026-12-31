// Airspace beside the photos (2026-12-30): the same data, picker and warnings as while
// drawing the course, but only once somebody asks for it.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeMap, resetFakeMap } from '../drawing/__tests__/support/fakeMap'
import { smallNetwork } from '../drawing/__tests__/support/smallNetwork'

vi.mock('../mapEngine', async () => (await import('../drawing/__tests__/support/fakeMap')).fakeMapEngine)
const network = vi.hoisted(() => ({ read: null as ((path: string) => Promise<ArrayBuffer>) | null }))
vi.mock('../drawing/courseData', () => ({ readCourseData: (path: string) => network.read!(path) }))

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
beforeEach(() => { localStorage.setItem('app-locale', 'cz'); resetFakeMap(); files = smallNetwork(); network.read = files.read; onReload.mockReset() })
afterEach(cleanup)

describe('airspace on the photo map', () => {
  it('is not read before it is asked for, then drawn, and the button opens the choice', async () => {
    open()
    expect(files.read).not.toHaveBeenCalled()
    fireEvent.click(button())
    await waitFor(() => expect(shown()).toBe(1), { timeout: 10_000 })
    fireEvent.click(button())
    const picker = screen.getByRole('dialog', { name: 'Letecké prostory' })
    for (const box of within(picker).getAllByRole('checkbox', { checked: true })) fireEvent.click(box)
    expect(shown()).toBe(0)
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
    expect(await screen.findByText('Načítám letecké prostory…', {}, { timeout: 10_000 })).toBeVisible()
    files.release()
    await waitFor(() => expect(screen.queryByText('Načítám letecké prostory…')).toBeNull())
    expect(shown()).toBe(1)
  })

  it('says that it is missing, and after an update of the app loads the page anew', async () => {
    files.breakFiles('airspace', 'missing')
    open()
    fireEvent.click(button())
    expect(await screen.findByText(/Letecké prostory se nezobrazují/, {}, { timeout: 10_000 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Uložit a načíst znovu' }))
    expect(onReload).toHaveBeenCalledOnce()
    // Whoever wants no areas is not told that they are missing.
    fireEvent.click(button())
    for (const box of within(screen.getByRole('dialog')).getAllByRole('checkbox', { checked: true })) fireEvent.click(box)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Zavřít' }))
    await waitFor(() => expect(screen.queryByText(/se nezobrazují/)).toBeNull())
  })
})
