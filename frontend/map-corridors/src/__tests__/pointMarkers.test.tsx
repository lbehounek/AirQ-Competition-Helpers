// The points of a course as a part for any map (2026-12-31), here without the drawing.

import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { namedPointsOf } from '../map/points/namedPoints'
import { boxesOverMap } from '../map/points/overMap'
import { PointMarkers } from '../map/points/PointMarkers'

vi.mock('../mapEngine', () => ({
  Marker: ({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) => <div data-testid="marker" style={style}>{children}</div>,
}))

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => null })
/** An element over the map with this box in the window. */
function over(box: ReturnType<typeof rect>, style: Partial<CSSStyleDeclaration> = {}) {
  const made = document.createElement('div')
  made.setAttribute('data-over-map', '')
  Object.assign(made.style, style)
  made.getBoundingClientRect = () => box
  document.body.append(made)
}
/** A map of 400 x 300 px whose corner is at 100, 50 in the window; a degree is a pixel. */
function mapOf() {
  const container = document.createElement('div')
  Object.defineProperties(container, { clientWidth: { value: 400 }, clientHeight: { value: 300 } })
  container.getBoundingClientRect = () => rect(100, 50, 400, 300)
  return { getContainer: () => container, project: ([x, y]: [number, number]) => ({ x, y }), on: vi.fn(), off: vi.fn() }
}
const frame = () => act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) })
const names = () => [...document.querySelectorAll('[data-name]')].map((one) => one.textContent)

afterEach(() => { cleanup(); document.body.innerHTML = '' })

describe('the points of a course', () => {
  it('are only shown without handling: a click goes through them to the map', async () => {
    render(<PointMarkers map={mapOf() as never} points={[{ id: 'a', name: 'SP', at: [100, 100] }, { id: 'b', name: 'FP', at: [300, 200] }]} />)
    await frame()
    expect(names()).toEqual(['SP', 'FP'])
    for (const marker of screen.getAllByTestId('marker')) {
      expect(marker.style.pointerEvents).toBe('none')
      // Under the pins of the photos, one of which can be at the very same place.
      expect(marker.style.zIndex).toBe('0')
    }
  })

  it('look for room again when something appears over the map', async () => {
    const map = mapOf(), points = [{ id: 'a', name: 'SP', at: [200, 150] as const }]
    const { rerender } = render(<PointMarkers map={map as never} points={points} />)
    await frame()
    const place = () => getComputedStyle(document.querySelector('[data-name]')!).margin, before = place()
    // Over the right side of the dot, which a lone point has its name on.
    over(rect(305, 180, 90, 40))
    rerender(<PointMarkers map={map as never} points={points} overMapKey="with a tool" />)
    await frame()
    expect(place()).not.toBe(before)
  })

  // 2026-12-31: the name of FP lay under "Přidat bod doprostřed mapy", which was not marked.
  it('keep away from what is marked and can be seen, in pixels of the map', () => {
    over(rect(150, 90, 40, 20))
    over(rect(150, 90, 40, 20), { opacity: '0' })
    over(rect(0, 0, 0, 0))
    expect(boxesOverMap(mapOf().getContainer())).toEqual([{ left: 50, top: 40, right: 90, bottom: 60 }])
  })

  it('of a stored course are those with a name, in their order', () => {
    const at = (name: string | null, coordinates: number[]) => ({ type: 'Feature' as const, properties: { name }, geometry: { type: 'Point' as const, coordinates } })
    expect(namedPointsOf({ type: 'FeatureCollection', features: [at('SP', [15, 49, 0]), at(null, [16, 49]), at('FP', [15.5, 49.5])] }))
      .toEqual([{ id: '0 SP', name: 'SP', at: [15, 49] }, { id: '2 FP', name: 'FP', at: [15.5, 49.5] }])
  })
})
