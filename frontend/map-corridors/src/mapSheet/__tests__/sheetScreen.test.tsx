// The map sheet on the screen of the drawing: laid with one click, moved, changed, taken
// back in one line with the steps of the course, and saved for the competition.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FeatureCollection } from 'geojson'
import { clickMap, fakeMap, resetFakeMap } from '../../drawing/__tests__/support/fakeMap'
import { button, openDrawing, press, rows, said, through } from '../../drawing/__tests__/support/screen'
import type { MapSheet } from '../types'
import { SLANY_COURSE, SLANY_SHEET } from './support/slany'

vi.mock('../../mapEngine', async () => (await import('../../drawing/__tests__/support/fakeMap')).fakeMapEngine)

const TOOL = 'List mapy'
const slany = () => through(SLANY_COURSE.map(({ at }) => at))
const tool = () => screen.getByTestId('map-sheet-tool')
const panel = () => screen.getByTestId('map-sheet-panel')
const label = () => screen.getByTestId('map-sheet-label')
/** The name of the sheet: in the panel while that is open, on the frame otherwise, where the label is then only a handle. */
const named = () => screen.queryByTestId('map-sheet-name') ?? label()
/** What the screen reader was told last; the spaces inside numbers do not break, here they are plain. */
const heard = () => said()!.replace(/\s/g, ' ')
const kinds = () => (fakeMap.sources['map-sheet'] as FeatureCollection).features.map(({ properties }) => properties!.kind)
/** Open the drawing of a competition that can store a sheet. */
function open(props: Parameters<typeof openDrawing>[0] = {}) {
  const onSheet = vi.fn<(sheet: MapSheet | null) => unknown>()
  return { ...openDrawing({ onSheet, ...props }), onSheet, stored: () => onSheet.mock.lastCall![0] }
}

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('laying a sheet', () => {
  it('is not offered where a sheet cannot be stored', () => {
    openDrawing()
    expect(screen.queryByTestId('map-sheet-tool')).toBeNull()
  })

  it('appears at once in the middle of the view when there is no course yet', async () => {
    const { onSheet, stored } = open()
    expect(tool()).toHaveAccessibleName(TOOL)
    expect(tool()).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('map-sheet-label')).toBeNull()
    fakeMap.fitBounds.mockClear()
    fireEvent.click(tool())
    expect(within(panel()).getByRole('heading', { name: TOOL })).toBeVisible()
    await waitFor(() => expect(onSheet).toHaveBeenCalledTimes(1))
    // Regression, 2027-01-02: laid on a map of the whole country the sheet was a frame of 110 px
    // under its own label. The view flies to a new sheet, although the fake map says it is in view.
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1)
    const [[[west, south], [east, north]]] = fakeMap.fitBounds.mock.lastCall as [[[number, number], [number, number]]]
    // 57 × 40 km around 15.1° E, 50.1° N, and a tenth of its height more above it for the handle.
    expect(west).toBeCloseTo(14.70, 1)
    expect(east).toBeCloseTo(15.50, 1)
    expect(south).toBeCloseTo(49.92, 1)
    expect(north).toBeCloseTo(50.32, 1)
    expect(label()).toHaveAttribute('data-side', 'above')
    // The fake map is centred on 15.1° E, 50.1° N, and jsdom has no size: not upright.
    expect(stored()).toEqual({ lng: 15.1, lat: 50.1, paper: 'a4', orientation: 'landscape', scale: 200_000, marginNm: 2 })
    expect(named()).toHaveTextContent('A4 · 1 : 200 000 · 57 × 40 km')
    expect(kinds()).toEqual(['outside', 'edge', 'band'])
    expect(heard()).toBe('List mapy A4 · 1 : 200 000 · 57 × 40 km je položen na mapu.')
    expect(tool()).toHaveAttribute('aria-pressed', 'true')
    expect(within(panel()).getByText('Až nakreslíte trať, uvidíte tady, jestli se na list vejde.')).toBeVisible()
    // Nothing moves the map when the sheet changes; the button does, whenever it is asked.
    press(/^1 : 50\s000$/)
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1)
    press('Přiblížit na list')
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(2)
  })

  it('appears around the course that is there, and says that it fits', async () => {
    const { stored } = open({ initial: slany() })
    fireEvent.click(tool())
    await waitFor(() => expect(stored()).toMatchObject({ paper: 'a4', orientation: 'landscape', scale: 200_000 }))
    // The middle of the course, not of the view.
    expect(stored()!.lng).toBeCloseTo(14.03, 1)
    expect(stored()!.lat).toBeCloseTo(50.23, 1)
    expect(within(panel()).getByText('List je umístěn podle trati.')).toBeVisible()
    expect(screen.getByTestId('map-sheet-findings')).not.toHaveTextContent(/[Mm]imo list|okraji/)
  })

  it('opens with its panel when the drawing was opened for the sheet from the photo map', async () => {
    const { onSheet } = open({ isSheetAsked: true })
    expect(await screen.findByTestId('map-sheet-panel')).toBeVisible()
    await waitFor(() => expect(onSheet).toHaveBeenCalledTimes(1))
    expect(named()).toHaveTextContent('A4 · 1 : 200 000 · 57 × 40 km')
  })

  it('opens the sheet the competition has without storing it again', () => {
    const { onSheet } = open({ sheet: SLANY_SHEET, initial: slany() })
    // Drawn from the start, calm, with a label nobody can take by mistake.
    expect(named()).toHaveTextContent('A4 · 1 : 200 000 · 57 × 40 km')
    expect(label().tagName).toBe('DIV')
    fakeMap.fitBounds.mockClear()
    fireEvent.click(tool())
    expect(label().tagName).toBe('BUTTON')
    expect(label()).toHaveTextContent('Posunout list')
    expect(onSheet).not.toHaveBeenCalled()
    // A sheet that is in view stays where the user has it.
    expect(fakeMap.fitBounds).not.toHaveBeenCalled()
  })
})

