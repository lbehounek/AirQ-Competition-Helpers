// The patterns of airspace as images for a map.

import { afterEach, expect, it, vi } from 'vitest'
import { offerPatterns, patternOf } from '../airspace/patterns'

afterEach(() => { vi.restoreAllMocks() })

// 2027-01-01: reading a pattern back from the graphics card stopped the page for 2.4 s.
it('are drawn in memory, so that reading them does not wait for the graphics card', () => {
  const image = {} as ImageData
  const pen = { scale: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(), getImageData: () => image }
  const asked = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never)
  let give: ((id: string) => void) | null = null
  const addImage = vi.fn()
  offerPatterns({ hasImage: () => false, addImage, setMissingStyleImageResolver: (one) => { give = one }, on: vi.fn(), off: vi.fn() })
  give!(patternOf('controlled'))
  expect(addImage).toHaveBeenCalledWith(patternOf('controlled'), image, { pixelRatio: 2 })
  expect(asked.mock.calls).toEqual([['2d', { willReadFrequently: true }]])
})
