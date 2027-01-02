// 2026-12-31: the end of the course was under the photo list or off the screen, and so was a
// half of the window of a low pin.

import { describe, expect, it, vi } from 'vitest'
import { boundsOf, boundsOfEverything, boundsOfGeoJson, type Bounds } from '../map/bounds'
import { CREDITS_MS, foldCredits } from '../map/foldCredits'
import { coverAt, MAP_AREA, mapLevel, markCredits, roomBeside, roomOf, watchCovers, type Cover } from '../map/mapRoom'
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

// 2027-01-01: the open credits lay over the last point, because nothing counted with them.
describe('the logo and the credits of a map', () => {
  const rect = (left: number, top: number, right: number, bottom: number) => () => ({ left, top, right, bottom, width: right - left, height: bottom - top }) as DOMRect
  /** A map 390 x 600 whose covers lie where a browser would put them. */
  const mapWith = (...covers: [Cover, ReturnType<typeof rect>][]) => {
    const map = document.createElement('div')
    map.getBoundingClientRect = rect(0, 0, 390, 600)
    for (const [cover, at] of covers) {
      const one = document.createElement('div')
      Object.entries(coverAt(cover)).forEach(([name, value]) => one.setAttribute(name, value))
      one.getBoundingClientRect = at
      map.append(one)
    }
    return map
  }
  const LOGO = ['logo', rect(8, 564, 108, 594)] as [Cover, ReturnType<typeof rect>], CREDITS = ['credits', rect(126, 546, 380, 590)] as [Cover, ReturnType<typeof rect>]

  it('are under the course, not over it', () => {
    expect(roomOf(mapWith(LOGO, CREDITS))).toEqual({ left: 0, top: 0, right: 390, bottom: 546 })
  })
  it('are never avoided at the cost of what is larger', () => {
    const rest = ['bottom-left', rect(0, 130, 390, 600)] as [Cover, ReturnType<typeof rect>]
    expect(roomOf(mapWith(rest, LOGO, CREDITS)).bottom).toBe(130)
    const low = ['top-left', rect(0, 0, 390, 470)] as [Cover, ReturnType<typeof rect>]
    expect(roomOf(mapWith(low, LOGO, CREDITS))).toEqual({ left: 0, top: 470, right: 390, bottom: 600 })
  })
  // 2027-01-01: the list of photos was hidden and shown again, and the course stayed under it.
  it('tell of a cover that comes inside an element over the map, also when that element came later', async () => {
    const observed: Element[] = [], onChange = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      observe(one: Element) { observed.push(one) }
      unobserve(one: Element) { observed.splice(observed.indexOf(one), 1) }
      disconnect() { observed.length = 0 }
    })
    const area = document.createElement('div'), map = document.createElement('div'), level = document.createElement('div'), list = document.createElement('div')
    area.setAttribute(MAP_AREA, '')
    area.append(map)
    Object.entries(mapLevel()).forEach(([name, value]) => level.setAttribute(name, value))
    Object.entries(coverAt('right')).forEach(([name, value]) => list.setAttribute(name, value))
    const stop = watchCovers(map, onChange)
    const wrapper = document.createElement('div')
    wrapper.append(level)
    area.append(wrapper)
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
    level.append(list)
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2))
    expect(observed).toEqual([list])
    list.remove()
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(3))
    // As a sheet of a phone it is under the map: pulled up, the map jumped under the finger.
    Object.entries(mapLevel(true)).forEach(([name, value]) => level.setAttribute(name, value))
    level.append(list)
    await new Promise((done) => setTimeout(done, 20))
    expect(onChange).toHaveBeenCalledTimes(3)
    // Turned sideways the phone has it beside the map again.
    Object.entries(mapLevel()).forEach(([name, value]) => level.setAttribute(name, value))
    list.remove()
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(4))
    stop()
    vi.unstubAllGlobals()
  })
  // 2027-01-01: a browser reports every element it starts to observe, and all were observed anew each time.
  it('do not tell of the buttons over the map when the list comes into the sheet of a phone', async () => {
    const onChange = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      tell: (entries: object[]) => void
      constructor(onSize: (entries: object[]) => void) { this.tell = onSize }
      observe(target: Element) { queueMicrotask(() => this.tell([{ target, contentRect: { width: 100, height: 40 } }])) }
      unobserve() {}
      disconnect() {}
    })
    const map = mapWith(['top-left', rect(12, 12, 120, 56)]), sheet = document.createElement('div')
    Object.entries(mapLevel(true)).forEach(([name, value]) => sheet.setAttribute(name, value))
    map.append(sheet)
    const stop = watchCovers(map, onChange)
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
    sheet.append(document.createElement('div'))
    await new Promise((done) => setTimeout(done, 20))
    expect(onChange).toHaveBeenCalledTimes(1)
    stop()
    vi.unstubAllGlobals()
  })
  it('tell when the credits open and when they fold, so that the map can stay where it is then', () => {
    let tell: (entries: object[]) => void = () => {}
    vi.stubGlobal('ResizeObserver', class { constructor(onSize: typeof tell) { tell = onSize } observe() {} disconnect() {} })
    const map = document.createElement('div')
    map.innerHTML = '<div class="maplibregl-ctrl-attrib"></div>'
    markCredits(map)
    const onChange = vi.fn(), onFolded = vi.fn(), target = map.firstElementChild, size = (width: number, height: number) => tell([{ target, contentRect: { width, height } }])
    const stop = watchCovers(map, onChange, onFolded)
    size(250, 34)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onFolded).not.toHaveBeenCalled()
    size(0, 20)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onFolded).toHaveBeenCalledTimes(1)
    size(250, 34)
    expect(onChange).toHaveBeenCalledTimes(2)
    stop()
    vi.unstubAllGlobals()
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
  // 2027-01-02: at 568 x 320 they lay over the tool of the map sheet until the map was moved.
  it('begin folded on a low map, and stay open once the user opens them', async () => {
    const { map, isOpen } = open(568), box = map.getContainer(), credits = box.firstElementChild!
    Object.defineProperty(box, 'clientHeight', { value: 216 })
    // The library opens them only when it has something to write there.
    credits.classList.remove('maplibregl-compact-show')
    const stop = foldCredits(map)
    credits.classList.add('maplibregl-compact-show')
    await Promise.resolve()
    expect(isOpen()).toBe(false)
    credits.classList.add('maplibregl-compact-show')
    await Promise.resolve()
    expect(isOpen()).toBe(true)
    stop()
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