describe('working with the sheet', () => {
  it('changes paper, orientation and scale, and the label follows', async () => {
    const { stored } = open({ sheet: SLANY_SHEET, initial: slany() })
    fireEvent.click(tool())
    press('A3')
    await waitFor(() => expect(stored()).toMatchObject({ paper: 'a3', lng: SLANY_SHEET.lng, lat: SLANY_SHEET.lat }))
    expect(named()).toHaveTextContent('A3 · 1 : 200 000 · 82 × 57 km')
    press('Na výšku')
    expect(named()).toHaveTextContent('A3 · 1 : 200 000 · 57 × 82 km')
    press(/^1 : 50\s000$/)
    expect(named()).toHaveTextContent('A3 · 1 : 50 000 · 14 × 21 km')
    expect(heard()).toBe('List mapy: A3 · 1 : 50 000 · 14 × 21 km.')
    await waitFor(() => expect(stored()).toMatchObject({ paper: 'a3', orientation: 'portrait', scale: 50_000 }))
  })

  it('names what is off the sheet, shows it on the map, and says so in the list when the panel is closed', () => {
    // The sheet 30 km to the east: the western points are off it.
    open({ sheet: { ...SLANY_SHEET, lng: SLANY_SHEET.lng + 0.42 }, initial: slany() })
    const line = screen.getByTestId('map-sheet-line')
    expect(line).toHaveTextContent(/^List mapy: Mimo list leží/)
    fireEvent.click(within(line).getByRole('button', { name: 'Otevřít list mapy' }))
    expect(screen.queryByTestId('map-sheet-line')).toBeNull()
    const found = screen.getByTestId('map-sheet-findings')
    expect(found).toHaveTextContent(/Mimo list leží .*TP \d/)
    // Each sentence has its own way to the places it names.
    expect(within(found).getAllByRole('button', { name: /^Ukázat: Mimo list leží/ })).toHaveLength(1)
  })

  it('"Umístit podle trati" brings the sheet back around the course', async () => {
    const { stored } = open({ sheet: { ...SLANY_SHEET, lng: 15.5 }, initial: slany() })
    fireEvent.click(tool())
    press('Umístit podle trati')
    await waitFor(() => expect(stored()!.lng).toBeCloseTo(14.03, 1))
    expect(within(panel()).getByText('List je umístěn podle trati.')).toBeVisible()
    expect(screen.getByTestId('map-sheet-findings')).not.toHaveTextContent(/[Mm]imo list|okraji/)
  })

  it('says when the course cannot fit, and what would help', () => {
    open({ sheet: { ...SLANY_SHEET, scale: 50_000 }, initial: slany() })
    fireEvent.click(tool())
    press('Umístit podle trati')
    expect(within(panel()).getByText('Trať se na list A4 v měřítku 1 : 50 000 nevejde. Zkuste měřítko 1 : 200 000 nebo papír A3.')).toBeVisible()
  })

  it('moves by the arrows on its label: 1 km, and 5 km with Shift', async () => {
    const { stored } = open({ sheet: SLANY_SHEET })
    fireEvent.click(tool())
    fireEvent.keyDown(label(), { key: 'ArrowRight' })
    // 1 km at 50.22° N is 0.0140° of longitude.
    await waitFor(() => expect(stored()!.lng - SLANY_SHEET.lng).toBeCloseTo(0.014, 3))
    expect(stored()!.lat).toBeCloseTo(SLANY_SHEET.lat, 3)
    fireEvent.keyDown(label(), { key: 'ArrowUp', shiftKey: true })
    // 5 km are 0.0450° of latitude.
    await waitFor(() => expect(stored()!.lat - SLANY_SHEET.lat).toBeCloseTo(0.045, 3))
    expect(said()).toBe('List mapy je posunut.')
  })

  it('never takes a click meant for a point, open or closed, also on its very edge', () => {
    const { latest } = open({ sheet: SLANY_SHEET })
    clickMap([SLANY_SHEET.lng, SLANY_SHEET.lat])
    expect(latest().points).toHaveLength(1)
    fireEvent.click(tool())
    // The middle of the upper edge of the sheet, 20 km north of its middle.
    clickMap([SLANY_SHEET.lng, SLANY_SHEET.lat + 0.1798])
    expect(latest().points).toHaveLength(2)
    expect(rows()).toHaveLength(3)
  })

  it('is removed with one click, and the competition has no sheet', async () => {
    const { stored } = open({ sheet: SLANY_SHEET })
    fireEvent.click(tool())
    press('Odebrat list')
    await waitFor(() => expect(stored()).toBeNull())
    expect(screen.queryByTestId('map-sheet-panel')).toBeNull()
    expect(screen.queryByTestId('map-sheet-label')).toBeNull()
    expect(said()).toBe('List mapy je odebrán.')
  })

  it('closes with Escape and with its own button, and the sheet stays', () => {
    open({ sheet: SLANY_SHEET })
    fireEvent.click(tool())
    fireEvent.keyDown(panel(), { key: 'Escape' })
    expect(screen.queryByTestId('map-sheet-panel')).toBeNull()
    expect(label()).toBeInTheDocument()
    fireEvent.click(tool())
    fireEvent.click(within(panel()).getByRole('button', { name: 'Zavřít' }))
    expect(screen.queryByTestId('map-sheet-panel')).toBeNull()
    expect(tool()).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('undo', () => {
  it('takes back steps of the sheet and of the course in the order they were made', async () => {
    const { latest, stored } = open()
    clickMap([15.1, 50.1])
    fireEvent.click(tool())
    await waitFor(() => expect(stored()).toMatchObject({ orientation: 'landscape' }))
    press('Na výšku')
    clickMap([15.2, 50.15])
    expect(latest().points).toHaveLength(2)
    expect(named()).toHaveTextContent('40 × 57 km')

    press('Zpět')
    expect(latest().points).toHaveLength(1)
    expect(named()).toHaveTextContent('40 × 57 km')
    press('Zpět')
    expect(named()).toHaveTextContent('57 × 40 km')
    await waitFor(() => expect(stored()).toMatchObject({ orientation: 'landscape' }))
    press('Zpět')
    // The sheet was laid after the first point: it goes first.
    expect(screen.queryByTestId('map-sheet-label')).toBeNull()
    await waitFor(() => expect(stored()).toBeNull())
    expect(latest().points).toHaveLength(1)
    press('Zpět')
    expect(latest().points).toHaveLength(0)
    expect(button('Zpět')).toBeDisabled()

    press('Znovu')
    press('Znovu')
    expect(latest().points).toHaveLength(1)
    expect(named()).toHaveTextContent('57 × 40 km')
    await waitFor(() => expect(stored()).toMatchObject({ orientation: 'landscape' }))
  })
})

// What an independent review found on 2027-01-02; each of these failed before its fix.
describe('the panel keeps to what is true', () => {
  it('closes when the first laying of the sheet is taken back, and the list of the course works again', async () => {
    const { stored } = open()
    clickMap([15.1, 50.1])
    fireEvent.click(tool())
    await waitFor(() => expect(stored()).toMatchObject({ paper: 'a4' }))
    expect(panel()).toBeVisible()
    press('Zpět')
    // No sheet: an open panel would be an empty box over a list nobody can use.
    expect(screen.queryByTestId('map-sheet-panel')).toBeNull()
    expect(tool()).toHaveAttribute('aria-pressed', 'false')
    expect(document.querySelector('[inert]')).toBeNull()
    // The step forth brings the sheet and its panel back.
    press('Znovu')
    expect(panel()).toBeVisible()
  })

  it('forgets that the sheet was put around the course when a step is taken back or the course changes', async () => {
    open({ sheet: { ...SLANY_SHEET, lng: SLANY_SHEET.lng + 0.42 }, initial: slany() })
    fireEvent.click(tool())
    press('Umístit podle trati')
    expect(await within(panel()).findByText(/^List je umístěn podle trati\./)).toBeVisible()
    press('Zpět')
    expect(within(panel()).queryByText(/List je umístěn podle trati/)).toBeNull()
    // Not true again by itself either: the sheet came back, nobody fitted it.
    press('Znovu')
    expect(within(panel()).queryByText(/List je umístěn podle trati/)).toBeNull()

    press('Umístit podle trati')
    press('Do středu mapy')
    press('Umístit podle trati')
    expect(await within(panel()).findByText(/^List je umístěn podle trati\./)).toBeVisible()
    // A new point closes the panel; opened again, it does not claim a fit of a course that has changed since.
    clickMap([15.3, 50.4])
    fireEvent.click(tool())
    expect(within(panel()).queryByText(/List je umístěn podle trati/)).toBeNull()
  })

  it('gives the keyboard back to its button after Escape and after the sheet is removed', async () => {
    open({ sheet: SLANY_SHEET, initial: slany() })
    fireEvent.click(tool())
    const inside = within(panel()).getByRole('button', { name: 'Do středu mapy' })
    inside.focus()
    fireEvent.keyDown(inside, { key: 'Escape' })
    expect(screen.queryByTestId('map-sheet-panel')).toBeNull()
    await waitFor(() => expect(tool()).toHaveFocus())

    fireEvent.click(tool())
    const remove = within(panel()).getByRole('button', { name: 'Odebrat list' })
    remove.focus()
    fireEvent.click(remove)
    await waitFor(() => expect(tool()).toHaveFocus())
  })
})

// Regression, 2027-01-02: on a phone the handle "Posunout list" was wider than the frame it moves.
describe('the handle of a frame that is narrow on the screen', () => {
  // The fake map has 1000 px to a degree: an upright A4 at 1 : 50 000 is 10 km, 140 px, wide.
  const NARROW: MapSheet = { ...SLANY_SHEET, orientation: 'portrait', scale: 50_000 }

  it('is the grip alone, still named for a screen reader and still moved by the arrows', async () => {
    const { stored } = open({ sheet: NARROW, initial: slany() })
    fireEvent.click(tool())
    const handle = screen.getByTestId('map-sheet-label')
    expect(handle).toHaveAttribute('data-wordless', 'true')
    expect(handle).toHaveTextContent('')
    expect(handle.querySelector('svg')).not.toBeNull()
    expect(handle).toHaveAccessibleName(/^List mapy A4 · 1 : 50 000 .*Táhněte/)
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    await waitFor(() => expect(stored()!.lng).toBeGreaterThan(NARROW.lng))
  })

  it('keeps its words on a frame with room for them', () => {
    open({ sheet: SLANY_SHEET, initial: slany() })
    fireEvent.click(tool())
    const handle = screen.getByTestId('map-sheet-label')
    expect(handle).not.toHaveAttribute('data-wordless')
    expect(handle).toHaveTextContent('Posunout list')
  })
})
