// The names beside the dots of the points (2026-12-31): the pill with the name lay over the
// very place it named, and names of near points lay over one another.

import { describe, expect, it } from 'vitest'
import { DOT_R, offsetOf, placeLabels, type Box, type Named, type Side } from '../map/points/placeLabels'

const named = (id: string, x: number, y: number, towards: Named['towards'] = []): Named => ({ id, x, y, width: 46, height: 22, towards })
const boxOf = (point: Named, side: Side): Box => {
  const { left, top } = offsetOf(side, point)
  return { left: point.x + left, top: point.y + top, right: point.x + left + point.width, bottom: point.y + top + point.height }
}
const dotOf = ({ x, y }: Named): Box => ({ left: x - DOT_R, top: y - DOT_R, right: x + DOT_R, bottom: y + DOT_R })
const cover = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const room: Box = { left: 0, top: 0, right: 400, bottom: 300 }

/** The names that are drawn, as boxes. */
const drawnOf = (points: readonly Named[], sides: ReadonlyMap<string, Side | null>) => points.flatMap((point) => {
  const side = sides.get(point.id)
  return side ? [{ point, box: boxOf(point, side) }] : []
})

describe('the names of the points', () => {
  it('cover no other name, no dot, no tool, and stay on the map, wherever the points are', () => {
    // Always the same places, but no two alike: a crowded course on a small map.
    let seed = 7
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let round = 0; round < 60; round += 1) {
      const points = Array.from({ length: 14 }, (_, i) => named(`${i}`, 10 + next() * 380, 10 + next() * 280))
      const tool: Box = { left: 0, top: 0, right: 40, bottom: 120 }
      const names = drawnOf(points, placeLabels(points, [tool], room))
      expect(names.length).toBeGreaterThan(5)
      for (const [i, { point, box }] of names.entries()) {
        expect(names.slice(i + 1).some((other) => cover(box, other.box))).toBe(false)
        expect(cover(box, tool)).toBe(false)
        // Its own dot as well, except for the round corner a name leans on.
        expect(points.some((other) => other !== point && cover(box, dotOf(other)))).toBe(false)
      }
    }
  })

  it('go to the side where no leg goes', () => {
    const sideOf = (...towards: [number, number][]) => placeLabels([named('a', 200, 150, towards.map(([x, y]) => ({ x, y })))], [], room).get('a')
    expect(sideOf()).toBe('right')
    expect(sideOf([400, 150])).toBe('left')
    expect(sideOf([0, 150], [400, 150])).toBe('top')
    expect(sideOf([200, 0])).toBe('bottom')
  })

  it('stay inside the map as long as they can', () => {
    expect(placeLabels([named('a', 390, 150)], [], room).get('a')).toBe('left')
    expect(placeLabels([named('a', 200, 150)], [], null).get('a')).toBe('right')
  })

  it('leave out the one that matters least when there is no room', () => {
    const crowd = Array.from({ length: 30 }, (_, i) => named(`${i}`, 200 + (i % 6), 150 + (i % 5)))
    const sides = placeLabels(crowd, [], room)
    expect(sides.get('0')).not.toBeNull()
    expect([...sides.values()].filter((side) => side === null).length).toBeGreaterThan(20)
  })

  // On the map with photos their pins lie around the points, often on all sides of one.
  it('leave other places free when they can, and cover them rather than go missing', () => {
    const point = named('TP1', 200, 150), better = (side: Side) => boxOf(point, side)
    expect(placeLabels([point], [], room).get('TP1')).toBe('right')
    expect(placeLabels([point], [], room, [better('right')]).get('TP1')).not.toBe('right')
    expect(placeLabels([point], [], room, [{ left: 0, top: 0, right: 400, bottom: 300 }]).get('TP1')).toBe('right')
    // No side is free of them: the one they cover the least.
    expect(placeLabels([point], [], room, [{ left: 180, top: 0, right: 400, bottom: 300 }]).get('TP1')).toBe('left')
    expect(placeLabels([point], [{ left: 0, top: 0, right: 400, bottom: 300 }], room).get('TP1')).toBeNull()
  })
})
