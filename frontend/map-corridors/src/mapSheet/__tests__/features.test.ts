import { describe, expect, it } from 'vitest'
import type { LineString, Polygon } from 'geojson'
import { sheetFeatures, sheetFrame } from '../features'
import { distanceToRing } from '../useEdgeGrab'
import { SLANY_SHEET } from './support/slany'

describe('what the map draws of a sheet', () => {
  it('gives the photo map the edge alone, under a name the print of the course does not take', () => {
    const frame = sheetFrame(SLANY_SHEET)
    expect(frame.type).toBe('line')
    expect(frame.data.features.map(({ properties }) => properties!.kind)).toEqual(['edge'])
    // utils/mapCapture prints 'uploaded-geojson' and 'exact-points' only (MapProviderView.tsx).
    expect(['uploaded-geojson', 'exact-points']).not.toContain(frame.id)
  })

  it('is nothing without a sheet', () => expect(sheetFeatures(null).features).toEqual([]))

  it('is everything around the sheet, its edge and the band', () => {
    const { features } = sheetFeatures(SLANY_SHEET)
    expect(features.map(({ properties }) => properties!.kind)).toEqual(['outside', 'edge', 'band'])
    const [world, hole] = (features[0].geometry as Polygon).coordinates
    expect(world).toHaveLength(5)
    // The hole is the sheet: the same ring as its edge.
    expect(hole).toEqual((features[1].geometry as LineString).coordinates)
    expect(hole[0]).toEqual(hole.at(-1))
  })

  it('has no band when none is asked for, or when it would leave nothing inside', () => {
    expect(sheetFeatures({ ...SLANY_SHEET, marginNm: 0 }).features).toHaveLength(2)
    // 10 NM on both sides are 37 km, and an A4 at 1 : 50 000 is 10 km high.
    expect(sheetFeatures({ ...SLANY_SHEET, scale: 50_000, marginNm: 10 }).features).toHaveLength(2)
  })
})

describe('how near the edge a pointer is', () => {
  const ring = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }, { x: 0, y: 0 }]
  it.each([
    ['on a side', 40, 0, 0], ['inside, near the top', 40, 6, 6], ['outside, beside a corner', 103, -4, 5],
    ['in the middle', 50, 25, 25], ['left of it', -7, 20, 7],
  ])('%s', (_, x, y, distance) => expect(distanceToRing(ring, x, y)).toBeCloseTo(distance, 6))
})
