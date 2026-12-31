import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GOING_MS } from '../session/useGoingAway'
import { useReload } from '../session/useReload'

const reload = vi.fn(), stop = vi.fn()
beforeEach(() => {
  reload.mockReset()
  stop.mockReset()
  vi.useFakeTimers()
  vi.stubGlobal('location', { reload })
  vi.stubGlobal('stop', stop)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('waits for the page to go, and answers false once it is known that it stays', async () => {
  const { result } = renderHook(() => useReload({ save: async () => true }))
  const answer = vi.fn()
  await act(async () => { void result.current.saveAndReload().then(answer) })
  expect(reload).toHaveBeenCalledTimes(1)
  await act(() => vi.advanceTimersByTimeAsync(GOING_MS - 1))
  expect([result.current.isReloading, answer.mock.calls]).toEqual([true, []])
  expect(stop).not.toHaveBeenCalled()
  await act(() => vi.advanceTimersByTimeAsync(1))
  expect([result.current.isReloading, answer.mock.calls]).toEqual([false, [[false]]])
  // A loading that was only slow must not take the page away after this answer (2026-12-31).
  expect(stop).toHaveBeenCalledTimes(1)
})

// 2026-12-31: the wait outlived the map and told its messages to a page without it.
it('leaves nothing waiting when the map goes away meanwhile', async () => {
  const { result, unmount } = renderHook(() => useReload({ save: async () => true }))
  await act(async () => { void result.current.saveAndReload() })
  expect(vi.getTimerCount()).toBe(1)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})
