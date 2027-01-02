import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { interpretDrawingKey } from '../drawingKeys'
import { clickMap, resetFakeMap } from './support/fakeMap'
import { button, openDrawing, press, row, rows, said, through } from './support/screen'
import { A, B, C } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(cleanup)

const key = (name: string, target: Element = document.body, more = {}) => fireEvent.keyDown(target, { key: name, ...more })
const isAdding = () => button('Přidávat body').getAttribute('aria-pressed') === 'true'
const isSelected = (name: string) => row(name).getAttribute('aria-expanded') === 'true'

describe('the keys of the drawing (2026-12-31)', () => {
  it.each(['Delete', 'Backspace'])('%s deletes the selected point, and Ctrl+Z gives it back', (name) => {
    openDrawing({ initial: through([A, B, C]) })
    fireEvent.click(row('TP 1'))
    key(name)
    expect(rows().filter((text) => /^TP|^SP|^FP/.test(text) && !text.includes('→'))).toHaveLength(2)
    expect(said()).toBe('Bod TP 1 smazán')
    key('z', document.body, { ctrlKey: true })
    expect(row('TP 1')).toBeDefined()
  })

  it('deletes nothing without a selected point, for a leg, or from a field', () => {
    const { onDraft } = openDrawing({ initial: through([A, B, C]) })
    key('Delete')
    fireEvent.click(row('SP → TP 1'))
    key('Delete')
    fireEvent.click(row('TP 1'))
    const field = document.body.appendChild(document.createElement('input'))
    key('Backspace', field)
    field.remove()
    expect(onDraft).not.toHaveBeenCalled()
  })

  it('Escape clears the selection first and then ends adding', () => {
    openDrawing()
    clickMap(A)
    clickMap(B)
    expect(isSelected('SP → FP')).toBe(true)
    key('Escape')
    expect([isSelected('SP → FP'), isAdding()]).toEqual([false, true])
    key('Escape')
    expect(isAdding()).toBe(false)
    expect(said()).toBe('Přidávání bodů skončilo')
  })

  it('Escape closes the airspace over the list before anything else', () => {
    openDrawing({ initial: through([A, B]) })
    fireEvent.click(row('SP'))
    press('Letecké prostory')
    key('Escape', screen.getByRole('dialog'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(isSelected('SP')).toBe(true)
    expect(button('Letecké prostory')).toHaveFocus()
  })

  it('Enter ends adding, but still presses a button', () => {
    openDrawing()
    clickMap(A)
    key('Enter', button(/^Zpět:/))
    expect(isAdding()).toBe(true)
    key('Enter')
    expect(isAdding()).toBe(false)
  })

  it('leaves alone what is used up, held down or meant for a window', () => {
    const press = (more: object) => interpretDrawingKey({ key: 'Escape', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, defaultPrevented: false, target: document.body, ...more })
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    expect(press({})).toBe('escape')
    expect(press({ defaultPrevented: true })).toBeNull()
    expect(press({ repeat: true })).toBeNull()
    expect(press({ altKey: true })).toBeNull()
    expect(press({ target: dialog })).toBeNull()
    expect(press({ key: 'Z', ctrlKey: true, shiftKey: true })).toBe('redo')
    expect(press({ key: 'Delete', ctrlKey: true })).toBeNull()
  })

  it('undoes from a panel beside the map, but not from a window over it, a menu or a text', () => {
    const undoFrom = (html: string) => {
      const box = document.createElement('div')
      box.innerHTML = html
      return interpretDrawingKey({ key: 'z', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, repeat: false, defaultPrevented: false, target: box.querySelector('[data-at]') })
    }
    expect(undoFrom('<div role="dialog"><button data-at></button></div>')).toBe('undo')
    expect(undoFrom('<div role="dialog"><input type="range" data-at></div>')).toBe('undo')
    expect(undoFrom('<div role="dialog"><input data-at></div>')).toBeNull()
    expect(undoFrom('<div class="MuiModal-root"><div role="dialog"><button data-at></button></div></div>')).toBeNull()
    expect(undoFrom('<div role="menu"><button data-at></button></div>')).toBeNull()
  })
})
