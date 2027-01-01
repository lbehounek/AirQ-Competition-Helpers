import { describe, expect, it } from 'vitest'
import { placeNames, type NamedSpot } from '../print/pointNames'

const FRAME = { x: 0, y: 0, width: 287, height: 200 }
/** Plates of 12 × 5 mm, 2.8 mm from their points: as on the printed page, in millimetres. */
const place = (spots: readonly NamedSpot[], frame = FRAME) => placeNames(spots, () => ({ width: 12, height: 5 }), 2.8, frame)
const covers = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }, [px, py]: readonly [number, number]) =>
  px >= x && px <= x + width && py >= y && py <= y + height

describe('the names of the points on a printed page', () => {
  it('stand beside their points, 2.8 mm from the middle, never on them', () => {
    const [plate] = place([{ name: 'SP', x: 100, y: 100, towards: [[100, 50]] }])
    // To the right of a point whose only leg goes north.
    expect(plate).toEqual({ name: 'SP', x: 102.8, y: 97.5, width: 12, height: 5 })
  })

  it('stand off the course: a leg to the east sends the name to the west, legs both ways send it above', () => {
    const [east] = place([{ name: 'SP', x: 100, y: 100, towards: [[160, 100]] }])
    expect(east.x + east.width).toBeCloseTo(97.2, 6)
    const [both] = place([{ name: 'TP 1', x: 100, y: 100, towards: [[40, 100], [160, 100]] }])
    expect(both.y + both.height).toBeCloseTo(97.2, 6)
    expect(both.x).toBeCloseTo(94, 6)
  })

  it('are crossed by no leg of a real turn, at any of sixteen headings', () => {
    for (let heading = 0; heading < 16; heading += 1) {
      const a = (heading * Math.PI) / 8, b = a + (2 * Math.PI) / 3
      const towards = [[100 + 60 * Math.cos(a), 100 + 60 * Math.sin(a)], [100 + 60 * Math.cos(b), 100 + 60 * Math.sin(b)]] as const
      const [plate] = place([{ name: 'TP 4', x: 100, y: 100, towards }])
      for (const to of towards) {
        for (let part = 0; part <= 600; part += 1) {
          const at = [100 + ((to[0] - 100) * part) / 600, 100 + ((to[1] - 100) * part) / 600] as const
          expect(covers(plate, at), `heading ${heading}, ${part / 10} mm along a leg`).toBe(false)
        }
      }
    }
  })

  it('stay on the map at its edge, and off each other and off other points', () => {
    const plates = place([
      { name: 'SP', x: 284, y: 100, towards: [[284, 60]] },
      { name: 'TP 1', x: 100, y: 100, towards: [] },
      { name: 'TP 2', x: 106, y: 100, towards: [] },
    ])
    // At the right edge there is no room to the right.
    expect(plates[0].x + plates[0].width).toBeLessThanOrEqual(287)
    expect(plates[0].x + plates[0].width).toBeCloseTo(281.2, 6)
    // The first of two neighbours would cover the second to its right, so it goes to the left; the second is free to the right.
    expect(covers(plates[1], [106, 100])).toBe(false)
    expect(plates[1].x + plates[1].width).toBeLessThan(100)
    expect(plates[2].x).toBeGreaterThan(106)
  })

  it('places the same course the same way every time', () => {
    const spots = [{ name: 'SP', x: 50, y: 50, towards: [[90, 90]] as const }, { name: 'FP', x: 90, y: 90, towards: [[50, 50]] as const }]
    expect(place(spots)).toEqual(place(spots))
  })
})
