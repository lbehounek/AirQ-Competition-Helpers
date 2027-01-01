// Airspace beside the photos (2026-12-30): the same data, picker and warnings as while
// drawing the course. The prohibited areas are there from the start (2027-01-01).

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeMap, resetFakeMap } from '../drawing/__tests__/support/fakeMap'
import { smallNetwork } from '../drawing/__tests__/support/smallNetwork'

vi.mock('../mapEngine', async () => (await import('../drawing/__tests__/support/fakeMap')).fakeMapEngine)
const network = vi.hoisted(() => ({ read: null as ((path: string) => Promise<ArrayBuffer>) | null }))
vi.mock('../drawing/courseData', () => ({ readCourseData: (path: string) => network.read!(path) }))

import { readAirspaceChoice, storeAirspaceChoice } from '../airspaceChoice/airspaceChoice'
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
  // 2027-01-01: whoever did not ask for airspace, or switched it off, did not see even the prohibited areas.
  it.each([['nobody has chosen', null], ['an older version stored none', []], ['one without them is stored', ['sport']]])('has the prohibited areas at once when %s', async (_, stored) => {
    if (stored) storeAirspaceChoice(stored)
    open()
    await waitFor(() => expect(shown()).toBe(stored?.length ? 2 : 1), { timeout: 10_000 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the choice with the usual kinds at the first press, and the prohibited areas stay', async () => {
    open()
    await waitFor(() => expect(shown()).toBe(1), { timeout: 10_000 })
    expect(readAirspaceChoice()).toBeNull()
    fireEvent.click(button())
    const picker = await screen.findByRole('dialog', { name: 'Letecké prostory' })
    expect(readAirspaceChoice()).toEqual([...FIRST_GROUPS])
    for (const box of within(picker).getAllByRole('checkbox', { checked: true })) fireEvent.click(box)
    expect(within(picker).getAllByRole('checkbox', { checked: true })).toEqual([within(picker).getByRole('checkbox', { name: 'Zakázané, omezené, nebezpečné' })])
    expect(shown()).toBe(1)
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
    expect((await screen.findAllByText('Načítám letecké prostory…', {}, { timeout: 10_000 })).length).toBeGreaterThan(0)
    files.release()
    await waitFor(() => expect(screen.queryByText('Načítám letecké prostory…')).toBeNull())
    expect(shown()).toBe(1)
  })

  it('says that it is missing, and after an update of the app loads the page anew', async () => {
    files.breakFiles('airspace', 'missing')
    open()
    expect(await screen.findByText(/Letecké prostory se nezobrazují/, {}, { timeout: 10_000 })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Uložit a načíst znovu' }))
    expect(onReload).toHaveBeenCalledOnce()
  })
})
