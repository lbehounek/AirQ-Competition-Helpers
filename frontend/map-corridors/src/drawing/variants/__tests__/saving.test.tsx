import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { movePoint } from '@airq/shared-route-network'
import { clickMap, resetFakeMap } from '../../__tests__/support/fakeMap'
import { button, openDrawing, press, row, said, through } from '../../__tests__/support/screen'
import { A, B, C, D } from '../../__tests__/support/smallNetwork'
import { closeDisk, openWithVariants, variant } from './support'

vi.mock('../../../mapEngine', async () => (await import('../../__tests__/support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); closeDisk(); vi.restoreAllMocks() })

const ROUTE = through([A, B, C])
const ONE = { open: 'a', variants: [variant('a', 'A', ROUTE)] }
const keys = (key: string, more: object = {}, target: Element | Window = window) => { let isLeft = true; act(() => { isLeft = fireEvent.keyDown(target, { key, ctrlKey: true, ...more }) }); return isLeft }
const menu = () => screen.findByRole('dialog', { name: 'Možnosti uložení' })
const field = () => screen.findByRole('textbox', { name: 'Název nové varianty' })
const toast = (text: string | RegExp) => waitFor(() => expect(screen.getByTestId('toast')).toHaveTextContent(text))

describe('the first save', () => {
  it('asks for the name with one to take or to write over, and stores the variant', async () => {
    const { names, open, onDisk } = await openWithVariants({ initial: ROUTE })
    press('Uložit')
    const name = await field()
    expect(name).toHaveValue('Varianta A')
    await waitFor(() => expect(name).toHaveFocus())
    expect([(name as HTMLInputElement).selectionStart, (name as HTMLInputElement).selectionEnd]).toEqual([0, 10])
    fireEvent.change(name, { target: { value: 'Po silnici' } })
    fireEvent.submit(name.closest('form')!)
    await toast('Uložena nová varianta „Po silnici“')
    expect(said()).toBe('Uložena nová varianta „Po silnici“')
    expect([names(), open()]).toEqual([['Po silnici'], 'Po silnici'])
    expect((await onDisk()).variants[0].drawing.points).toHaveLength(3)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(button(/^Po silnici: varianta na obrazovce/)).toBeVisible()
  })

  it('takes the offered name also for an empty one', async () => {
    const { names } = await openWithVariants({ initial: ROUTE })
    press('Uložit')
    const name = await field()
    fireEvent.change(name, { target: { value: '  ' } })
    fireEvent.submit(name.closest('form')!)
    await waitFor(() => expect(names()).toEqual(['Varianta A']))
  })

  it('says that there is nothing to save yet', async () => {
    await openWithVariants()
    press('Uložit')
    await toast('Zatím není co uložit')
    expect(screen.queryByRole('dialog')).toBeNull()
    // The file is offered all the same: there may be photos.
    press('Možnosti uložení')
    expect(within(await menu()).getByRole('button', { name: 'Uložit soutěž do souboru…' })).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Název nové varianty' })).toBeNull()
  })
})

describe('saving an open variant', () => {
  it('overwrites it at once, and the step back gives the variant back and leaves the drawing', async () => {
    const { variants, onDraft } = await openWithVariants({ initial: ROUTE, stored: ONE })
    clickMap(D)
    const drawn = onDraft.mock.lastCall![0]
    expect(drawn.points).toHaveLength(4)
    press('Uložit')
    await toast('Uloženo do „A“')
    expect(variants().variants[0].drawing.points).toHaveLength(4)
    press('Zpět: uložení do „A“')
    await toast('Vráceno: uložení do „A“')
    expect(variants().variants[0].drawing.points).toHaveLength(3)
    expect(onDraft.mock.lastCall![0]).toBe(drawn)
    fireEvent.click(within(screen.getByTestId('toast')).getByRole('button', { name: 'Znovu' }))
    expect(variants().variants[0].drawing.points).toHaveLength(4)
  })

  it('says since when it is saved when nothing has changed, and makes no step', async () => {
    await openWithVariants({ initial: ROUTE, stored: ONE })
    press('Uložit')
    await toast(/^Vše je uložené ve „A“, /)
    expect(button('Zpět: není co')).toBeDisabled()
  })

  it('never writes a course from a file over it', async () => {
    const other = { ...movePoint(ROUTE, 'p1', D), points: [{ id: 'x', at: A }, { id: 'y', at: D }, { id: 'z', at: C }] }
    const { variants } = await openWithVariants({ initial: other, stored: ONE })
    press('Uložit')
    expect(await field()).toHaveValue('Varianta A')
    expect(variants().variants[0].drawing.points[1].at).toEqual(B)
  })
})

describe('the keys', () => {
  it('save, and the browser never gets them', async () => {
    const { names } = await openWithVariants({ initial: ROUTE, stored: ONE })
    expect(keys('s')).toBe(false)
    await toast('Vše je uložené')
    expect(keys('S', { shiftKey: true })).toBe(false)
    const name = await field()
    await waitFor(() => expect(name).toHaveFocus())
    expect(name).toHaveValue('Varianta A')
    // The same keys again in the window mean yes.
    expect(keys('s', {}, name)).toBe(false)
    await waitFor(() => expect(names()).toEqual(['A', 'Varianta A']))
    expect(keys('s', { repeat: true })).toBe(false)
  })
  it('belong to the text in a field, except for saving', async () => {
    await openWithVariants({ initial: ROUTE, stored: ONE })
    const input = document.body.appendChild(document.createElement('input'))
    expect(keys('z', {}, input)).toBe(true)
    expect(keys('s', {}, input)).toBe(false)
    input.remove()
  })
})

describe('the menu', () => {
  it('has the file, by the way the app has already', async () => {
    const { onSaveToFile } = await openWithVariants({ initial: ROUTE, stored: ONE })
    press('Možnosti uložení')
    const open = await menu()
    expect(open).toHaveTextContent('Uloženo ve „A“')
    expect(open).toHaveTextContent('Rozkreslený stav se ukládá sám')
    fireEvent.click(within(open).getByRole('button', { name: 'Uložit soutěž do souboru…' }))
    expect(onSaveToFile).toHaveBeenCalledTimes(1)
  })
  it('without a name to choose at the limit, with the way to the list', async () => {
    const full = Array.from({ length: 12 }, (_, i) => variant(`v${i}`, `V${i}`, movePoint(ROUTE, 'p2', [15, 50 + i / 100])))
    await openWithVariants({ initial: ROUTE, stored: { open: null, variants: full } })
    press('Možnosti uložení')
    const open = await menu()
    expect(within(open).queryByRole('textbox')).toBeNull()
    expect(open).toHaveTextContent('12')
    fireEvent.click(within(open).getByRole('button', { name: 'Ukázat varianty' }))
    expect(screen.getByRole('region', { name: 'Varianty trati' })).toBeVisible()
  })
  it('is only the file where nothing is kept, and nothing where there is no file either', async () => {
    const onSaveToFile = vi.fn()
    openDrawing({ initial: ROUTE, onSaveToFile })
    press('Uložit')
    fireEvent.click(within(await menu()).getByRole('button', { name: 'Uložit soutěž do souboru…' }))
    expect(onSaveToFile).toHaveBeenCalledTimes(1)
    cleanup()
    openDrawing({ initial: ROUTE })
    expect(screen.queryByRole('button', { name: 'Uložit' })).toBeNull()
    // And the key still does not open the window of the browser.
    expect(keys('s')).toBe(false)
  })
})

describe('a save that fails', () => {
  // The alert over the page says why and tries again (SaveStatus, courseVariants.spec.ts).
  it('is never called saved, and stays owed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { hooks, names, onDisk } = await openWithVariants({ initial: ROUTE })
    const written = vi.fn(() => { throw new DOMException('full', 'QuotaExceededError') })
    hooks.before = (what) => { if (what === 'writeJSON') written() }
    press('Uložit')
    fireEvent.submit((await field()).closest('form')!)
    await waitFor(() => expect(written).toHaveBeenCalled())
    await act(async () => { await new Promise((done) => setTimeout(done, 50)) })
    expect(screen.queryByTestId('toast')).toBeNull()
    expect(names()).toEqual(['Varianta A'])
    hooks.before = undefined
    expect((await onDisk()).variants).toHaveLength(1)
  })
})

describe('the message over the map', () => {
  it('names the step, offers the opposite, and goes with the next change', () => {
    openDrawing({ initial: ROUTE })
    fireEvent.click(row('TP 1'))
    act(() => { fireEvent.keyDown(window, { key: 'Delete' }) })
    press('Zpět: smazání TP 1')
    expect(screen.getByTestId('toast')).toHaveTextContent('Vráceno: smazání TP 1')
    expect(said()).toBe('Vráceno: smazání TP 1')
    fireEvent.click(within(screen.getByTestId('toast')).getByRole('button', { name: 'Znovu' }))
    expect(screen.getByTestId('toast')).toHaveTextContent('Zopakováno: smazání TP 1')
    fireEvent.click(within(screen.getByTestId('toast')).getByRole('button', { name: 'Zpět' }))
    clickMap(D)
    expect(screen.queryByTestId('toast')).toBeNull()
  })
  it('goes away by itself, but not from under the mouse', () => {
    vi.useFakeTimers()
    try {
      openDrawing({ initial: ROUTE })
      clickMap(D)
      press(/^Zpět:/)
      fireEvent.mouseEnter(screen.getByTestId('toast'))
      act(() => { vi.advanceTimersByTime(60_000) })
      fireEvent.mouseLeave(screen.getByTestId('toast'))
      act(() => { vi.advanceTimersByTime(7_000) })
      expect(screen.getByTestId('toast')).toBeVisible()
      act(() => { vi.advanceTimersByTime(2_000) })
      expect(screen.queryByTestId('toast')).toBeNull()
    } finally { vi.useRealTimers() }
  })
})
