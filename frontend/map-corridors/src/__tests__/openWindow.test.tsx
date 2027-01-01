// 2026-12-31: the windows of a photo and of a sign lay over the course together, and Esc closed neither.

import { act, cleanup, fireEvent, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useOpenWindow } from '../openWindow/useOpenWindow'
import { usePhotoList } from '../openWindow/usePhotoList'
import { useTrayOpen } from '../openWindow/useTrayOpen'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const start = () => renderHook(() => useOpenWindow()).result

describe('the open window of the photo map', () => {
  it('is only one', () => {
    const windows = start()
    act(() => windows.current.photo.show('p1'))
    act(() => windows.current.sign.show('s1'))
    expect([windows.current.photo.id, windows.current.sign.id]).toEqual([null, 's1'])
  })

  it('is not closed by a window that is no longer open', () => {
    const windows = start()
    act(() => windows.current.sign.show('s1'))
    act(() => { windows.current.photo.show(null); windows.current.sign.closeFor('another') })
    expect(windows.current.sign.id).toBe('s1')
    act(() => windows.current.sign.closeFor('s1'))
    expect(windows.current.isOpen).toBe(false)
  })

  it('closes with Esc, unless something over it has used the key', () => {
    const windows = start()
    act(() => windows.current.point.show('m1'))
    const used = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true })
    used.preventDefault()
    act(() => { document.body.dispatchEvent(used) })
    expect(windows.current.point.id).toBe('m1')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(windows.current.point.id).toBeNull()
  })

  it('closes with a click on the map, but placing goes on', () => {
    const windows = start()
    act(() => windows.current.photo.show('p1'))
    act(() => windows.current.closeByMapClick())
    expect(windows.current.isOpen).toBe(false)
    act(() => windows.current.placing.show('sign'))
    act(() => windows.current.closeByMapClick())
    expect(windows.current.placing.id).toBe('sign')
  })

  it('knows the way back to the list only for the photo opened there', () => {
    const windows = start()
    act(() => windows.current.openFromList('p1'))
    expect([windows.current.photo.id, windows.current.isFromList]).toEqual(['p1', true])
    act(() => windows.current.photo.show('p2'))
    expect(windows.current.isFromList).toBe(false)
  })

  it('has functions that stay the same, because they are props of the memoized map', () => {
    const windows = start(), before = windows.current
    act(() => windows.current.photo.show('p1'))
    expect(windows.current.photo.show).toBe(before.photo.show)
    expect(windows.current.sign.closeFor).toBe(before.sign.closeFor)
    expect(windows.current.closeByMapClick).toBe(before.closeByMapClick)
  })
})

/** A window of this size, for the media queries. */
const stubScreen = (width: number, height: number, isFinger = true) => vi.stubGlobal('matchMedia', (media: string) => ({
  matches: media.split(',').some((one) => (isFinger || !one.includes('coarse')) && [...one.matchAll(/\((min|max)-(width|height): ([\d.]+)px\)/g)]
    .every(([, limit, side, px]) => (limit === 'min' ? 1 : -1) * ((side === 'width' ? width : height) - Number(px)) >= 0)),
  media, addEventListener() {}, removeEventListener() {},
}))

describe('the photo list', () => {
  it('is a folded sheet on an upright phone, makes room for a photo and comes back as high as it was', () => {
    stubScreen(390, 844)
    const list = renderHook(() => usePhotoList()).result
    expect(list.current.sheet?.height).toBe('summary')
    expect(list.current.isOpen).toBe(false)
    act(() => list.current.sheet!.setHeight('full'))
    expect(list.current.isOpen).toBe(true)
    act(() => list.current.makeRoom())
    expect(list.current.sheet?.height).toBe('summary')
    act(() => list.current.comeBack())
    expect(list.current.sheet?.height).toBe('full')
    // The photo rows get this one, and a new function with every pull would draw all of them again.
    const { makeRoom } = list.current
    act(() => list.current.sheet!.onPull({ px: 300, abovePx: 500 }))
    expect(list.current.makeRoom).toBe(makeRoom)
  })

  // 2026-12-31: the window of the photos without GPS lay over the tools of a map 130 px high.
  it('has the photos without GPS in it on a phone, and while it is folded beside the map they have their window', () => {
    const shown = (...screen: Parameters<typeof stubScreen>) => { stubScreen(...screen); return renderHook(() => usePhotoList()).result }
    expect(shown(390, 844).current.hasNoGps).toBe(true)
    expect(shown(1366, 768).current.hasNoGps).toBe(false)
    expect(shown(1366, 480, false).current.hasNoGps).toBe(false)
    const sideways = shown(568, 320)
    expect(sideways.current.hasNoGps).toBe(true)
    act(() => sideways.current.setOpen(false))
    expect(sideways.current.hasNoGps).toBe(false)
  })

  it.each([[568, 320], [844, 390], [1366, 768]])('stays open beside a map in a window of %i x %i', (width, height) => {
    stubScreen(width, height)
    const list = renderHook(() => usePhotoList()).result
    expect(list.current.sheet).toBeNull()
    act(() => list.current.makeRoom())
    expect(list.current.isOpen).toBe(true)
    act(() => list.current.setOpen(false))
    expect(list.current.isOpen).toBe(false)
  })
})

describe('the photos without GPS over the map', () => {
  it.each([[844, 390], [320, 568]])('are folded in a window of %i x %i, and what is done there is not stored', (width, height) => {
    stubScreen(width, height)
    const store = vi.fn()
    const tray = renderHook(() => useTrayOpen(true, store)).result
    expect(tray.current.isOpen).toBe(false)
    act(() => tray.current.toggle())
    expect(tray.current.isOpen).toBe(true)
    expect(store).not.toHaveBeenCalled()
  })

  it('are as they were left elsewhere', () => {
    stubScreen(390, 844)
    const store = vi.fn()
    const tray = renderHook(() => useTrayOpen(true, store)).result
    expect(tray.current.isOpen).toBe(true)
    act(() => tray.current.toggle())
    expect(store).toHaveBeenCalledWith(false)
  })
})
