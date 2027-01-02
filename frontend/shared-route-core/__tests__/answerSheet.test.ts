import { describe, expect, it } from 'vitest'
import { distancesIn, fromPointNames } from '../src'

// One minute of latitude is about one nautical mile.
const POINTS = [
  { id: 'near', lng: 14, lat: 49 + 1.5 / 60 },
  { id: 'at', lng: 14, lat: 49 },
  { id: 'noStart', lng: 14, lat: 49 },
  { id: 'noLeg', lng: 14, lat: 49 },
  { id: 'unknown', lng: 14, lat: 49 },
]
const MATCHES = {
  near: { startCoord: [14, 49] as [number, number], startName: 'TP1' },
  at: { startCoord: [14, 49] as [number, number], startName: '' },
  noStart: { startName: 'SP' },
  noLeg: null,
}

describe('the numbers of the answer sheet', () => {
  it('gives nautical miles with two decimals, null without a leg or its start', () => {
    expect(distancesIn(POINTS, MATCHES, 'NM')).toEqual({ near: 1.5, at: 0, noStart: null, noLeg: null, unknown: null })
  })

  it('gives the name of the start of the leg, null without a leg or a name', () => {
    expect(fromPointNames(POINTS, MATCHES)).toEqual({ near: 'TP1', at: null, noStart: 'SP', noLeg: null, unknown: null })
  })

  it('answers only for the points asked about', () => {
    expect(distancesIn([], MATCHES, 'NM')).toEqual({})
    expect(fromPointNames([], MATCHES)).toEqual({})
  })
})
