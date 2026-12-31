import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { drawn, hoverMap, resetFakeMap } from './support/fakeMap'
import { button, offered, openDrawing, press, row, through } from './support/screen'
import { A, B, C } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(cleanup)

/** A course from before, so that nothing is being added at first. */
const draftOf = () => ({ initial: { ...through([A, B]), course: 'abc' } })
const plus = () => document.querySelector('[data-plus="insert-here"]')

describe('what the map shows to a mouse (2026-12-31)', () => {
  it('is the leg a click would add, with its length', async () => {
    openDrawing(draftOf())
    await hoverMap(C)
    expect(drawn('course-next')).toEqual([])
    press('Přidávat body')
    await hoverMap(C)
    expect(drawn('course-next')[0].geometry.coordinates).toEqual([[...B], C.map((x) => expect.closeTo(x, 5))])
    expect(screen.getByTestId('next-leg')).toHaveTextContent(/^\d+,\d km · \d+,\d NM$/)
    // Over a leg a click selects it, so no new leg is promised.
    await hoverMap(C, 0)
    expect(drawn('course-next')).toEqual([])
    press('Přidávat body')
    await hoverMap(C)
    expect(screen.queryByTestId('next-leg')).toBeNull()
  })

  it('is nothing to a finger', async () => {
    openDrawing(draftOf())
    press('Přidávat body')
    await hoverMap(C, null, 'touch')
    expect(drawn('course-next')).toEqual([])
    await hoverMap(A, 0, 'touch')
    expect(plus()).toBeNull()
  })

  it('is a plus on the leg under it, which a click takes for the leg', async () => {
    openDrawing(draftOf())
    const middle = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2] as const
    await hoverMap([...middle], 0)
    expect(plus()).toHaveAttribute('title', 'Tažením vložíte bod')
    await hoverMap([middle[0] + 0.2, middle[1]])
    expect(plus()).toBeNull()
  })

  it('is the way whose button is pointed at', async () => {
    openDrawing({ initial: through([A, B, C]) })
    fireEvent.click(row('SP → TP 1'))
    const river = await offered(/^Řeka/)
    expect(drawn('course-hint')).toEqual([])
    fireEvent.pointerEnter(river, { pointerType: 'mouse' })
    await waitFor(() => expect(drawn('course-hint')).toHaveLength(1))
    expect(drawn('course-hint')[0].geometry.coordinates.length).toBeGreaterThan(2)
    fireEvent.pointerLeave(river)
    expect(drawn('course-hint')).toEqual([])
    fireEvent.pointerEnter(river, { pointerType: 'touch' })
    expect(drawn('course-hint')).toEqual([])
    // Chosen, it is the leg and no longer a hint.
    fireEvent.pointerEnter(river, { pointerType: 'mouse' })
    fireEvent.click(button(/^Řeka/))
    expect(drawn('course-hint')).toEqual([])
  })
})
