import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Airspace } from '@airq/shared-route-network'
import { readAirspaceChoice } from '../../airspaceChoice/airspaceChoice'
import { groupOf, inOrder, isOldAirspace } from '../airspace'
import { offerPatterns, patternOf } from '../airspace/patterns'
import { clickMap, fakeMap, resetFakeMap } from './support/fakeMap'
import { openDrawing, press, row, through } from './support/screen'
import { A, airspaceOf, B, C, smallNetwork } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); vi.restoreAllMocks(); delete (window as { electronAPI?: unknown }).electronAPI })

const FAILED = 'Letecké prostory se nezobrazují, data se nenačetla.'
const areasOnMap = () => (fakeMap.sources.airspace as { features: { properties: { label: string } }[] }).features.map(({ properties }) => properties.label)

describe('airspace', () => {
  it('is drawn on the map, named at the legs it lies on, and chosen by kind', async () => {
    openDrawing({ initial: through([A, B, C]) })
    const over = (name: string) => row(name).parentElement!
    await waitFor(() => expect(over('SP → TP 1')).toHaveTextContent('LKR99 TEST GND – 4000 ft'))
    expect(over('TP 1 → FP')).not.toHaveTextContent('LKR99')
    expect(areasOnMap()).toEqual(['LKR99 TEST\nGND – 4000 ft'])
    press('Letecké prostory')
    const picker = screen.getByRole('dialog', { name: 'Letecké prostory' })
    fireEvent.click(within(picker).getByRole('checkbox', { name: 'Seskoky a paragliding' }))
    fireEvent.click(within(picker).getByRole('checkbox', { name: 'Zakázané, omezené, nebezpečné' }))
    expect(areasOnMap()).toEqual(['DROP TEST\nGND – FL 95'])
    expect(screen.queryByText(/Letecké prostory jsou staré/)).toBeNull()
  })

  // 2026-12-31: every opening began with the usual kinds again, and the map with photos knew nothing of the choice.
  it('is the same the next time, and on the map with photos', async () => {
    openDrawing({ initial: through([A, B, C]) })
    await waitFor(() => expect(areasOnMap()).toHaveLength(1))
    press('Letecké prostory')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Zakázané, omezené, nebezpečné' }))
    expect(readAirspaceChoice()).toEqual(['controlled', 'temporary', 'airfield'])
    cleanup()
    openDrawing({ initial: through([A, B, C]) })
    press('Letecké prostory')
    expect(screen.getByRole('checkbox', { name: 'Zakázané, omezené, nebezpečné' })).not.toBeChecked()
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
    openDrawing({ initial: { ...through([A, B, C]), course: 'abc' } })
    await waitFor(() => expect(areasOnMap()).toHaveLength(1))
    press('Letecké prostory')
    for (const box of within(screen.getByRole('dialog')).getAllByRole('checkbox', { checked: true })) fireEvent.click(box)
    clickMap([15.085, 50.065])
    expect(screen.queryByTestId('airspace-card')).toBeNull()
  })

  // 2026-12-31: groups switched off on the map vanished from the legs, too.
  it('is named at the legs whatever the map shows', async () => {
    openDrawing({ initial: through([A, B, C]) })
    const leg = row('SP → TP 1').parentElement!
    // Parachuting is not on the map at first, but the leg crosses it all the same.
    await waitFor(() => expect(leg).toHaveTextContent('DROP TEST GND – FL 95'))
    press('Letecké prostory')
    const picker = screen.getByRole('dialog', { name: 'Letecké prostory' })
    for (const box of within(picker).getAllByRole('checkbox', { checked: true })) fireEvent.click(box)
    expect(areasOnMap()).toEqual([])
    expect(leg).toHaveTextContent(/LKR99 TEST GND – 4000 ft.*DROP TEST GND – FL 95/)
    expect(within(picker).getByText(/Úseky se kontrolují proti všem prostorům/)).toBeInTheDocument()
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
    await waitFor(() => expect(leg()).toHaveTextContent('LKR99 TEST'))
    expect(leg().textContent!.match(/LKR99 TEST GND – 4000 ft/g)).toHaveLength(1)
    expect(leg()).toHaveTextContent('LKR99 TEST GND – FL 60')
    // The point goes to the other side of the area, so the leg no longer touches it.
    fireEvent.click(row('SP'))
    fakeMap.centre = C
    press('Přesunout bod na střed')
    expect(leg()).not.toHaveTextContent('LKR99')
    expect(errors.mock.calls.filter(([text]) => String(text).includes('same key'))).toEqual([])
  })

  it('of many areas is shortened at a leg until it is selected, but never what is forbidden', async () => {
    const network = smallNetwork(), [area] = airspaceOf('2026-12-01').areas
    const many = (kind: string) => [1, 2, 3, 4, 5].map((i) => ({ ...area, kind, name: `${kind} ${i}` }))
    network.files['airspace.json'] = JSON.stringify({ ...airspaceOf('2026-12-01'), areas: [...many('P'), ...many('glide')] })
    openDrawing({ initial: through([A, B, C]) }, network)
    const leg = () => row('SP → TP 1').parentElement!
    await waitFor(() => expect(leg()).toHaveTextContent(/P 5.*glide 1.*glide 2 GND – 4000 ft a další \(3\)/))
    expect(leg()).not.toHaveTextContent('glide 3')
    fireEvent.click(row('SP → TP 1'))
    expect(leg()).toHaveTextContent('glide 5')
    expect(leg()).not.toHaveTextContent('a další')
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
    expect(areasOnMap()).toHaveLength(1)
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
    expect(areasOnMap()).toHaveLength(1)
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

describe('the patterns', () => {
  it('are given to either library when it asks, and to nobody after the map is gone', () => {
    const base = { hasImage: () => false, addImage: vi.fn() }
    const mapbox = { ...base, on: vi.fn(), off: vi.fn() }
    const stop = offerPatterns(mapbox), [, listener] = mapbox.on.mock.calls[0]
    // jsdom has no canvas, so nothing is drawn; an image of somebody else must not even be tried.
    expect(() => listener({ id: 'marker-15' })).not.toThrow()
    expect(base.addImage).not.toHaveBeenCalled()
    stop()
    expect(mapbox.off).toHaveBeenCalledWith('styleimagemissing', listener)
    const maplibre = { ...mapbox, on: vi.fn(), setMissingStyleImageResolver: vi.fn() }
    offerPatterns(maplibre)()
    expect(maplibre.on).not.toHaveBeenCalled()
    expect(maplibre.setMissingStyleImageResolver.mock.calls.map(([give]) => typeof give)).toEqual(['function', 'object'])
    expect(patternOf('sport')).toBe('airspace-sport')
  })
})
