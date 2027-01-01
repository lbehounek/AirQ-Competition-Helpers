// 2026-12-31: on a phone the outputs were two or three swipes away at the end of the row.

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MapTools } from '../components/MapTools'
import { GIVEN_UP, isGivenUp } from '../components/mapTools/toolFit'
import { MAP_STYLES } from '../config/mapProviders'
import { I18nProvider } from '../contexts/I18nContext'

type Props = Parameters<typeof MapTools>[0]
const STYLES = MAP_STYLES.filter(({ id }) => id.startsWith('mapy'))

/** The tools in a row where only `level` steps down the list make them fit. */
function openTools(atFirst: number, more: Partial<Props> = {}) {
  let given = 0, level = atFirst, width = 0
  // jsdom has no widths: the row is too long until enough of it has been given up.
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.dataset.testid === 'map-tools' && given++ < level ? 2000 : 0
  })
  const watchers = new Set<() => void>()
  vi.stubGlobal('ResizeObserver', class {
    tell: () => void
    constructor(onSize: (entries: object[]) => void) { this.tell = () => onSize([{ contentRect: { width } }]) }
    observe() { watchers.add(this.tell) }
    unobserve() {}
    disconnect() { watchers.delete(this.tell) }
  })
  /** What a browser does before it paints. */
  const beforePainting = () => act(() => watchers.forEach((tell) => tell()))
  const calls = { onOpenAnswerSheet: vi.fn(), onExportKml: vi.fn(), onPrintMap: vi.fn(), onPlace: vi.fn(), onMapStyleChange: vi.fn(), onUse1NmAfterSpChange: vi.fn() }
  const props: Props = {
    loading: false, onFiles: async () => {}, fileInputRef: { current: null }, onDraw: () => {}, drawWhat: 'edit', mapStyleId: 'mapy-basic', availableStyles: STYLES,
    discipline: 'rally', use1NmAfterSp: false, exportingKml: false, printingMap: false, ...calls, ...more,
  }
  const page = (now: Props) => <I18nProvider><MapTools {...now} /></I18nProvider>
  const { rerender } = render(page(props))
  beforePainting()
  /** Another width, in which another level fits. */
  const turn = (next: number) => { given = 0; level = next; width += 1; beforePainting() }
  return { calls, turn, change: (next: Partial<Props>) => { rerender(page({ ...props, ...next })); beforePainting() } }
}
const row = () => within(screen.getByTestId('map-tools'))
const openMore = () => { fireEvent.click(screen.getByTestId('more-button')); return within(screen.getByRole('dialog', { name: 'Více' })) }

beforeEach(() => { localStorage.clear(); localStorage.setItem('app-locale', 'cz') })
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('the tools of the map', () => {
  it('are all in the row when they fit, without "More"', () => {
    openTools(0)
    for (const name of ['Načíst KML nebo fotky', 'Upravit trať', 'Odpovědní list', 'Exportovat KML', 'Tisk mapy']) expect(row().getByRole('button', { name })).toBeVisible()
    expect(row().getByRole('checkbox', { name: 'Koridor začíná 1 NM po SP' })).toBeInTheDocument()
    expect(screen.queryByTestId('more-button')).toBeNull()
  })

  it('give up the least used first, and the places for photos and signs last, which a mouse drags', () => {
    expect(isGivenUp('option', GIVEN_UP.indexOf('option'))).toBe(false)
    openTools(GIVEN_UP.indexOf('option') + 1)
    expect(openMore().getAllByRole('group')).toHaveLength(1)
    expect(row().getByRole('button', { name: 'Odpovědní list', hidden: true })).toBeInTheDocument()
    expect(GIVEN_UP.indexOf('place')).toBeGreaterThan(GIVEN_UP.indexOf('results'))
  })

  it('that have no room are in "More" in labelled groups, and work from there', () => {
    const { calls } = openTools(GIVEN_UP.length)
    // The short word is for the eyes only.
    expect(row().getByRole('button', { name: 'Načíst KML nebo fotky' })).toHaveTextContent('Načíst')
    expect(row().getAllByRole('button')).toHaveLength(3)
    expect(screen.getByTestId('more-button')).toHaveAttribute('data-tour', 'results')
    const more = openMore()
    expect(more.getAllByRole('group').map((group) => group.getAttribute('aria-labelledby') && within(group).getByRole('heading').textContent)).toEqual(['Umístit na mapu', 'Hotové výstupy', 'Podklad mapy', 'Koridor'])
    expect(more.getByRole('button', { name: 'Mapa: Mapy.com' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(more.getByRole('checkbox', { name: 'Koridor začíná 1 NM po SP' }))
    expect(calls.onUse1NmAfterSpChange).toHaveBeenCalledWith(true)
    fireEvent.click(more.getByRole('button', { name: 'Znak' }))
    expect(calls.onPlace).toHaveBeenCalledWith('sign')
  })

  // 2027-01-01: for the first step of the measuring there is nothing in "More", so a turned phone closed it.
  it('in an open "More" stay there when the phone is turned, until all of them fit in the row', async () => {
    const { turn } = openTools(GIVEN_UP.length - 1)
    openMore()
    const sheet = screen.getByTestId('more-tools')
    turn(GIVEN_UP.indexOf('results') + 1)
    expect(screen.getByTestId('more-tools')).toBe(sheet)
    expect(within(sheet).getByRole('button', { name: 'Tisk mapy' })).toBeVisible()
    expect(within(sheet).queryByRole('button', { name: 'Znak' })).toBeNull()
    turn(0)
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByTestId('more-button')).toBeNull()
  })

  it('keep the focus on "More" when the phone is turned', () => {
    const { turn } = openTools(GIVEN_UP.length - 1)
    screen.getByTestId('more-button').focus()
    turn(GIVEN_UP.indexOf('results') + 1)
    expect(screen.getByTestId('more-button')).toHaveFocus()
  })

  // 2027-01-01: on the 280 px of a folded phone the button was cut by up to 18 px.
  it('leave even the word "More" out at last, for the eyes only', () => {
    openTools(GIVEN_UP.length)
    expect(screen.getByTestId('more-button')).toHaveTextContent('')
    expect(screen.getByRole('button', { name: 'Více' })).toBe(screen.getByTestId('more-button'))
  })

  it('that take long show it in "More", which closes when they are done', async () => {
    const { calls, change } = openTools(GIVEN_UP.length)
    const more = openMore()
    fireEvent.click(more.getByRole('button', { name: 'Tisk mapy' }))
    expect(calls.onPrintMap).toHaveBeenCalledOnce()
    change({ printingMap: true })
    const working = more.getByRole('button', { name: 'Připravuji mapu…' })
    expect(working).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(working)
    expect(calls.onPrintMap).toHaveBeenCalledOnce()
    change({ printingMap: false })
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
