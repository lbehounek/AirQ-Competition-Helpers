// Which map is drawn for the one a competition has stored, and that it stays the same object
// (2026-12-31). The keys are made up; nothing in this file asks a server.

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMapStyle } from '../../hooks/useMapStyle'
import * as mapEngine from '../../mapEngine'
import { getStyleForId, MAP_STYLES, setProviderToken, type MapStyleId } from '../mapProviders'

const clearKeys = () => { setProviderToken('mapy', null); setProviderToken('mapbox', null) }
beforeEach(clearKeys)
afterEach(() => { clearKeys(); vi.restoreAllMocks() })

// The map loads everything anew for another object, whatever is in it: all lines blinked out at
// every click and at every step of a drag over Mapy.com.
describe('a style', () => {
  it('is the same object for as long as its key is the same', () => {
    setProviderToken('mapy', 'made-up')
    setProviderToken('mapbox', 'pk.made-up')
    for (const { id } of MAP_STYLES) expect(getStyleForId(id), id).toBe(getStyleForId(id))
    // The same key said again is no other key.
    const before = getStyleForId('mapy-basic')
    setProviderToken('mapy', 'made-up')
    expect(getStyleForId('mapy-basic')).toBe(before)
  })

  it.each(['mapy-basic', 'mapy-aerial'] as const)('%s is another one with another key, and with the other library', (id) => {
    setProviderToken('mapy', 'first')
    const first = getStyleForId(id)
    setProviderToken('mapy', 'second')
    const second = getStyleForId(id)
    expect(second).not.toBe(first)
    expect(JSON.stringify(second)).toContain('apikey=second')
    vi.spyOn(mapEngine, 'getMapEngineName').mockReturnValue('mapbox')
    expect(getStyleForId(id)).not.toBe(second)
    expect(getStyleForId(id)).toHaveProperty('glyphs')
  })

  // 2026-12-31: a competition on another map loaded a screen of Mapy.com first, for its credits.
  it('has no tiles while it is not known which map is stored', () => {
    setProviderToken('mapy', 'made-up')
    expect(getStyleForId(null)).toMatchObject({ sources: {}, layers: [] })
    expect(getStyleForId(null)).toBe(getStyleForId(null))
  })

  it('is not shared by the two maps of Mapy.com', () => {
    setProviderToken('mapy', 'made-up')
    expect(getStyleForId('mapy-basic')).not.toBe(getStyleForId('mapy-aerial'))
  })
})

/** A competition with this map stored, open in the app. */
function open(stored: string | undefined) {
  const onChange = vi.fn()
  const hook = renderHook(({ preferredId }: { preferredId: string | undefined }) => useMapStyle({ preferredId, onChange }), { initialProps: { preferredId: stored } })
  return { onChange, store: (preferredId: string) => hook.rerender({ preferredId }), pick: (id: MapStyleId) => act(() => hook.result.current[1](id)), drawn: () => hook.result.current[0] }
}

// `mapbox-streets` was stored as the default of every competition; on the web it never worked.
describe('a competition whose stored map cannot be used here', () => {
  it.each([['before', true], ['after', false]])('opens on Mapy.com, with the key known %s it', (_when, isEarly) => {
    if (isEarly) setProviderToken('mapy', 'made-up')
    const { drawn, onChange } = open('mapbox-streets')
    if (!isEarly) {
      expect(drawn()).toBe('esri-streets')
      act(() => setProviderToken('mapy', 'made-up'))
    }
    expect(drawn()).toBe('mapy-basic')
    // Only drawn: on a computer with a token of Mapbox the stored one still works.
    expect(onChange).not.toHaveBeenCalled()
  })

  it('stays a satellite map when it was one', () => {
    expect(open('mapbox-satellite').drawn()).toBe('esri-satellite')
    setProviderToken('mapy', 'made-up')
    expect(open('satellite').drawn()).toBe('mapy-aerial')
  })

  it('is on Mapy.com also with a name nobody knows', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    setProviderToken('mapy', 'made-up')
    expect(open('some-future-map').drawn()).toBe('mapy-basic')
  })
})

describe('a map that works and was chosen', () => {
  it.each(['esri-streets', 'esri-satellite', 'mapy-aerial', 'mapbox-streets'])('%s stays, whichever keys there are', (id) => {
    setProviderToken('mapy', 'made-up')
    setProviderToken('mapbox', 'pk.made-up')
    const { drawn, onChange } = open(id)
    expect(drawn()).toBe(id)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('is drawn at once, before it is stored, and what is stored later wins', () => {
    setProviderToken('mapy', 'made-up')
    const { drawn, pick, store, onChange } = open('mapbox-streets')
    pick('esri-streets')
    expect(drawn()).toBe('esri-streets')
    expect(onChange.mock.calls).toEqual([['esri-streets']])
    store('esri-streets')
    expect(drawn()).toBe('esri-streets')
    // Back to what was there before the choice: the old choice must not come back with it.
    store('mapbox-streets')
    expect(drawn()).toBe('mapy-basic')
  })

  it('is taken over once the competition is read', () => {
    setProviderToken('mapy', 'made-up')
    const { drawn, store } = open(undefined)
    store('esri-satellite')
    expect(drawn()).toBe('esri-satellite')
  })

  it('gets its new name stored once, where it works', () => {
    setProviderToken('mapbox', 'pk.made-up')
    const { drawn, onChange } = open('streets')
    expect(drawn()).toBe('mapbox-streets')
    act(() => setProviderToken('mapy', 'made-up'))
    expect(onChange.mock.calls).toEqual([['mapbox-streets']])
  })
})
