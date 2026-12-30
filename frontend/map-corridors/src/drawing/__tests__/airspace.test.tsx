import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Airspace } from '@airq/shared-route-network'
import { groupOf, inOrder, isOldAirspace } from '../airspace'
import { offerPatterns, patternOf } from '../airspace/patterns'
import { fakeMap, resetFakeMap } from './support/fakeMap'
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
