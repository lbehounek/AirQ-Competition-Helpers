import { describe, expect, it } from 'vitest'
import { settledAt, stepped, tapped } from '../components/sheet/sheetHeight'

const sizes = { summary: 60, half: 300, full: 550 }

describe('the heights of the list on a phone', () => {
  it('a tap goes up step by step and from the top back to the line', () => {
    expect([tapped('summary'), tapped('half'), tapped('full')]).toEqual(['half', 'full', 'summary'])
  })
  it('the arrows stop at the ends', () => {
    expect([stepped('full', 1), stepped('full', -1), stepped('summary', -1)]).toEqual(['full', 'half', 'summary'])
  })
  it('a pull ends at the nearest height, and a short one that was meant at the next', () => {
    expect(settledAt(290, sizes, 'summary')).toBe('half')
    expect(settledAt(500, sizes, 'summary')).toBe('full')
    expect(settledAt(110, sizes, 'summary')).toBe('half')
    expect(settledAt(80, sizes, 'summary')).toBe('summary')
    expect(settledAt(250, sizes, 'half')).toBe('summary')
    expect(settledAt(345, sizes, 'half')).toBe('full')
  })
})
