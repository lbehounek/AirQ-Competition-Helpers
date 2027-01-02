// Regression, 2027-01-02: on a phone held on its side the map beside the panel is 300 × 160 px,
// and the edges kept free for the tools left 104 × 18 px for what was fitted in: a speck.
import { describe, expect, it } from 'vitest'
import { fitPadding, MIN_FIT_ROOM_PX } from '../layout'

const roomIn = (width: number, height: number) => {
  const { top, bottom, left, right } = fitPadding(width, height)
  return { width: width - left - right, height: height - top - bottom }
}

describe('the edges kept free when something is fitted into the map', () => {
  it.each([[300, 160], [568, 180], [320, 240], [260, 420]])('leave most of a map of %i × %i px to what is fitted in', (width, height) => {
    const room = roomIn(width, height)
    expect(room.width).toBeGreaterThanOrEqual(width - 20)
    expect(room.height).toBeGreaterThanOrEqual(height - 40)
  })

  it.each([[1366, 700], [1024, 600], [390, 420], [320, 300], [700, 300]])('keep the tools free on a map of %i × %i px and still leave room', (width, height) => {
    const { top, left } = fitPadding(width, height), room = roomIn(width, height)
    expect(top).toBeGreaterThanOrEqual(72)
    expect(left).toBe(84)
    expect(room.width).toBeGreaterThanOrEqual(MIN_FIT_ROOM_PX)
    expect(room.height).toBeGreaterThanOrEqual(MIN_FIT_ROOM_PX)
  })
})
