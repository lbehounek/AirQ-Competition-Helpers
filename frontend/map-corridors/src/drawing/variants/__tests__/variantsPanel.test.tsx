import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { movePoint, type CourseDrawing } from '@airq/shared-route-network'
import { clickMap, resetFakeMap } from '../../__tests__/support/fakeMap'
import { button, openDrawing, press, through } from '../../__tests__/support/screen'
import { A, B, C, D } from '../../__tests__/support/smallNetwork'
import { closeDisk, openWithVariants, variant } from './support'

vi.mock('../../../mapEngine', async () => (await import('../../__tests__/support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); closeDisk(); vi.restoreAllMocks() })

const ROUTE = through([A, B, C]), OTHER = movePoint(ROUTE, 'p1', D), THIRD = movePoint(ROUTE, 'p2', D)
const TWO = { open: 'a', variants: [variant('a', 'A', ROUTE), variant('b', 'B', OTHER)] }
const show = () => press(/Ukázat všechny varianty$|^Varianty trati$/)
const panel = () => screen.getByRole('region', { name: 'Varianty trati' })
const card = (name: string) => within(panel()).getByRole('listitem', { name })
const more = async (name: string, what: string) => { press(`Další možnosti: ${name}`); fireEvent.click(await screen.findByRole('menuitem', { name: what })) }
/** A new drawing opens with adding on. */
const addD = () => clickMap(D)
const points = (drawing: CourseDrawing) => drawing.points.map(({ at }) => at)

describe('the list', () => {
  it('says which one is on screen, which is used, and what each is like', async () => {
    await openWithVariants({ initial: ROUTE, stored: TWO, used: { ...OTHER, course: null } })
    show()
    expect(card('A')).toHaveTextContent('Na obrazovce')
    expect(card('A')).not.toHaveTextContent('Použitá trať')
    expect(card('B')).toHaveTextContent('Použitá trať')
    expect(card('B')).toHaveTextContent('2 úseky')
    expect(panel()).toHaveTextContent('2 z 12')
    // A change on the map shows the list of the course again, where the change is.
    addD()
    show()
    expect(card('A')).toHaveTextContent('upraveno')
    expect(card('A')).toHaveTextContent('3 úseky')
  })

  it('explains variants while there are none, and nothing at all before there is a point', async () => {
    await openWithVariants()
    expect(screen.queryByRole('button', { name: 'Varianty trati' })).toBeNull()
    clickMap(A)
    clickMap(B)
    show()
    expect(panel()).toHaveTextContent('Varianta je pojmenovaná verze trati')
    press('Uložit jako novou variantu')
    expect(await screen.findByRole('textbox', { name: 'Název nové varianty' })).toBeVisible()
  })

  it('is not there where nothing is kept', () => {
    openDrawing({ initial: ROUTE })
    expect(screen.queryByRole('button', { name: /[Vv]arianty/ })).toBeNull()
  })

  it('closes by Escape and gives the focus back', async () => {
    await openWithVariants({ initial: ROUTE, stored: TWO })
    show()
    expect(button('Zavřít varianty')).toHaveFocus()
    act(() => { fireEvent.keyDown(button('Zavřít varianty'), { key: 'Escape' }) })
    expect(screen.queryByRole('region', { name: 'Varianty trati' })).toBeNull()
    expect(button(/^A: varianta na obrazovce/)).toHaveFocus()
  })

  it('saves the course in use, when it is no variant, without opening it', async () => {
    const { names, open } = await openWithVariants({ initial: ROUTE, stored: TWO, used: THIRD })
    show()
    expect(panel()).toHaveTextContent('Použitá trať není uložená jako varianta.')
    press('Uložit jako variantu')
    await waitFor(() => expect(names()).toEqual(['A', 'B', 'Varianta A']))
    expect(open()).toBe('A')
    expect(card('Varianta A')).toHaveTextContent('Použitá trať')
    expect(panel()).not.toHaveTextContent('není uložená')
  })
})

describe('opening', () => {
  it('a saved one from a saved one asks nothing, and can be taken back', async () => {
    const { onDraft, open } = await openWithVariants({ initial: ROUTE, stored: TWO })
    show()
    press('Otevřít „B“')
    expect(points(onDraft.mock.lastCall![0])).toEqual([A, D, C])
    expect(open()).toBe('B')
    expect(screen.getByTestId('toast')).toHaveTextContent('Otevřeno: „B“')
    expect(screen.queryByRole('region', { name: 'Varianty trati' })).toBeNull()
    press('Zpět: otevření „B“')
    expect(points(onDraft.mock.lastCall![0])).toEqual([A, B, C])
    expect(open()).toBe('A')
  })

  // Nothing may be lost without being asked.
  it('from an edited one asks, and can save it first', async () => {
    const { onDraft, variants } = await openWithVariants({ initial: ROUTE, stored: TWO })
    addD()
    show()
    press('Otevřít „B“')
    const question = screen.getByRole('dialog', { name: 'Otevřít „B“?' })
    expect(question).toHaveTextContent('jiná, než jak je uložená ve „A“')
    fireEvent.click(within(question).getByRole('button', { name: 'Uložit do „A“ a otevřít' }))
    await waitFor(() => expect(points(onDraft.mock.lastCall![0])).toEqual([A, D, C]))
    expect(points(variants().variants[0].drawing)).toEqual([A, B, C, D])
  })
  it('without saving leaves the variant as it was, and the step back brings the work back', async () => {
    const { onDraft, variants } = await openWithVariants({ initial: ROUTE, stored: TWO })
    addD()
    show()
    press('Otevřít „B“')
    press('Otevřít bez uložení')
    expect(points(variants().variants[0].drawing)).toEqual([A, B, C])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    press('Zpět: otevření „B“')
    expect(points(onDraft.mock.lastCall![0])).toEqual([A, B, C, D])
    expect(button(/^A, upraveno/)).toBeVisible()
  })
  it('stays when nobody decides', async () => {
    const { open } = await openWithVariants({ initial: ROUTE, stored: TWO })
    addD()
    show()
    press('Otevřít „B“')
    press('Zůstat')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(open()).toBe('A')
  })
  it('over a course that is no variant can keep that one as a new one', async () => {
    const { names, open } = await openWithVariants({ initial: THIRD, stored: { ...TWO, open: null } })
    show()
    press('Otevřít „B“')
    expect(screen.getByRole('dialog')).toHaveTextContent('ještě není žádnou variantou')
    press('Uložit jako novou a otevřít')
    await waitFor(() => expect(open()).toBe('B'))
    expect(names()).toEqual(['A', 'B', 'Varianta A'])
  })
  it('does not ask about the course in use: that one stays used', async () => {
    const { open } = await openWithVariants({ initial: THIRD, used: THIRD, stored: { ...TWO, open: null } })
    show()
    press('Otevřít „B“')
    expect(open()).toBe('B')
  })
})

describe('the other changes', () => {
  it('goes back to the saved state, and forth again', async () => {
    const { onDraft } = await openWithVariants({ initial: ROUTE, stored: TWO })
    addD()
    show()
    press('Vrátit k uložené „A“')
    expect(points(onDraft.mock.lastCall![0])).toEqual([A, B, C])
    press('Zpět: návrat k uložené „A“')
    expect(points(onDraft.mock.lastCall![0])).toEqual([A, B, C, D])
  })
  it('renames, and an empty name changes nothing', async () => {
    const { names } = await openWithVariants({ initial: ROUTE, stored: TWO })
    show()
    for (const [name, expected] of [['', 'B'], ['Delší', 'Delší']]) {
      await more('B', 'Přejmenovat')
      const field = await screen.findByRole('textbox', { name: 'Název varianty' })
      fireEvent.change(field, { target: { value: name } })
      fireEvent.submit(field.closest('form')!)
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(names()).toEqual(['A', expected])
    }
    press('Zpět: přejmenování na „Delší“')
    expect(names()).toEqual(['A', 'B'])
  })
  it('makes a copy', async () => {
    const { names, open } = await openWithVariants({ initial: ROUTE, stored: TWO })
    show()
    await more('A', 'Duplikovat')
    expect(names()).toEqual(['A', 'A (kopie)', 'B'])
    expect(open()).toBe('A')
  })
  it('deletes without a question, because it can be taken back, and the focus goes to the next one', async () => {
    const { names, onDisk } = await openWithVariants({ initial: ROUTE, stored: TWO })
    show()
    await more('B', 'Smazat')
    expect(names()).toEqual(['A'])
    await waitFor(() => expect(screen.getByTestId('toast')).toHaveTextContent('Smazána varianta „B“'))
    await waitFor(() => expect(card('A')).toHaveFocus())
    fireEvent.click(within(screen.getByTestId('toast')).getByRole('button', { name: 'Zpět' }))
    expect(names()).toEqual(['A', 'B'])
    expect((await onDisk()).variants).toHaveLength(2)
  })

  // 2027-01-01: the used course A was opened while B was the open one; the next save would have gone to B.
  it('keeps to the variant of the drawing, whichever was opened last', async () => {
    const { onDraft, variants } = await openWithVariants({ initial: ROUTE, stored: { ...TWO, open: 'b' } })
    addD()
    expect(onDraft.mock.lastCall![0].variant).toBe('a')
    expect(button(/^A, upraveno/)).toBeVisible()
    press('Uložit')
    await waitFor(() => expect(points(variants().variants[0].drawing)).toEqual([A, B, C, D]))
    expect(points(variants().variants[1].drawing)).toEqual([A, D, C])
  })
})

/** A disk on which writing the variants fails or hangs until `heal`. */
function brokenDisk(hooks: { before?: (what: 'readJSONResult' | 'writeJSON') => unknown }, how: 'full' | 'hangs') {
  let go: () => void = () => {}
  const waiting = new Promise<void>((done) => { go = done })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  hooks.before = (what) => {
    if (what !== 'writeJSON') return
    if (how === 'hangs') return waiting
    throw new DOMException('full', 'QuotaExceededError')
  }
  return () => { hooks.before = undefined; go() }
}

// 2027-01-02: on a full disk B was opened anyway, and its draft took the place of the only copy of the edited A.
describe('"Uložit do „A“ a otevřít" when the disk does not take it', () => {
  const ask = async () => {
    const opened = await openWithVariants({ initial: ROUTE, stored: TWO })
    addD()
    show()
    press('Otevřít „B“')
    return opened
  }
  const question = () => screen.getByRole('dialog', { name: 'Otevřít „B“?' })

  it('stays with A, says why, and opens B once there is room', async () => {
    const { hooks, onDraft, onDisk } = await ask(), heal = brokenDisk(hooks, 'full')
    press('Uložit do „A“ a otevřít')
    await waitFor(() => expect(question()).toHaveTextContent('Uložit se nepodařilo, proto se „B“ neotevřela'))
    expect(points(onDraft.mock.lastCall![0])).toEqual([A, B, C, D])
    heal()
    press('Uložit do „A“ a otevřít')
    await waitFor(() => expect(points(onDraft.mock.lastCall![0])).toEqual([A, D, C]))
    expect(points((await onDisk()).variants[0].drawing)).toEqual([A, B, C, D])
  })
  it('asks again when B is to be opened later: A still is only in the window', async () => {
    const { hooks, onDraft } = await ask()
    brokenDisk(hooks, 'full')
    press('Uložit do „A“ a otevřít')
    await waitFor(() => expect(question()).toHaveTextContent('nepodařilo'))
    press('Zůstat')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    press('Otevřít „B“')
    expect(await screen.findByText(/Uložení do „A“ se ještě nedostalo na disk/)).toBeVisible()
    expect(points(onDraft.mock.lastCall![0])).toEqual([A, B, C, D])
  })
  it('shows that it waits, and whoever stays is not taken to B later', async () => {
    const { hooks, onDraft, onDisk } = await ask(), heal = brokenDisk(hooks, 'hangs')
    press('Uložit do „A“ a otevřít')
    expect(within(question()).getByRole('button', { name: 'Ukládám…' })).toBeDisabled()
    press('Zůstat')
    heal()
    expect(points((await onDisk()).variants[0].drawing)).toEqual([A, B, C, D])
    await act(async () => { await new Promise((done) => setTimeout(done, 50)) })
    expect(points(onDraft.mock.lastCall![0])).toEqual([A, B, C, D])
  })
})

describe('variants that cannot be shown', () => {
  it('are said to be loading', async () => {
    let go: () => void = () => {}
    await openWithVariants({ initial: ROUTE, stored: TWO, before: (what) => (what === 'readJSONResult' ? new Promise<void>((done) => { go = done }) : undefined) })
    show()
    expect(panel()).toHaveTextContent('Načítám varianty…')
    await waitFor(() => { go(); expect(card('A')).toBeVisible() })
  })
  it('when damaged are kept as a copy, and one can begin again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { names } = await openWithVariants({ initial: ROUTE, stored: { version: 1, variants: 'nonsense' } })
    // Said over the course as well, where somebody who never opens the list will see it.
    press('Ukázat varianty')
    expect(within(panel()).getByRole('alert')).toBeVisible()
    press('Začít bez variant')
    expect(names()).toEqual([])
    expect(panel()).toHaveTextContent('Varianta je pojmenovaná verze trati')
  })
  it('of a newer app cannot be changed here', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {})
    await openWithVariants({ initial: ROUTE, stored: { version: 99, variants: [] } })
    show()
    expect(within(panel()).getByRole('alert')).toBeVisible()
    expect(within(panel()).queryByRole('button', { name: /Začít|Uložit/ })).toBeNull()
    press('Uložit')
    // The window says why no variant can be saved; the file still can.
    expect(await screen.findByRole('dialog', { name: 'Možnosti uložení' })).toHaveTextContent(/nov/)
  })
  it('that could not be read are tried again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {})
    let isBroken = true
    await openWithVariants({ initial: ROUTE, stored: TWO, before: (what) => { if (what === 'readJSONResult' && isBroken) throw new DOMException('no', 'NotReadableError') } })
    await screen.findByRole('button', { name: 'Ukázat varianty' })
    press('Ukázat varianty')
    isBroken = false
    press('Zkusit znovu')
    await waitFor(() => expect(card('B')).toBeVisible())
  })
  it('names those that were lost', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {})
    await openWithVariants({ initial: ROUTE, stored: { version: 1, open: 'a', variants: [TWO.variants[0], { id: 'x', name: 'Ztracená', drawing: 7 }] } })
    show()
    expect(within(panel()).getByRole('alert')).toHaveTextContent('„Ztracená“')
    expect(card('A')).toBeVisible()
  })
})
