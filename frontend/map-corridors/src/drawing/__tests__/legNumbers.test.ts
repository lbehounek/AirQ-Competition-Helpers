// The numbers a builder writes down for the crews (2026-12-31).

import { describe, expect, it } from 'vitest'
import { METRES_PER_NM, type LngLat } from '@airq/shared-route-network'
import { clock, headingOf, secondsFor, speedKey, speedOf, trueTrack } from '../legNumbers'
import { through } from './support/screen'

describe('the true track', () => {
  const from: LngLat = [15, 50]
  it('goes clockwise from the north, and the north is 360', () => {
    expect(trueTrack(from, [15, 51])).toBe(360)
    expect(trueTrack(from, [16, 50])).toBe(90)
    expect(trueTrack(from, [15, 49])).toBe(180)
    expect(trueTrack(from, [14, 50])).toBe(270)
    // A hair west of the north: neither 0 nor 361.
    expect(trueTrack(from, [14.9999, 51])).toBe(360)
  })
  // A degree of longitude is shorter than one of latitude: without that this would be 45.
  it('counts with the meridians coming together', () => {
    expect(trueTrack(from, [15.1, 50.1])).toBe(33)
    expect(trueTrack([15.1, 50.1], from)).toBe(213)
  })
  it('is none between two places that are one', () => {
    expect(trueTrack(from, [15, 50])).toBeNull()
  })
})

it('a heading belongs to a leg that is flown straight only', () => {
  const { legs } = through([[15, 50], [16, 50], [16, 51], [15, 51]], {
    1: { along: 'road', line: [[16, 50], [16.1, 50.5], [16, 51]] }, 2: { state: 'searching', along: 'road' },
  })
  expect(legs.map(headingOf)).toEqual([90, null, null])
})

it('the time of a leg comes from its length and the speed', () => {
  expect(secondsFor(METRES_PER_NM * 60, 60, 'rally')).toBe(3600)
  expect(secondsFor(METRES_PER_NM * 10, 70, 'precision')).toBe(514)
  expect([0, 59, 514, 3599, 3600, 3725].map(clock)).toEqual(['0:00', '0:59', '8:34', '59:59', '1:00:00', '1:02:05'])
})

it('a speed is a number that a small plane can fly', () => {
  expect(['70', ' 72,5 ', '72.5'].map((typed) => speedOf(typed, 'rally'))).toEqual([70, 72.5, 72.5])
  for (const nonsense of [null, '', 'abc', '7', '0', '-70', '251', '1e9', 'NaN', '70 kt']) expect(speedOf(nonsense, 'rally')).toBeNull()
})

// 2027-01-02: ultralights fly by km/h.
describe('the speed of an ultralight', () => {
  it('is in km/h, 50 to 300, and so is the time of a leg', () => {
    expect(['50', '92,5', '300'].map((typed) => speedOf(typed, 'ul'))).toEqual([50, 92.5, 300])
    expect(['49', '301', '30'].map((typed) => speedOf(typed, 'ul'))).toEqual([null, null, null])
    expect(secondsFor(10_000, 100, 'ul')).toBe(360)
    expect(secondsFor(10_000, 100, 'rally')).toBe(194)
  })
  it('is remembered apart from the one in knots, which keeps its old place', () => {
    expect([speedKey('rally'), speedKey('precision'), speedKey('ul')]).toEqual(['airq.drawing.speedKt', 'airq.drawing.speedKt', 'airq.drawing.speedKmh'])
  })
})
