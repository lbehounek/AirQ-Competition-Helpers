import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Airspace } from '@airq/shared-route-network'
import { readAirspaceChoice, storeAirspaceChoice } from '../../airspaceChoice/airspaceChoice'
import { groupOf, inOrder, isOldAirspace } from '../airspace'
import { HATCH_IMAGE, offerHatch } from '../airspace/hatch'
import { clickMap, fakeMap, hoverMap, resetFakeMap } from './support/fakeMap'
import { openDrawing, press, row, through } from './support/screen'
import { A, airspaceOf, B, C, smallNetwork } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); vi.restoreAllMocks(); delete (window as { electronAPI?: unknown }).electronAPI })

const FAILED = 'Letecké prostory se nezobrazují, data se nenačetla.'
type Drawn = { features: { properties: { name: string; limits: string; group: string; marked?: boolean } }[] }
const namesOnMap = () => (fakeMap.sources['airspace-names'] as Drawn).features.map(({ properties }) => properties)
const areasOnMap = () => namesOnMap().map(({ name, limits }) => `${name}\n${limits}`)
/** The kinds of the areas drawn stronger; the others have only their outline and band. */
const marked = () => (fakeMap.sources['airspace-marked'] as Drawn).features.map(({ properties }) => properties.group)

describe('airspace', () => {
  it('is drawn on the map, named at the legs it lies on, and chosen by kind', async () => {
    openDrawing({ initial: through([A, B, C]) })
    const over = (name: string) => row(name).parentElement!
    // One line for each leg: how much there is, with the icon of the most serious kind.
    await waitFor(() => expect(over('SP → TP 1')).toHaveTextContent('2 prostory'))
    expect(over('SP → TP 1').querySelector('[data-testid="GppBadIcon"]')).not.toBeNull()
    expect(over('SP → TP 1')).not.toHaveTextContent('LKR99')
    expect(over('TP 1 → FP')).not.toHaveTextContent('prostor')
    fireEvent.click(row('SP → TP 1'))
    expect(over('SP → TP 1')).toHaveTextContent(/LKR99 TEST GND – 4000 ft.*DROP TEST GND – FL 95/)
    expect(areasOnMap()).toEqual(['LKR99 TEST\nGND – 4000 ft'])
    press('Letecké prostory')
    const picker = screen.getByRole('dialog', { name: 'Letecké prostory' })
    fireEvent.click(within(picker).getByRole('checkbox', { name: 'Seskoky a paragliding' }))
    expect(areasOnMap()).toEqual(['LKR99 TEST\nGND – 4000 ft', 'DROP TEST\nGND – FL 95'])
    fireEvent.click(within(picker).getByRole('checkbox', { name: 'Seskoky a paragliding' }))
    expect(areasOnMap()).toEqual(['LKR99 TEST\nGND – 4000 ft'])
    expect(screen.queryByText(/Letecké prostory jsou staré/)).toBeNull()
  })

  // 2026-12-31: every opening began with the usual kinds again, and the map with photos knew nothing of the choice.
  it('is the same the next time, and on the map with photos', async () => {
    openDrawing({ initial: through([A, B, C]) })
    await waitFor(() => expect(areasOnMap()).toHaveLength(1))
    press('Letecké prostory')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Letiště (ATZ)' }))
    expect(readAirspaceChoice()).toEqual(['forbidden', 'controlled', 'temporary'])
    cleanup()
    openDrawing({ initial: through([A, B, C]) })
    press('Letecké prostory')
    expect(screen.getByRole('checkbox', { name: 'Letiště (ATZ)' })).not.toBeChecked()
  })

  // 2027-01-01: prohibited areas could be switched off, and that was even remembered.
  it('never hides the prohibited areas, whatever is pressed or was stored before', async () => {
    storeAirspaceChoice(['controlled'])
    openDrawing({ initial: through([A, B, C]) })
    await waitFor(() => expect(areasOnMap()).toEqual(['LKR99 TEST\nGND – 4000 ft']))
    press('Letecké prostory')
    const locked = screen.getByRole('checkbox', { name: 'Zakázané, omezené, nebezpečné' })
    expect(locked).toHaveAttribute('aria-disabled', 'true')
    expect(locked).toHaveAccessibleDescription('V mapě jsou vždy, vypnout je nejde.')
    fireEvent.click(locked)
    expect(locked).toBeChecked()
    expect(areasOnMap()).toEqual(['LKR99 TEST\nGND – 4000 ft'])
  })

  // 2026-12-31: over one another on the map, and no telling which name belongs to which.
  it('at a clicked place is listed in a card, but a click still adds a point while adding', async () => {
    const at: [number, number] = [15.085, 50.065]
    const { onDraft } = openDrawing({ initial: { ...through([A, B, C]), course: 'abc' } })
    await waitFor(() => expect(areasOnMap()).toHaveLength(1))
    clickMap(at)
    const card = screen.getByRole('region', { name: 'Letecké prostory zde' })
    // Both of them, also the kind the map does not show at first.
    expect(within(card).getAllByRole('listitem').map((one) => one.textContent)).toEqual(['LKR99 TESTGND – 4000 ft', 'DROP TESTGND – FL 95'])
    // A place without any closes it, as does its button and Escape.
    clickMap([15.5, 50.5])
    expect(screen.queryByTestId('airspace-card')).toBeNull()
    clickMap(at)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByTestId('airspace-card')).toBeNull()
    // On a leg a click means the leg.
    clickMap(at, 0)
    expect(screen.queryByTestId('airspace-card')).toBeNull()
    expect(onDraft).not.toHaveBeenCalled()
    press('Přidávat body')
    clickMap(at)
    expect(screen.queryByTestId('airspace-card')).toBeNull()
    expect(onDraft).toHaveBeenCalled()
  })

  it('that the map does not show opens no card', async () => {
    // Only parachuting is there, which the map does not show at first.
    const network = smallNetwork(), file = airspaceOf(new Date().toISOString().slice(0, 10))
    network.files['airspace.json'] = JSON.stringify({ ...file, areas: file.areas.filter(({ kind }) => kind === 'drop') })
    openDrawing({ initial: { ...through([A, B, C]), course: 'abc' } }, network)
    await waitFor(() => expect(row('SP → TP 1').parentElement).toHaveTextContent('1 prostor'))
    clickMap([15.085, 50.065])
    expect(screen.queryByTestId('airspace-card')).toBeNull()
    press('Letecké prostory')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seskoky a paragliding' }))
    clickMap([15.085, 50.065])
    expect(screen.getByTestId('airspace-card')).toBeInTheDocument()
  })

  // 2026-12-31: groups switched off on the map vanished from the legs, too.
  it('is named at the legs whatever the map shows', async () => {
    openDrawing({ initial: through([A, B, C]) })
    const leg = row('SP → TP 1').parentElement!
    // Parachuting is not on the map at first, but the leg crosses it all the same.
    fireEvent.click(row('SP → TP 1'))
    await waitFor(() => expect(leg).toHaveTextContent('DROP TEST GND – FL 95'))
    press('Letecké prostory')
    const picker = screen.getByRole('dialog', { name: 'Letecké prostory' })
    for (const box of within(picker).getAllByRole('checkbox', { checked: true })) fireEvent.click(box)
    expect(areasOnMap()).toEqual(['LKR99 TEST\nGND – 4000 ft'])
    expect(leg).toHaveTextContent(/LKR99 TEST GND – 4000 ft.*DROP TEST GND – FL 95/)
    expect(within(picker).getByText(/úseky se kontrolují proti všem prostorům/)).toBeInTheDocument()
  })

  // 2026-12-31: LKPN ATZ consists of two parts; the panel gave both the same key and kept
  // the area at the leg after its point had moved away.
  it('of two parts with one name is named once, and leaves the leg with it', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const network = smallNetwork(), [area] = airspaceOf('2026-12-01').areas
    const files = { ...airspaceOf(new Date().toISOString().slice(0, 10)), areas: [area, { ...area }, { ...area, to: 'FL 60' }] }
    network.files['airspace.json'] = JSON.stringify(files)
    openDrawing({ initial: through([A, B, C]) }, network)
    const leg = () => row('SP → TP 1').parentElement!
    await waitFor(() => expect(leg()).toHaveTextContent('2 prostory'))
    fireEvent.click(row('SP → TP 1'))
    expect(leg().textContent!.match(/LKR99 TEST GND – 4000 ft/g)).toHaveLength(1)
    expect(leg()).toHaveTextContent('LKR99 TEST GND – FL 60')
    // The point goes to the other side of the area, so the leg no longer touches it.
    fireEvent.click(row('SP'))
    fakeMap.centre = C
    press('Přesunout bod na střed')
    expect(leg()).not.toHaveTextContent(/LKR99|prostor/)
    expect(errors.mock.calls.filter(([text]) => String(text).includes('same key'))).toEqual([])
  })

  it('of many areas is one line at a leg until it is selected, but the prohibited ones have their names', async () => {
    const network = smallNetwork(), [area] = airspaceOf('2026-12-01').areas
    const many = (kind: string) => [1, 2, 3, 4, 5].map((i) => ({ ...area, kind, name: `${kind} ${i}` }))
    network.files['airspace.json'] = JSON.stringify({ ...airspaceOf('2026-12-01'), areas: [...many('glide'), ...many('P').slice(0, 2)] })
    openDrawing({ initial: through([A, B, C]) }, network)
    const leg = () => row('SP → TP 1').parentElement!
    await waitFor(() => expect(leg()).toHaveTextContent(/7 prostorů, zákaz vletu: P 1, P 2$/))
    fireEvent.click(row('SP → TP 1'))
    expect(leg()).toHaveTextContent(/P 1 GND – 4000 ft, P 2 .*glide 5/)
  })

  // 2026-12-31: the patterns of all areas together covered the map under them. 2027-01-01: the
  // pattern over the crossed ones did the same, so an area is marked by its outline and name only.
  it('is marked only where the course crosses it and where the mouse is, and its name is written first', async () => {
    const network = smallNetwork(), [area] = airspaceOf('2026-12-01').areas
    const at = (kind: string, west: number) => ({ ...area, kind, name: kind, ring: [[west, 50.3], [west + 0.1, 50.3], [west + 0.1, 50.4], [west, 50.4], [west, 50.3]] })
    network.files['airspace.json'] = JSON.stringify({ ...airspaceOf('2026-12-01'), areas: [area, at('P', 15), at('CTR', 15.2), at('ATZ', 15.4), at('ATZ', 15.5)] })
    openDrawing({ initial: through([A, B, C]) }, network)
    // Outlined are all of them.
    await waitFor(() => expect((fakeMap.sources.airspace as Drawn).features).toHaveLength(5))
    // The one the course crosses; a prohibited area apart from it is drawn as always.
    expect(marked()).toEqual(['forbidden'])
    await hoverMap([15.25, 50.35])
    expect(marked()).toEqual(['forbidden', 'controlled'])
    expect(namesOnMap().filter((name) => name.marked).map(({ name }) => name)).toEqual(['LKR99 TEST', 'CTR'])
    // The small prohibited area comes before them: its name stands beside it and must never be
    // the one the map leaves out (second review of the map sheet, 2027-01-02). Then the marked ones.
    expect(namesOnMap().slice(0, 3).map(({ name }) => name)).toEqual(['P', 'LKR99 TEST', 'CTR'])
    await hoverMap([15.25, 50.35], null, 'touch')
    expect(marked()).toEqual(['forbidden'])
  })

  // 2026-12-31: a broken rule had the same triangle and colour as airspace that is missing.
  it('looks different from a broken rule', async () => {
    openDrawing({ initial: { ...through([A, B, C]), rules: { kind: 'fai', discipline: 'rally' } } })
    const [breach] = screen.getAllByTestId('breaches')
    expect(breach.querySelector('[data-testid="GavelIcon"]')).not.toBeNull()
    await waitFor(() => expect(row('SP → TP 1').parentElement).toHaveTextContent('2 prostory'))
    expect(breach).not.toHaveTextContent('prostor')
  })

  it.each([
    ['cannot be read', (network: ReturnType<typeof smallNetwork>) => network.breakFiles('airspace', 'unreachable')],
    ['is damaged', (network: ReturnType<typeof smallNetwork>) => { network.files['airspace.json'] = '{"format":1' }],
    ['has no areas', (network: ReturnType<typeof smallNetwork>) => { network.files['airspace.json'] = JSON.stringify({ ...airspaceOf('2026-12-01'), areas: [] }) }],
  ])('that %s is said to be missing until a retry brings it, and does not stop the drawing', async (_name, spoil) => {
    const network = smallNetwork(), good = network.files['airspace.json']
    spoil(network)
    openDrawing({ initial: through([A, B, C]) }, network)
    expect(await screen.findByText(FAILED)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Použít trať' })).toHaveAttribute('aria-disabled', 'false')
    network.mend()
    network.files['airspace.json'] = good
    press('Zkusit znovu')
    await waitFor(() => expect(screen.queryByText(FAILED)).toBeNull())
    await waitFor(() => expect(areasOnMap()).toHaveLength(1))
  })

  // 2026-12-31: while the data were on their way, nothing said that the legs were not checked yet.
  it('is said to be loading, on the map, in its button and above the legs, until it is there', async () => {
    const network = smallNetwork()
    network.hold({ airspace: true })
    openDrawing({ initial: through([A, B, C]) }, network)
    expect(screen.getByText('Načítám letecké prostory…')).toBeVisible()
    expect(screen.getByText(/Letecké prostory se načítají, u úseků zatím chybí/)).toBeVisible()
    expect(within(screen.getByRole('button', { name: 'Letecké prostory' })).getByRole('progressbar')).toBeInTheDocument()
    network.release()
    await waitFor(() => expect(screen.queryByText('Načítám letecké prostory…')).toBeNull())
    expect(screen.queryByText(/u úseků zatím chybí/)).toBeNull()
    expect(within(screen.getByRole('button', { name: 'Letecké prostory' })).queryByRole('progressbar')).toBeNull()
  })

  it('that failed is not taken for none at the legs', async () => {
    const network = smallNetwork()
    network.breakFiles('airspace', 'unreachable')
    openDrawing({ initial: through([A, B, C]) }, network)
    expect(await screen.findByText(/teď neznamená, že jím neprochází/)).toBeVisible()
  })

  // 2026-12-31: the licence of the data was only named, and its text could not be reached.
  it('has the licences of the data in the picker, also after a failure', async () => {
    const network = smallNetwork()
    openDrawing({}, network)
    press('Letecké prostory')
    // The gavel is the icon of the rules; both had it (2026-12-31).
    expect(screen.getByRole('button', { name: 'Licence mapových dat' }).querySelector('[data-testid="CopyrightIcon"]')).not.toBeNull()
    press('Licence mapových dat')
    // The small network has no such file.
    expect(await screen.findByText('Licence se nepodařilo načíst.')).toBeVisible()
    network.files['LICENCES.txt'] = 'OpenStreetMap\n  https://www.openstreetmap.org/copyright\n'
    press('Zkusit znovu')
    expect(await screen.findByRole('link', { name: 'https://www.openstreetmap.org/copyright' })).toHaveAttribute('target', '_blank')
  })

  it('comes by itself when the network is back', async () => {
    const network = smallNetwork()
    network.breakFiles('airspace', 'unreachable')
    openDrawing({}, network)
    await screen.findByText(FAILED)
    network.mend()
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(screen.queryByText(FAILED)).toBeNull())
  })

  it('that is gone after an update leads to loading the page anew, not to another try', async () => {
    const network = smallNetwork()
    network.breakFiles('airspace', 'missing')
    const { reload } = openDrawing({}, network)
    const warning = (await screen.findByText(FAILED)).closest('[role=alert]') as HTMLElement
    expect(within(warning).queryByRole('button', { name: 'Zkusit znovu' })).toBeNull()
    fireEvent.click(within(warning).getByRole('button', { name: 'Uložit a načíst znovu' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })

  it.each([
    ['on the web leads to the valid one', undefined, 'Platné prostory v AIP', 'https://aim.rlp.cz/'],
    ['in the Windows app leads to the new version', { isElectron: true }, 'Stáhnout novou verzi', 'https://github.com/lbehounek/AirQ-Competition-Helpers/releases/latest'],
  ])('older than half a year warns, and %s', async (_name, electronAPI, link, address) => {
    if (electronAPI) Object.assign(window, { electronAPI })
    const network = smallNetwork()
    network.files['airspace.json'] = JSON.stringify(airspaceOf('2020-03-26'))
    openDrawing({}, network)
    expect(await screen.findByText('Letecké prostory jsou staré, k 26. 3. 2020.')).toBeVisible()
    expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', address)
    await waitFor(() => expect(areasOnMap()).toHaveLength(1))
  })

  it('is old on the day after half a year, and when nobody knows how old it is', () => {
    const now = new Date('2026-12-30T12:00:00Z')
    expect(['2026-07-01', '2026-06-29', '', 'soon'].map((day) => isOldAirspace(day, now))).toEqual([false, true, true, true])
  })

  it('of a kind nobody knows counts as forbidden, and the worst is named first', () => {
    const area = (kind: string, ground = true) => ({ name: kind, kind, ground, class: '', from: '', to: '', ring: [] }) as unknown as Airspace
    expect(groupOf(area('XYZ'))).toBe('forbidden')
    expect(inOrder([area('ATZ'), area('TMA', false), area('CTR'), area('P')]).map(({ name }) => name)).toEqual(['P', 'CTR', 'TMA', 'ATZ'])
  })
})

describe('the hatching of prohibited areas', () => {
  it('is given to either library when it asks, and to nobody after the map is gone', () => {
    const base = { hasImage: () => false, addImage: vi.fn() }
    const mapbox = { ...base, on: vi.fn(), off: vi.fn() }
    const stop = offerHatch(mapbox), [, listener] = mapbox.on.mock.calls[0]
    // An image of somebody else must not even be tried.
    expect(() => listener({ id: 'marker-15' })).not.toThrow()
    expect(base.addImage).not.toHaveBeenCalled()
    listener({ id: HATCH_IMAGE })
    expect(base.addImage).toHaveBeenCalledTimes(1)
    stop()
    expect(mapbox.off).toHaveBeenCalledWith('styleimagemissing', listener)
    const maplibre = { ...mapbox, on: vi.fn(), setMissingStyleImageResolver: vi.fn() }
    offerHatch(maplibre)()
    expect(maplibre.on).not.toHaveBeenCalled()
    expect(maplibre.setMissingStyleImageResolver.mock.calls.map(([give]) => typeof give)).toEqual(['function', 'object'])
  })
})
