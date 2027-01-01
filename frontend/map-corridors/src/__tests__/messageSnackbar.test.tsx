// 2027-01-01: an error was gone with the first click anywhere on the map, often before it was read.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MessageSnackbar, type AppMessage } from '../components/MessageSnackbar'
import { I18nProvider } from '../contexts/I18nContext'

afterEach(() => { cleanup(); vi.useRealTimers() })

/** The message on the screen, after the moment from which on clicks elsewhere are noticed. */
function show(message: AppMessage) {
  vi.useFakeTimers()
  const onClose = vi.fn()
  render(<I18nProvider><button>elsewhere</button><MessageSnackbar message={message} place="map" onClose={onClose} /></I18nProvider>)
  act(() => { vi.advanceTimersByTime(1000) })
  return onClose
}

describe('a message', () => {
  it.each(['error', 'success'] as const)('stays after a click elsewhere (%s)', (severity) => {
    const onClose = show({ severity, text: 'poskozena.jpg' })
    fireEvent.click(screen.getByText('elsewhere'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('closes with its cross and with Escape', () => {
    const onClose = show({ severity: 'error', text: 'poskozena.jpg' })
    fireEvent.click(screen.getByRole('alert').querySelector('button')!)
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('goes away by itself, but an error does not', () => {
    const success = show({ severity: 'success', text: 'ok' })
    act(() => { vi.advanceTimersByTime(7000) })
    expect(success).toHaveBeenCalledTimes(1)
    cleanup()
    const error = show({ severity: 'error', text: 'poskozena.jpg' })
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(error).not.toHaveBeenCalled()
  })
})
