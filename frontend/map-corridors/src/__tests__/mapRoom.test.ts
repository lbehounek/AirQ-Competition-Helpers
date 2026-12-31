// 2026-12-31: the end of the course was under the photo list or off the screen, and so was a
// half of the window of a low pin.

import { describe, expect, it, vi } from 'vitest'
import { boundsOf, boundsOfEverything, boundsOfGeoJson, type Bounds } from '../map/bounds'
import { CREDITS_MS, foldCredits } from '../map/foldCredits'
import { roomBeside } from '../map/mapRoom'
import { paddingFor } from '../map/useFitCourse'
import { placePopup } from '../map/windows/placePopup'

const COURSE: Bounds = [[15, 49], [15.4, 49.2]]

describe('what the whole course is', () => {
  it('is the course with the photos around it', () => {
    expect(boundsOfEverything(COURSE, [{ lng: 15.5, lat: 49.1 }])).toEqual([[15, 49], [15.5, 49.2]])
  })
  it('leaves out a photo from home, with which the course would be a dot', () => {
    expect(boundsOfEverything(COURSE, [{ lng: 2, lat: 41 }])).toEqual(COURSE)
  })
  it('is all the photos without a course, and nothing without both', () => {
    expect(boundsOfEverything(null, [{ lng: 2, lat: 41 }, { lng: 15, lat: 49 }])).toEqual([[2, 41], [15, 49]])
    expect(boundsOfEverything(null, [])).toBeNull()
  })
  it('counts every shape of a GeoJSON and no broken places', () => {
    expect(boundsOfGeoJson({ type: 'FeatureCollection', features: [
      { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[15, 49], [16, 50]] } },
      { type: 'Feature', properties: {}, geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [14, 51, 300] }] } },
      { type: 'Feature', properties: {}, geometry: null as never },
    ] })).toEqual([[14, 49], [16, 51]])
    expect(boundsOf([[NaN, 1]])).toBeNull()
    expect(boundsOfGeoJson({ type: 'FeatureCollection', features: [] })).toBeNull()
  })
})

describe('the free part of the map', () => {
  const whole = { left: 0, top: 100, right: 1000, bottom: 700 }
  it('is beside the open list and above the photos without GPS', () => {
    expect(roomBeside(whole, [
      { cover: 'right', rect: { left: 700, top: 112, right: 988, bottom: 664 } },
      { cover: 'bottom-left', rect: { left: 12, top: 540, right: 500, bottom: 656 } },
    ])).toEqual({ left: 0, top: 100, right: 700, bottom: 540 })
  })
  it('is all of it when the list covers nearly everything, as on a phone', () => {
    expect(roomBeside({ ...whole, right: 390 }, [{ cover: 'right', rect: { left: 8, top: 108, right: 382, bottom: 664 } }])).toEqual({ ...whole, right: 390 })
  })
  it('is beside the corners when the map is low, and between them when it is narrow', () => {
    const corners = (bottom: number) => [
      { cover: 'top-left' as const, rect: { left: 12, top: 12, right: 220, bottom: 56 } },
      { cover: 'bottom-left' as const, rect: { left: 12, top: bottom - 96, right: 162, bottom: bottom - 44 } },
    ]
    const low = { left: 0, top: 0, right: 556, bottom: 236 }, narrow = { left: 0, top: 0, right: 390, bottom: 643 }
    expect(roomBeside(low, corners(236))).toEqual({ ...low, left: 220 })
    expect(roomBeside(narrow, corners(643))).toEqual({ ...narrow, top: 56, bottom: 547 })
  })
  it('gives the padding for the course, and always leaves some map', () => {
    const { left, top, right, bottom } = paddingFor({ width: 1000, height: 600 }, { left: 0, top: 0, right: 700, bottom: 440 })
    expect({ left, top, right, bottom }).toEqual({ left: 40, top: 28, right: 340, bottom: 188 })
    const low = paddingFor({ width: 844, height: 120 }, { left: 0, top: 0, right: 844, bottom: 120 })
    expect(low.top + low.bottom).toBeLessThan(60)
  })
  // 2026-12-31: on a phone held sideways the lowest photo lay under the credits, 34 px high.
  it('stays clear of the logo and the credits at the bottom', () => {
    const { bottom } = paddingFor({ width: 556, height: 235 }, { left: 0, top: 60, right: 556, bottom: 235 })
    expect(bottom).toBeGreaterThan(34 + 8)
  })
})

describe('the window of a pin', () => {
  const room = { left: 0, top: 0, right: 1000, bottom: 700 }, size = { width: 280, height: 400 }
  it('is under the pin when it fits there', () => {
    expect(placePopup({ x: 500, y: 100 }, size, room)).toEqual({ anchor: 'top', shift: { x: 0, y: 0 } })
  })
  it('is above a low pin', () => {
    expect(placePopup({ x: 500, y: 600 }, size, room)).toEqual({ anchor: 'bottom', shift: { x: 0, y: 0 } })
  })
  it.each([[500, 350], [990, 100], [5, 690], [1200, 900], [-50, -50]])('is whole in the room for a pin at %i, %i', (x, y) => {
    const { anchor, shift } = placePopup({ x, y }, size, room)
    const pin = { x: x + shift.x, y: y + shift.y }
    const top = anchor === 'top' ? pin.y + 12 : pin.y - 12 - size.height
    expect(pin.x - size.width / 2).toBeGreaterThanOrEqual(0)
    expect(pin.x + size.width / 2).toBeLessThanOrEqual(1000)
    expect(top).toBeGreaterThanOrEqual(0)
    expect(top + size.height).toBeLessThanOrEqual(700)
    expect(pin.y).toBeGreaterThanOrEqual(0)
    expect(pin.y).toBeLessThanOrEqual(700)
  })
})

// F7, 2026-12-31: on a phone the credits lay over the logo of Mapy.com until the map was dragged.
describe('the credits of a map', () => {
  const open = (width: number) => {
    const box = document.createElement('div')
    box.innerHTML = '<div class="maplibregl-compact maplibregl-compact-show"></div>'
    Object.defineProperty(box, 'clientWidth', { value: width })
    const map = { getContainer: () => box, on: vi.fn(), off: vi.fn() }
    return { map, isOpen: () => box.querySelector('.maplibregl-compact-show') !== null }
  }
  it('fold on a narrow map after a while', () => {
    vi.useFakeTimers()
    const { map, isOpen } = open(390)
    foldCredits(map)
    expect(isOpen()).toBe(true)
    vi.advanceTimersByTime(CREDITS_MS)
    expect(isOpen()).toBe(false)
    vi.useRealTimers()
  })
  it('fold with the first tap, but never on a wide map', () => {
    for (const [width, stays] of [[390, false], [1366, true]] as const) {
      const { map, isOpen } = open(width)
      const stop = foldCredits(map)
      map.on.mock.calls[0][1]()
      expect(isOpen()).toBe(stays)
      stop()
      expect(map.off).toHaveBeenCalledWith('click', map.on.mock.calls[0][1])
    }
  })
})
