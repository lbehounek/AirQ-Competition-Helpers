// The data about airspace are those of one country (2027-01-01). A course across the border
// looked free of prohibited areas, because nothing said that there are no data.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LngLat } from '@airq/shared-route-network'
import { resetFakeMap } from './support/fakeMap'
import { openDrawing, press, row, through } from './support/screen'
import { A, airspaceOf, B, C, smallNetwork } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const NO_DATA = 'Mimo Česko data o leteckých prostorech nemáme.'
const NO_BORDER = /nevíme přesně, kde končí/
/** Behind the border by the outline, but in a tile the map data have, as on the real border. */
const BEHIND: LngLat = [15.02, 50.19]
/** The same data with the border south of `BEHIND`. */
const network = (change: Record<string, unknown> = { covered: [[14, 49], [16.5, 49], [16.5, 50.17], [14, 50.17], [14, 49]] }) => {
  const small = smallNetwork()
  small.files['airspace.json'] = JSON.stringify({ ...airspaceOf(new Date().toISOString().slice(0, 10)), ...change })
  return small
}
const leg = (name: string) => row(name).parentElement!

describe('how far the airspace reaches', () => {
  it('is said at each leg that leaves the country and above the list', async () => {
    openDrawing({ initial: through([A, B, BEHIND, [15.3, 50.3], C]) }, network())
    await waitFor(() => expect(leg('TP 1 → TP 2')).toHaveTextContent(NO_DATA))
    expect(leg('TP 2 → TP 3')).toHaveTextContent(NO_DATA)
    expect(leg('TP 3 → FP')).toHaveTextContent(NO_DATA)
    expect(leg('SP → TP 1')).not.toHaveTextContent('Mimo Česko')
    expect(leg('TP 1 → TP 2').querySelector('[data-testid="PublicOffIcon"]')).not.toBeNull()
    expect(screen.getByText(`${NO_DATA} Za hranicí: 3 úseky.`)).toBeInTheDocument()
    expect(screen.queryByText(NO_BORDER)).toBeNull()
  })

  it('is not mentioned for a course inside', async () => {
    openDrawing({ initial: through([A, B, C]) }, network())
    await waitFor(() => expect(leg('SP → TP 1')).toHaveTextContent('2 prostory'))
    expect(screen.queryByText(/Mimo Česko/)).toBeNull()
    expect(screen.queryByText(NO_BORDER)).toBeNull()
  })

  // The data published before have no border. They must load, and nothing may be claimed.
  it.each([['without a border', {}], ['with an empty one', { covered: [] }]])('is said not to be known with data %s', async (_what, change) => {
    openDrawing({ initial: through([A, B, BEHIND]) }, network({ covered: undefined, ...change }))
    expect(await screen.findByText(NO_BORDER)).toBeInTheDocument()
    expect(leg('SP → TP 1')).toHaveTextContent('2 prostory')
    expect(screen.queryByText(/Mimo Česko/)).toBeNull()
  })

  it('is always in the choice of airspace, also when the data did not load', async () => {
    const small = network()
    small.breakFiles('airspace.json', 'unreachable')
    openDrawing({ initial: through([A, B, C]) }, small)
    press('Letecké prostory')
    expect(within(screen.getByRole('dialog', { name: 'Letecké prostory' })).getByText(/^Jen Česko, a jen prostory, které začínají pod 5 000 ft nebo FL 50/)).toBeInTheDocument()
  })
})

// 2027-01-01: the empty part of a tile behind the border was read as "nothing leads there".
describe('a place abroad in a tile of the map', () => {
  const STRAIGHT = 'Mimo Česko nemáme data, úsek může vést jen rovně.', NOTHING_THERE = 'Do 1 km od TP 1 není silnice, polní cesta, železnice, řeka ani vedení.'
  const reasonsAt = async (to: LngLat, files = network()) => {
    openDrawing({ initial: through([A, to, C]) }, files)
    fireEvent.click(row('SP → TP 1'))
    await waitFor(() => expect(screen.queryByText('Hledám cesty…')).toBeNull())
    await waitFor(() => expect(leg('SP → TP 1')).toHaveTextContent(/Mimo Česko nemáme data|Do 1 km od/))
    return [STRAIGHT, NOTHING_THERE].filter((text) => leg('SP → TP 1').textContent!.includes(text))
  }
  it('has no data, and that is the reason given', async () => { expect(await reasonsAt(BEHIND)).toEqual([STRAIGHT]) })
  it('inside the country nothing leads there', async () => { expect(await reasonsAt([15.02, 50.16])).toEqual([NOTHING_THERE]) })
})
