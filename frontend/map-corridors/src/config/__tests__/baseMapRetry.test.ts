// 2026-12-31: a tile server that took the requests and never answered left "Trying…" on a
// button that could not be pressed again.

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { isBaseMapRetried, reportBaseMapTile, RETRY_LIMIT_MS, retryMissingBaseMap } from '../mapProviders'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

const lose = () => { for (let i = 0; i < 8; i += 1) reportBaseMapTile('esri-streets', 0) }

it('ends when no tile answers, and can be asked for again', () => {
  lose()
  expect(retryMissingBaseMap({ byUser: true })).toBe(true)
  expect(isBaseMapRetried()).toBe(true)
  vi.advanceTimersByTime(RETRY_LIMIT_MS)
  expect(isBaseMapRetried()).toBe(false)
  expect(retryMissingBaseMap({ byUser: true })).toBe(true)
})

it('is not cut short by the end of an earlier one', () => {
  lose()
  retryMissingBaseMap({ byUser: true })
  vi.advanceTimersByTime(RETRY_LIMIT_MS - 1000)
  lose()
  retryMissingBaseMap({ byUser: true })
  vi.advanceTimersByTime(2000)
  expect(isBaseMapRetried()).toBe(true)
  reportBaseMapTile('esri-streets', 'loaded')
  vi.advanceTimersByTime(RETRY_LIMIT_MS)
  // Everything came, so nothing is missing.
  expect(retryMissingBaseMap()).toBe(false)
})
