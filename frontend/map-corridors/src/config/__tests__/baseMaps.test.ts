import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StyleSpecification } from 'mapbox-gl'
import { useBaseMapWatch, useMapStyle } from '../../hooks/useMapStyle'
import {
  drawnStyleId, getBaseMapTrouble, getStyleAttribution, getStyleForId, labelOptions, MAP_STYLES, printStyle, reportBaseMapTile, retryBaseMap, setProviderToken,
} from '../mapProviders'
import { readMapToken } from '../mapToken'

// What is drawn under the course when Mapy.com has no key, refuses it, runs out of credits
// or cannot be reached. The key here is made up; nothing in this file asks a server.

const KEY = 'made-up'
const failing = (source: string, status: number, times: number) => { for (let i = 0; i < times; i += 1) reportBaseMapTile(source, status) }
const tilesOf = (style: string | StyleSpecification) => JSON.stringify((style as StyleSpecification).sources)
const watch = (preferredId: string) => {
  const onChange = vi.fn()
  return { onChange, ...renderHook(() => ({ style: useMapStyle({ preferredId, onChange }), map: useBaseMapWatch() })) }
}

beforeEach(() => {
  setProviderToken('mapy', KEY)
  retryBaseMap()
  reportBaseMapTile('esri-streets', 'loaded')
})
afterEach(() => { setProviderToken('mapy', null); vi.restoreAllMocks() })

