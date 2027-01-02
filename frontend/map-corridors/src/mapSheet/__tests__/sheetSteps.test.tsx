// The steps of the map sheet in the one history of the drawing, and the sheet beside the
// variants: it belongs to the competition, so no variant carries it.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_DRAWING } from '@airq/shared-route-network'
import { createDrawingStore } from '../../drawing/drawingStore'
import { clickMap, resetFakeMap } from '../../drawing/__tests__/support/fakeMap'
import { button, openDrawing, press, said, through } from '../../drawing/__tests__/support/screen'
import { closeDisk, openWithVariants, variant } from '../../drawing/variants/__tests__/support'
import type { MapSheet } from '../types'
import { SLANY_COURSE, SLANY_SHEET } from './support/slany'

vi.mock('../../mapEngine', async () => (await import('../../drawing/__tests__/support/fakeMap')).fakeMapEngine)

const SLANY = through(SLANY_COURSE.map(({ at }) => at))
const tool = () => screen.getByTestId('map-sheet-tool')
/** The name of the sheet, in the panel or on its frame; null without a sheet. */
const named = () => (screen.queryByTestId('map-sheet-name') ?? screen.queryByTestId('map-sheet-label'))?.textContent?.replace(/\s/g, ' ') ?? null
const toast = () => screen.queryByTestId('toast')
const bar = () => within(screen.getByRole('toolbar'))
const undo = () => fireEvent.click(bar().getByRole('button', { name: /^Zpět:/ }))
const redo = () => fireEvent.click(bar().getByRole('button', { name: /^Znovu:/ }))
function open(props: Parameters<typeof openDrawing>[0] = {}) {
  const onSheet = vi.fn<(sheet: MapSheet | null) => unknown>()
  return { ...openDrawing({ onSheet, ...props }), onSheet, stored: () => onSheet.mock.lastCall![0] }
}

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); closeDisk(); vi.restoreAllMocks() })

describe('the steps of the sheet and of the course', () => {
  it('are taken back in the order they were made, each by its name, and made again', async () => {
    const { latest, stored } = open()
    clickMap([15.1, 50.1])
    fireEvent.click(tool())
    await waitFor(() => expect(stored()).toMatchObject({ orientation: 'landscape' }))
    press('Na výšku')
    clickMap([15.2, 50.15])
    expect(named()).toContain('40 × 57 km')

    expect(bar().getByRole('button', { name: 'Zpět: přidání bodu' })).toBeEnabled()
    undo()
    expect(latest().points).toHaveLength(1)
    expect(named()).toContain('40 × 57 km')
    expect(bar().getByRole('button', { name: 'Zpět: změna listu mapy' })).toBeEnabled()
    undo()
    expect(named()).toContain('57 × 40 km')
    expect(toast()).toHaveTextContent('Vráceno: změna listu mapy')
    expect(said()).toBe('Vráceno: změna listu mapy')
    await waitFor(() => expect(stored()).toMatchObject({ orientation: 'landscape' }))
    // The sheet was laid after the first point: it goes first, and its open panel with it.
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(toast()).toHaveTextContent('Vráceno: položení listu mapy')
    expect(named()).toBeNull()
    expect(screen.queryByTestId('map-sheet-panel')).toBeNull()
    await waitFor(() => expect(stored()).toBeNull())
    expect(latest().points).toHaveLength(1)
    undo()
    expect(latest().points).toHaveLength(0)
    expect(bar().getByRole('button', { name: 'Zpět: není co' })).toBeDisabled()

    redo()
    redo()
    expect(latest().points).toHaveLength(1)
    expect(named()).toContain('57 × 40 km')
    await waitFor(() => expect(stored()).toMatchObject({ orientation: 'landscape' }))
    // The message itself offers the opposite.
    fireEvent.click(within(toast()!).getByRole('button', { name: 'Zpět' }))
    expect(named()).toBeNull()
  })

  // Ctrl+Z did nothing while the focus was in the panel of the sheet, where every click leaves it (2027-01-02).
  it('are taken back by Ctrl+Z also from the panel of the sheet and from its slider', () => {
    open({ sheet: SLANY_SHEET })
    fireEvent.click(tool())
    press('A3')
    fireEvent.keyDown(button('A3'), { key: 'z', ctrlKey: true })
    expect(named()).toContain('A4')
    expect(screen.getByTestId('map-sheet-panel')).toBeVisible()
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'y', ctrlKey: true })
    expect(named()).toContain('A3')
  })

  it('cannot be made again after a new step of either', () => {
    const { latest } = open({ sheet: SLANY_SHEET })
    fireEvent.click(tool())
    press('A3')
    undo()
    clickMap([14.1, 50.2])
    expect(bar().getByRole('button', { name: 'Znovu: není co' })).toBeDisabled()
    undo()
    expect(latest().points).toHaveLength(0)
    press('Na výšku')
    expect(bar().getByRole('button', { name: 'Znovu: není co' })).toBeDisabled()
  })

  it('are none for a change that changes nothing', () => {
    const { onSheet } = open({ sheet: SLANY_SHEET })
    fireEvent.click(tool())
    press('A4')
    expect(bar().getByRole('button', { name: 'Zpět: není co' })).toBeDisabled()
    expect(onSheet).not.toHaveBeenCalled()
  })

  it('stay when the drawing is closed and opened again', () => {
    const history = createDrawingStore(EMPTY_DRAWING)
    const first = open({ sheet: SLANY_SHEET, history })
    fireEvent.click(tool())
    press('A3')
    const changed = first.stored()
    first.unmount()
    const { stored } = open({ sheet: changed, history })
    expect(named()).toContain('A3')
    undo()
    expect(named()).toContain('A4')
    expect(stored()).toEqual(SLANY_SHEET)
  })

  it('are not made while the course is being used or the page is being stored', () => {
    const history = createDrawingStore(EMPTY_DRAWING)
    open({ sheet: SLANY_SHEET, history })
    fireEvent.click(tool())
    act(() => history.hold(true))
    press('A3')
    // Otherwise the sheet would have changed without a way back.
    expect(named()).toContain('A4')
    act(() => history.hold(false))
    press('A3')
    expect(named()).toContain('A3')
  })
})

