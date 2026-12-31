// "Najít letiště", and where the drawing of a new competition opens (2026-12-31): it was
// always the whole of Czechia, and people looked for their airfield by hand.

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CZECHIA, keepView, lastView } from '../places/lastView'
import { clickMap, fakeMap, resetFakeMap } from './support/fakeMap'
import { button, openDrawing, press, through } from './support/screen'
import { A, B, C, smallNetwork } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(cleanup)

const SEARCH = 'Najít letiště'
const field = () => screen.getByRole('combobox', { name: SEARCH })
const type = (value: string) => fireEvent.change(field(), { target: { value } })
const found = () => screen.queryAllByRole('option').map((one) => one.textContent)
const asked = (network: ReturnType<typeof smallNetwork>) => network.read.mock.calls.filter(([path]) => path === 'airfields.json').length

describe('the search for an airfield', () => {
  it('reads the list only when it is opened, finds by name and code, and shows the place on the map', async () => {
    const { network, onDraft } = openDrawing()
    expect(asked(network)).toBe(0)
    press(SEARCH)
    expect(field()).toHaveFocus()
    await waitFor(() => expect(asked(network)).toBe(1))
    type('lhot')
    await waitFor(() => expect(found()).toEqual(['Letiště LhotaLKLH · letiště', 'LhotkaLKLHOT · plocha pro ultralighty']))
    type('lklhot')
    await waitFor(() => expect(found()).toEqual(['LhotkaLKLHOT · plocha pro ultralighty']))
    fireEvent.click(screen.getByRole('option'))
    expect(fakeMap.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [15.05, 50.12] }))
    expect(screen.getByTestId('airfield')).toHaveTextContent('Lhotka (LKLHOT)')
    expect(onDraft).not.toHaveBeenCalled()
    // The mark is no obstacle: a point can be added right there.
    clickMap([15.05, 50.12])
    expect(onDraft).toHaveBeenCalledTimes(1)
  })

  it('still offers the chosen one when it is opened again', async () => {
    openDrawing()
    press(SEARCH)
    type('lklhot')
    fireEvent.click(await screen.findByRole('option'))
    expect(field()).toHaveValue('Lhotka (LKLHOT)')
    fireEvent.mouseDown(field())
    expect(found()).toEqual(['LhotkaLKLHOT · plocha pro ultralighty'])
  })

  it('shows another name, and fields without a code that have the same name', async () => {
    const network = smallNetwork()
    network.files['airfields.json'] = JSON.stringify({ format: 1, data: '2026-12-01', attribution: '', airfields: [
      { name: 'Medlánky', also: 'Letiště Brno-Medlánky', code: 'LKCM', kind: 'airfield', at: [16.55, 49.24] },
      { name: 'Louka', kind: 'strip', at: [15, 50] }, { name: 'Louka', kind: 'strip', at: [16, 49] },
    ] })
    openDrawing({}, network)
    press(SEARCH)
    type('brno')
    await waitFor(() => expect(found()).toEqual(['MedlánkyLKCM · Letiště Brno-Medlánky · letiště']))
    type('louka')
    await waitFor(() => expect(found()).toEqual(['Loukaplocha bez kódu', 'Loukaplocha bez kódu']))
    fireEvent.click(screen.getAllByRole('option')[1])
    expect(fakeMap.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [16, 49] }))
  })

  it('says what to type, and that there is no such airfield', async () => {
    openDrawing()
    press(SEARCH)
    expect(await screen.findByText('Napište název, obec nebo kód, třeba LKTB.')).toBeVisible()
    type('xyz')
    expect(await screen.findByText('Takové letiště v seznamu není.')).toBeVisible()
  })

  it('of map data without airfields says so quietly, and the drawing goes on', async () => {
    const network = smallNetwork()
    network.breakFiles('airfields', 'missing')
    const { latest } = openDrawing({}, network)
    press(SEARCH)
    expect(await screen.findByText('Seznam letišť v těchto mapových datech zatím není.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Zkusit znovu' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    clickMap(A)
    expect(latest().points).toHaveLength(1)
  })

  it('that did not load can be tried again', async () => {
    const network = smallNetwork()
    network.breakFiles('airfields', 'unreachable')
    openDrawing({}, network)
    press(SEARCH)
    type('lhotka')
    expect(await screen.findByText('Letiště se nenačetla.')).toBeVisible()
    network.mend()
    press('Zkusit znovu')
    await waitFor(() => expect(found()).toHaveLength(1))
  })

  it('is closed by Escape, which leaves the drawing as it is', async () => {
    openDrawing({ initial: { ...through([A, B, C]) } })
    press(SEARCH)
    type('lklhot')
    fireEvent.click(await screen.findByRole('option'))
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(screen.queryByTestId('airfield')).toBeNull()
    expect(button(SEARCH)).toHaveFocus()
  })
})

describe('the drawing of a new competition', () => {
  it('opens where the last one was drawn in this browser', () => {
    keepView({ longitude: 16.5512, latitude: 49.2391, zoom: 13.7 })
    openDrawing()
    // Neither the exact place nor a closer look than an airfield with its surroundings.
    expect(fakeMap.start).toEqual({ longitude: 16.55, latitude: 49.24, zoom: 12 })
  })
  it('opens over Czechia for the first time', () => {
    openDrawing()
    expect(fakeMap.start).toEqual(CZECHIA)
  })
  it('opens at the course when it has one', () => {
    keepView({ longitude: 16.55, latitude: 49.24, zoom: 10 })
    openDrawing({ initial: through([A, B, C]) })
    expect(fakeMap.start).toHaveProperty('bounds')
  })
  it.each(['', 'nonsense', '1 2', '1 2 3 4', '999 50 9', '15 50 99', '15  9', 'NaN 50 9'])('does not trust what is stored: "%s"', (stored) => {
    localStorage.setItem('airq.drawing.view', stored)
    expect(lastView()).toEqual(CZECHIA)
  })
})
