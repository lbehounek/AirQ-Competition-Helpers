// 2026-12-31: a file without gates had the same long sentence for every point, and the
// warnings took a half of the map each time it was opened.

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CourseWarning } from '@airq/shared-route-core'
import { CourseWarnings } from '../components/CourseWarnings'
import { I18nProvider } from '../contexts/I18nContext'

const noGate = (name: string): CourseWarning => ({ key: 'noGateLine', name, limit: 2000 })
const FOUR = ['SP', 'TP 1', 'TP 2', 'FP'].map(noGate)
const show = (warnings: readonly CourseWarning[], isOpenedByStack = false) =>
  render(<I18nProvider><CourseWarnings warnings={warnings} isOpenedByStack={isOpenedByStack} onClose={onClose} /></I18nProvider>)
const onClose = vi.fn()

beforeEach(() => { localStorage.setItem('app-locale', 'cz'); onClose.mockClear() })
afterEach(cleanup)

describe('the warnings about a course', () => {
  it('are one line, with everything on a click', () => {
    show(FOUR)
    expect(screen.getByText('Soubor nemá brány u 4 bodů, poloha bodů je přibližná.')).toBeVisible()
    expect(screen.queryByRole('listitem')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Podrobnosti' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByRole('listitem')).toHaveTextContent('SP, TP 1, TP 2, FP: do 2000 m není brána')
    fireEvent.click(screen.getByRole('button', { name: 'Skrýt' }))
    expect(screen.queryByRole('listitem')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Zavřít' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('count what is to be checked when they differ', () => {
    // The same from both sides of a corridor is one thing.
    show([...FOUR, { key: 'wrongLegs' }, { key: 'wrongLegs' }])
    expect(screen.getByText('Zkontrolujte 2 věci, než mapu vytisknete.')).toBeVisible()
  })

  it('need no details when there is a single one, and write numbers as the language does', () => {
    show([{ key: 'gateMoved', from: 'SP', to: 'TP 1.2', gate: 5, leg: '4.75', moved: '0.32' }])
    expect(screen.getByText(/má jen 4,75 NM.*na 0,32 NM za bod SP/)).toHaveTextContent('TP 1.2')
    expect(screen.queryByRole('button', { name: 'Podrobnosti' })).toBeNull()
  })

  it('are whole where the user has already opened the messages', () => {
    show(FOUR, true)
    expect(screen.getByRole('listitem')).toBeVisible()
  })
})