describe('the sheet and the variants', () => {
  /** A course 30 km to the east of the other. */
  const EAST = through(SLANY_COURSE.map(({ at: [lng, lat] }) => [lng + 0.42, lat]))
  const TWO = { open: 'a', variants: [variant('a', 'Na listu', SLANY), variant('b', 'Na východ', EAST)] }

  it('the sheet stays where it is when another variant is opened, and what is off it follows the course on screen', async () => {
    const onSheet = vi.fn()
    const { onDraft, names } = await openWithVariants({ stored: TWO, initial: SLANY, sheet: SLANY_SHEET, onSheet })
    expect(screen.queryByTestId('map-sheet-line')).toBeNull()
    press(/Ukázat všechny varianty$/)
    fireEvent.click(within(await screen.findByRole('region', { name: 'Varianty trati' })).getByRole('button', { name: 'Otevřít „Na východ“' }))
    await waitFor(() => expect(onDraft.mock.lastCall![0].points[0].at).toEqual(EAST.points[0].at))
    expect(named()).toBe('A4 · 1 : 200 000 · 57 × 40 km')
    expect(onSheet).not.toHaveBeenCalled()
    expect(screen.getByTestId('map-sheet-line')).toHaveTextContent(/Mimo list/)
    // Taking the variant back takes the warning with it, and the sheet was never part of it.
    undo()
    await waitFor(() => expect(screen.queryByTestId('map-sheet-line')).toBeNull())
    expect(onSheet).not.toHaveBeenCalled()
    expect(names()).toEqual(['Na listu', 'Na východ'])
  })

  it('a moved sheet does not make the variant on screen an edited one', async () => {
    await openWithVariants({ stored: TWO, initial: SLANY, sheet: SLANY_SHEET, onSheet: vi.fn() })
    fireEvent.click(tool())
    press('A3')
    expect(button(/^Na listu: varianta na obrazovce/)).not.toHaveAccessibleName(/upraveno/)
  })

  it('only one of them lies over the list', async () => {
    await openWithVariants({ stored: TWO, initial: SLANY, sheet: SLANY_SHEET, onSheet: vi.fn() })
    press(/Ukázat všechny varianty$/)
    expect(await screen.findByRole('region', { name: 'Varianty trati' })).toBeVisible()
    fireEvent.click(tool())
    expect(screen.queryByRole('region', { name: 'Varianty trati' })).toBeNull()
    expect(screen.getByTestId('map-sheet-panel')).toBeVisible()
    // The line with the variant is under it: nobody sees it, so Tab must not stop there.
    const chip = button(/Ukázat všechny varianty$/)
    expect(chip.closest('[inert]')).not.toBeNull()
    fireEvent.click(within(screen.getByTestId('map-sheet-panel')).getByRole('button', { name: 'Zavřít' }))
    expect(chip.closest('[inert]')).toBeNull()
    fireEvent.click(tool())
    press(/^Letecké prostory/)
    expect(screen.queryByTestId('map-sheet-panel')).toBeNull()
  })

  it('a message about an older step goes away with a step of the sheet, so its button never takes back another one', async () => {
    await openWithVariants({ stored: TWO, initial: SLANY, sheet: SLANY_SHEET, onSheet: vi.fn() })
    clickMap([14.05, 50.3])
    undo()
    expect(toast()).toHaveTextContent('Vráceno')
    fireEvent.click(tool())
    press('A3')
    expect(toast()).toBeNull()
  })
})
