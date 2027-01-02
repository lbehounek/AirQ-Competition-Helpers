// The list on a phone (2026-12-31): a sheet over the map, because the map had a third of the screen.

import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clickMap, resetFakeMap } from './support/fakeMap'
import { button, openDrawing, press, row, through } from './support/screen'
import { A, B, C } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => {
  localStorage.clear()
  resetFakeMap()
  // jsdom lays nothing out; this one says that everything is as wide as a phone.
  vi.stubGlobal('ResizeObserver', class {
    private readonly tell: (entries: unknown[]) => void
    constructor(tell: (entries: unknown[]) => void) { this.tell = tell }
    observe(target: Element) { act(() => this.tell([{ target, contentRect: { width: 390, height: 700 } }])) }
    unobserve() {}
    disconnect() {}
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const handle = () => screen.getByTestId('sheet-handle')
const list = () => screen.queryByRole('list', { name: 'Body a úseky trati' })
const course = { ...through([A, B, C]), course: 'abc' }

describe('the list on a phone', () => {
  it('begins as one line with the length of the course, and opens by a tap and by the arrows', () => {
    openDrawing({ initial: course })
    expect(handle()).toHaveTextContent(/^Celkem \d+,\d\skm · \d+,\d\sNM$/)
    expect(handle()).toHaveAttribute('aria-expanded', 'false')
    expect(list()).toBeNull()
    fireEvent.click(handle())
    expect(list()).toBeVisible()
    expect(handle()).toHaveAttribute('aria-expanded', 'true')
    // The line says the length already.
    expect(screen.getAllByText(/^Celkem/)).toHaveLength(1)
    fireEvent.keyDown(handle(), { key: 'ArrowDown' })
    expect(list()).toBeNull()
    fireEvent.keyDown(handle(), { key: 'ArrowUp' })
    expect(list()).toBeVisible()
  })

  // 2026-12-31: a finger that pulled gets no click, and the key after it was taken for that click.
  it('is pulled by a finger, and Enter works right after it', () => {
    // The line is 52 px high and the room under the tools 700.
    const heights = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.dataset.testid === 'sheet-handle' ? 52 : 700 })
    openDrawing({ initial: course })
    const pointer = (type: string, y: number) =>
      act(() => { handle().dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientY: y }), { pointerId: 1, isPrimary: true })) })
    pointer('pointerdown', 500)
    pointer('pointermove', 180)
    pointer('pointerup', 180)
    expect(list()).toBeVisible()
    const half = handle().title
    fireEvent.click(handle(), { detail: 0 })
    expect(handle().title).not.toBe(half)
    expect(list()).toBeVisible()
    heights.mockRestore()
  })

  // Regression, 2027-01-02: an element around the line was taken for the sheet. It had no height and
  // nothing before it, so with the first move of the finger the map was gone and the sheet jumped.
  it('keeps the map as high as it was while the finger pulls', () => {
    const heights = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.dataset.testid === 'sheet-handle' ? 52 : 700 })
    openDrawing({ initial: course })
    const pointer = (type: string, y: number) =>
      act(() => { handle().dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientY: y }), { pointerId: 1, isPrimary: true })) })
    pointer('pointerdown', 500)
    pointer('pointermove', 400)
    expect(getComputedStyle(document.querySelector('[data-tour="draw-map"]')!).flex).toBe('0 0 700px')
    pointer('pointerup', 400)
    heights.mockRestore()
  })

  it('says in its line what to do first', () => {
    openDrawing()
    expect(handle()).toHaveTextContent('Klikněte do mapy na SP, otočné body a FP')
    clickMap(A)
    expect(handle()).toHaveTextContent('Klikněte do mapy na další bod')
    clickMap(B)
    // Drawing goes on over the whole map.
    expect(list()).toBeNull()
    expect(handle()).toHaveTextContent(/^Celkem/)
  })

  it('comes up when a leg or a point is picked on the map', () => {
    openDrawing({ initial: course })
    clickMap(B, 0)
    expect(row('SP → TP 1')).toHaveAttribute('aria-expanded', 'true')
  })

  it('comes up with what is left before the course can be used, and has the focus there', () => {
    const { onApply } = openDrawing({ initial: through([A, B]) })
    press('Použít trať')
    expect(document.activeElement).toHaveTextContent('Přidejte další body, aspoň 1')
    expect(onApply).not.toHaveBeenCalled()
  })

  it('shows its messages when folded, and gives room to the choice of airspace', async () => {
    openDrawing({ initial: through([A, B, C], { 0: { chosen: true }, 1: { chosen: true } }) })
    press('Vést\u00a0podél mapy')
    expect(screen.getByText(/není co navrhovat/)).toBeVisible()
    expect(list()).toBeNull()
    press('Letecké prostory')
    expect(screen.getByRole('dialog', { name: 'Letecké prostory' })).toBeVisible()
    expect(list()).not.toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'Zavřít' }).find((one) => one.closest('[role="dialog"]'))!)
    // As it was before.
    expect(list()).toBeNull()
    expect(button('Letecké prostory')).toHaveFocus()
  })
})