describe('the base map', () => {
  it('is Esri without a key, and nobody is told', () => {
    setProviderToken('mapy', null)
    const { result, onChange } = watch('mapy-basic')
    expect(result.current.style[0]).toBe('esri-streets')
    expect(result.current.map.trouble).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('is Mapy.com from its present host as soon as there is a key', () => {
    expect(watch('mapy-basic').result.current.style[0]).toBe('mapy-basic')
    expect(tilesOf(getStyleForId('mapy-basic'))).toContain(`https://api.mapy.com/v1/maptiles/basic/256/{z}/{x}/{y}?apikey=${KEY}`)
    expect(tilesOf(getStyleForId('mapy-aerial'))).not.toContain('api.mapy.cz')
  })

  it.each([['a wrong key', 401], ['a refused key', 403], ['used-up credits', 429]])('becomes Esri at the first tile with %s, and the choice stays stored', (_name, status) => {
    const { result, onChange } = watch('mapy-basic')
    act(() => reportBaseMapTile('mapy-basic', status))
    expect(result.current.style[0]).toBe('esri-streets')
    expect(result.current.map.trouble).toBe('replaced')
    expect(onChange).not.toHaveBeenCalled()
    // Said once; the other map stays.
    act(() => result.current.map.dismiss())
    expect([result.current.style[0], result.current.map.trouble]).toEqual(['esri-streets', null])
  })

  it('is replaced by the map of the same kind', () => {
    reportBaseMapTile('mapy-aerial', 403)
    expect(drawnStyleId('mapy-aerial')).toBe('esri-satellite')
    expect(drawnStyleId('mapbox-streets')).toBe('mapbox-streets')
  })

  it.each([['a broken server', 503], ['no answer', 0]])('bears a few tiles with %s, and becomes Esri after several in a row', (_name, status) => {
    failing('mapy-basic', status, 3)
    reportBaseMapTile('mapy-basic', 'loaded')
    failing('mapy-basic', status, 3)
    expect(drawnStyleId('mapy-basic')).toBe('mapy-basic')
    failing('mapy-basic', status, 1)
    expect(drawnStyleId('mapy-basic')).toBe('esri-streets')
  })

  it('does not mind a tile that does not exist, or the tiles of other sources', () => {
    failing('mapy-basic', 404, 20)
    failing('course', 503, 20)
    expect(drawnStyleId('mapy-basic')).toBe('mapy-basic')
    expect(getBaseMapTrouble()).toBeNull()
  })

  it('is said to be missing when no map comes at all, until one does', () => {
    failing('mapy-basic', 0, 4)
    failing('esri-streets', 0, 4)
    expect(getBaseMapTrouble()).toBe('blank')
    reportBaseMapTile('esri-streets', 'loaded')
    expect(getBaseMapTrouble()).toBe('replaced')
  })

  it('is tried again when the user picks it, and when the network is back', () => {
    const { result, onChange } = watch('mapy-basic')
    act(() => failing('mapy-basic', 0, 4))
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(result.current.style[0]).toBe('mapy-basic')
    act(() => reportBaseMapTile('mapy-basic', 403))
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(result.current.style[0]).toBe('esri-streets') // the key is still a refused one
    act(() => result.current.style[1]('mapy-basic'))
    expect(result.current.style[0]).toBe('mapy-basic')
    expect(onChange.mock.calls).toEqual([['mapy-basic']])
  })

  it('hears of its tiles from the events of the map, without the key in the console', () => {
    const { result } = watch('mapy-basic'), warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { events } = result.current.map
    act(() => events.onError({ sourceId: 'mapy-basic', tile: {}, error: { status: 403, message: `AJAXError: Forbidden (403): https://api.mapy.com/v1/x?apikey=${KEY}` } }))
    expect(result.current.style[0]).toBe('esri-streets')
    expect(JSON.stringify(warn.mock.calls)).toContain('Forbidden')
    expect(JSON.stringify(warn.mock.calls)).not.toContain(KEY)
    // An error of the style itself is no missing tile.
    act(() => { for (let i = 0; i < 9; i += 1) events.onError({ sourceId: 'esri-streets', error: { message: 'x' } }) })
    expect(result.current.map.trouble).toBe('replaced')
  })
})

describe('the key saved in the Windows app', () => {
  afterEach(() => { vi.unstubAllEnvs(); delete (window as { electronAPI?: unknown }).electronAPI })
  it('goes before the one of the build', async () => {
    vi.stubEnv('VITE_MAPYCZ_TOKEN', 'of-the-build')
    const read = (saved: string | null) => {
      Object.assign(window, { electronAPI: { getConfig: async () => saved } })
      return readMapToken('mapy')
    }
    expect(await read('of-the-user')).toBe('of-the-user')
    expect(await read(null)).toBe('of-the-build')
  })
})

describe('a print', () => {
  it('never has a map of Mapy.com, and credits the one it has', () => {
    const styles = MAP_STYLES.map(({ id }) => [id, printStyle(getStyleForId(id))] as const)
    for (const [, style] of styles) expect(JSON.stringify(style)).not.toMatch(/mapy\.c|apikey/)
    const printed = Object.fromEntries(styles)
    expect(printed['mapy-basic']).toBe(getStyleForId('esri-streets'))
    expect(printed['mapy-aerial']).toBe(getStyleForId('esri-satellite'))
    expect(printed['esri-satellite']).toBe(getStyleForId('esri-satellite'))
    expect(getStyleAttribution(printed['mapy-basic'])).toBe('Tiles © Esri')
  })
})

describe('the labels of a map', () => {
  it('need no fonts from a server', () => {
    // MapLibre draws the letters itself exactly when the style names no fonts.
    for (const { id, requiredToken } of MAP_STYLES) if (requiredToken !== 'mapbox') expect(getStyleForId(id)).not.toHaveProperty('glyphs')
    expect(labelOptions(getStyleForId('mapy-basic')).localFontFamily).toBeTruthy()
    expect(labelOptions('mapbox://styles/mapbox/streets-v12')).toEqual({})
  })
  it('credit Mapy.com with a link, and without its code on paper', () => {
    const style = getStyleForId('mapy-basic')
    expect(tilesOf(style)).toContain('https://api.mapy.com/copyright')
    expect(getStyleAttribution(style)).toBe('© Seznam.cz a.s. a další')
  })
})
