import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { movePoint } from '@airq/shared-route-network'
import { clickMap, resetFakeMap } from '../../__tests__/support/fakeMap'
import { button, openDrawing, press, row, said, through } from '../../__tests__/support/screen'
import { A, B, C, D, smallNetwork } from '../../__tests__/support/smallNetwork'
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
    expect(open).toHaveTextContent('Trať na obrazovce se ukládá sama')
    // 2027-01-02: it promised that no work gets lost, and a reload takes the steps back away.
    expect(open).toHaveTextContent('jen do zavření nebo obnovení stránky')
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
  // 2027-01-02: at the bare address of the map there was no "Uložit" and the key did nothing, without a word.
  it('says where the course is when it belongs to no competition, and makes one of it', async () => {
    const onFound = vi.fn()
    openDrawing({ initial: ROUTE, onFound })
    expect(keys('s')).toBe(false)
    const open = await menu()
    expect(open).toHaveTextContent('nepatří k žádné soutěži. Je jen na této adrese v tomto prohlížeči')
    expect(open).toHaveTextContent('Export KML')
    fireEvent.click(within(open).getByRole('button', { name: 'Založit soutěž' }))
    expect(onFound).toHaveBeenCalledTimes(1)
  })
  it('has the file where there are no variants, and says that nothing is kept', async () => {
    const onSaveToFile = vi.fn()
    openDrawing({ initial: ROUTE, onSaveToFile })
    press('Uložit')
    fireEvent.click(within(await menu()).getByRole('button', { name: 'Uložit soutěž do souboru…' }))
    expect(onSaveToFile).toHaveBeenCalledTimes(1)
    cleanup()
    openDrawing({ initial: ROUTE })
    press('Uložit')
    expect(await menu()).toHaveTextContent('Tady se nic neukládá')
    expect(screen.queryByRole('button', { name: 'Založit soutěž' })).toBeNull()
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

  // 2027-01-02: the menu and Ctrl+S said "Vše je uložené", and the key did not try again once there was room.
  it('is said in the menu and by the key, which tries again until it is stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { hooks, onDisk } = await openWithVariants({ initial: ROUTE, stored: ONE })
    clickMap(D)
    hooks.before = (what) => { if (what === 'writeJSON') throw new DOMException('full', 'QuotaExceededError') }
    keys('s')
    await act(async () => { await new Promise((done) => setTimeout(done, 50)) })
    keys('s')
    await toast('Neuloženo: poslední změny „A“ jsou jen v tomto okně.')
    press('Možnosti uložení')
    const open = await menu()
    expect(open).toHaveTextContent('Neuloženo')
    expect(open).not.toHaveTextContent('Uloženo ve')
    hooks.before = undefined
    fireEvent.click(within(open).getByRole('button', { name: /^Uložit do „A“/ }))
    await toast('Uloženo do „A“')
    // Read without a flush of the test: it is there already.
    expect((await onDisk()).variants[0].drawing.points).toHaveLength(4)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    keys('s')
    await toast('Vše je uložené ve „A“')
  })
})

describe('a save that takes long', () => {
  /** Press Ctrl+S with a disk that waits; gives what lets it go on. */
  const slowly = async () => {
    const opened = await openWithVariants({ initial: ROUTE, stored: ONE })
    let go: () => void = () => {}
    const waiting = new Promise<void>((done) => { go = done })
    opened.hooks.before = (what) => (what === 'writeJSON' ? waiting : undefined)
    clickMap(D)
    keys('s')
    return { ...opened, go: async () => { opened.hooks.before = undefined; go(); await opened.onDisk(); await act(async () => { await new Promise((done) => setTimeout(done, 20)) }) } }
  }

  it('is never called saved before it is', async () => {
    const { go } = await slowly()
    press('Možnosti uložení')
    expect(await menu()).toHaveTextContent('Ukládám do „A“…')
    act(() => { fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }) })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    keys('s')
    await toast('Ukládám do „A“…')
    await go()
    await toast('Uloženo do „A“')
  })
  // 2027-01-02: "Uloženo do „A“ · Zpět" came late and took back the point drawn meanwhile.
  it('offers no step back once something else was done', async () => {
    const { go, variants } = await slowly()
    clickMap(A)
    await go()
    await toast('Uloženo do „A“')
    expect(within(screen.getByTestId('toast')).queryByRole('button', { name: 'Zpět' })).toBeNull()
    expect(variants().variants[0].drawing.points).toHaveLength(4)
  })
  it('says nothing when it was taken back meanwhile', async () => {
    const { go } = await slowly()
    press('Zpět: uložení do „A“')
    await go()
    expect(screen.getByTestId('toast')).toHaveTextContent('Vráceno: uložení do „A“')
  })
})

describe('a variant saved while a way was being searched', () => {
  // 2027-01-02: it kept the straight line and was listed as unfinished for good.
  it('gets the way when it is found, without a step', async () => {
    const network = smallNetwork()
    let go: () => void = () => {}
    const waiting = new Promise<void>((done) => { go = done })
    const initial = through([A, B, C], { 0: { along: 'water', state: 'searching', scenic: true } })
    const { variants, onDisk } = await openWithVariants({ initial, readData: async (path) => { await waiting; return network.read(path) } })
    press('Uložit')
    fireEvent.submit((await field()).closest('form')!)
    await toast('Uložena nová varianta „Varianta A“')
    expect(variants().variants[0].drawing.legs[0].state).toBe('searching')
    go()
    await waitFor(() => expect(variants().variants[0].drawing.legs[0].state).toBe('done'))
    expect((await onDisk()).variants[0].drawing.legs[0].line.length).toBeGreaterThan(2)
    expect(button('Zpět: uložení „Varianta A“')).toBeEnabled()
    press(/Ukázat všechny varianty$/)
    expect(screen.getByRole('region', { name: 'Varianty trati' })).not.toHaveTextContent('nedokončená')
  })
})

describe('the window for saving', () => {
  // 2027-01-02: while it faded away it still caught the click meant for the map.
  it('lets a click through as soon as it begins to close', async () => {
    await openWithVariants({ initial: ROUTE, stored: ONE })
    press('Možnosti uložení')
    const window = (await menu()).closest<HTMLElement>('.MuiPopover-root')!
    expect(window).not.toHaveStyle({ pointerEvents: 'none' })
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }) })
    expect(window).toBeInTheDocument()
    expect(window).toHaveStyle({ pointerEvents: 'none' })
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
