import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSaveKey } from '../hooks/useSaveKey'
import { saveKey, shownKeys } from '../utils/saveKey'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const press = (key: string, more: object = {}) => saveKey({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more })

describe('the keys for saving', () => {
  it.each([
    ['s', { ctrlKey: true }, 'save'], ['s', { metaKey: true }, 'save'],
    // With Shift or Caps Lock the letter is a capital.
    ['S', { ctrlKey: true }, 'save'], ['S', { ctrlKey: true, shiftKey: true }, 'saveAs'], ['s', { metaKey: true, shiftKey: true }, 'saveAs'],
    ['s', {}, null], ['d', { ctrlKey: true }, null],
    // AltGr+S on a Czech keyboard writes a letter.
    ['s', { ctrlKey: true, altKey: true }, null],
  ])('%s %o', (key, more, expected) => expect(press(key, more)).toBe(expected))

  it('are called as on this computer', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
    expect([shownKeys('Ctrl+S'), shownKeys('Ctrl+Shift+S')]).toEqual(['Ctrl+S', 'Ctrl+Shift+S'])
    platform.mockReturnValue('MacIntel')
    expect([shownKeys('Ctrl+S'), shownKeys('Ctrl+Shift+S')]).toEqual(['⌘S', '⇧⌘S'])
  })
})

describe('the page', () => {
  const Page = ({ isOn, onSave }: { isOn: boolean; onSave: () => void }) => { useSaveKey(isOn, onSave); return <input aria-label="field" /> }

  // The browser would offer to save the page, which looks like saving the competition.
  it('never gives Ctrl+S to the browser, not even from a field', () => {
    const onSave = vi.fn()
    const { rerender } = render(<Page isOn onSave={onSave} />)
    expect(fireEvent.keyDown(screen.getByLabelText('field'), { key: 's', ctrlKey: true })).toBe(false)
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(fireEvent.keyDown(window, { key: 's' })).toBe(true)
    // Held down it asks once.
    expect(fireEvent.keyDown(window, { key: 's', ctrlKey: true, repeat: true })).toBe(false)
    // Off while the drawing is open, which takes the key itself.
    rerender(<Page isOn={false} onSave={onSave} />)
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    expect(onSave).toHaveBeenCalledTimes(1)
  })
})
