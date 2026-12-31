// The heading and the time of the legs in the list (2026-12-31).

import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetFakeMap } from './support/fakeMap'
import { openDrawing, row, through } from './support/screen'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(cleanup)

/** A degree of latitude is 60 NM: a leg to the north, one along a road and one to the south. */
const course = through([[15, 50], [15, 50.5], [15.3, 50.5], [15.3, 50]], { 1: { along: 'road', scenic: true, line: [[15, 50.5], [15.1, 50.55], [15.3, 50.5]] } })
const speed = () => screen.getByRole('textbox', { name: 'Rychlost' })
const type = (value: string) => fireEvent.change(speed(), { target: { value } })
const total = () => screen.getByText(/^Celkem/).parentElement!

describe('numbers for the builder', () => {
  it('are the heading of straight legs, and the times once there is a speed', () => {
    openDrawing({ initial: course })
    expect(row('SP → TP 1')).toHaveTextContent('kurz 360°')
    expect(row('TP 2 → FP')).toHaveTextContent('kurz 180°')
    expect(row('TP 1 → TP 2')).not.toHaveTextContent('kurz')
    expect(screen.queryByTitle('Čas letu')).toBeNull()
    type('60')
    // 30 NM at 60 kt.
    expect(row('SP → TP 1')).toHaveTextContent(/30:0\d/)
    expect(total()).toHaveTextContent(/1:1\d:\d\d$/)
    type('120')
    expect(row('SP → TP 1')).toHaveTextContent(/15:0\d/)
  })

  it('never keep the times of a speed that is not there any more', () => {
    openDrawing({ initial: course })
    type('60')
    type('6')
    expect(speed()).toBeInvalid()
    expect(screen.getByText('30 až 250 kt')).toBeInTheDocument()
    expect(screen.queryByTitle('Čas letu')).toBeNull()
    type('')
    expect(speed()).toBeValid()
  })

  it('remember the speed in the browser and leave the drawing alone', () => {
    const { onDraft, unmount } = openDrawing({ initial: course })
    type('72,5')
    unmount()
    expect(onDraft).not.toHaveBeenCalled()
    openDrawing({ initial: course })
    expect(speed()).toHaveValue('72,5')
    expect(row('SP → TP 1')).toHaveTextContent(/24:\d\d/)
  })

  it('give no total time while a way is still searched', () => {
    openDrawing({ initial: through([[15, 50], [15, 50.5], [15.3, 50.5]], { 1: { along: 'road', state: 'lost' } }) })
    type('60')
    expect(row('SP → TP 1')).toHaveTextContent(/30:0\d/)
    expect(row('TP 1 → FP')).not.toHaveTextContent(/\d:\d\d/)
    expect(total()).not.toHaveTextContent(/\d:\d\d/)
  })
})
