import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StyleSpecification } from 'mapbox-gl'
import { useBaseMapWatch, useMapStyle } from '../../hooks/useMapStyle'
import {
  drawnStyleId, getBaseMapTrouble, getStyleAttribution, getStyleForId, MAP_STYLES, printStyle, reportBaseMapTile, retryBaseMap, setProviderToken,
} from '../mapProviders'
import * as mapEngine from '../../mapEngine'
import { readMapToken } from '../mapToken'

// What is drawn under the course when Mapy.com has no key, refuses it, runs out of credits
// or cannot be reached. The key here is made up; nothing in this file asks a server.

const KEY = 'made-up'
/** The map the hook asks to load its tiles again. */
let mapOnScreen: unknown = null
const failing = (source: string, status: number, times: number) => { for (let i = 0; i < times; i += 1) reportBaseMapTile(source, status) }
const tilesOf = (style: string | StyleSpecification) => JSON.stringify((style as StyleSpecification).sources)
const watch = (preferredId: string) => {
  const onChange = vi.fn()
  return { onChange, ...renderHook(() => ({ style: useMapStyle({ preferredId, onChange }), map: useBaseMapWatch({ current: mapOnScreen as never }, 'mapbox://styles/a/b') })) }
}

beforeEach(() => {
  setProviderToken('mapy', KEY)
  retryBaseMap()
  reportBaseMapTile('esri-streets', 'loaded')
})
afterEach(() => { setProviderToken('mapy', null); vi.restoreAllMocks(); mapOnScreen = null })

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

// 2026-12-31: a map opened without the internet stayed empty after it came back.
describe('a map without its tiles', () => {
  const sources = { 'esri-streets': { type: 'raster' }, course: { type: 'geojson' } }
  it('asks for them again when the network is back, and leaves a whole map alone', () => {
    const refreshTiles = vi.fn(), online = () => act(() => { window.dispatchEvent(new Event('online')) })
    mapOnScreen = { getMap: () => ({ getStyle: () => ({ sources }), refreshTiles }) }
    const { result } = watch('esri-streets')
    act(() => reportBaseMapTile('esri-streets', 'loaded'))
    online()
    refreshTiles.mockClear() // whatever an earlier test left behind
    online()
    expect(refreshTiles).not.toHaveBeenCalled()
    act(() => failing('esri-streets', 0, 4))
    expect(result.current.map.trouble).toBe('blank')
    online()
    expect(refreshTiles.mock.calls).toEqual([['esri-streets']])
    // Also a single hole, too few for a message.
    act(() => reportBaseMapTile('esri-streets', 'loaded'))
    act(() => failing('esri-streets', 0, 1))
    online()
    expect(refreshTiles).toHaveBeenCalledTimes(2)
  })

  it('shows that it is trying when the user asks for them', () => {
    mapOnScreen = { getMap: () => ({ getStyle: () => ({ sources }), refreshTiles: vi.fn() }) }
    const { result } = watch('esri-streets')
    act(() => failing('esri-streets', 0, 4))
    act(() => result.current.map.retry())
    expect([result.current.map.trouble, result.current.map.isRetrying]).toEqual(['blank', true])
    act(() => reportBaseMapTile('esri-streets', 0))
    expect([result.current.map.trouble, result.current.map.isRetrying]).toEqual(['blank', false])
    act(() => result.current.map.retry())
    act(() => reportBaseMapTile('esri-streets', 'loaded'))
    expect([result.current.map.trouble, result.current.map.isRetrying]).toEqual([null, false])
  })
})

// 2026-12-31: only the sources of the other maps were watched, so nobody was told.
describe('a map of Mapbox without the internet', () => {
  beforeEach(() => { vi.spyOn(mapEngine, 'getMapEngineName').mockReturnValue('mapbox'); vi.spyOn(console, 'warn').mockImplementation(() => {}) })
  const tile = (type: string) => ({ sourceId: 'composite', source: { type }, tile: {} })

  it('is said to be missing when its style does not come, and the style is asked for again', () => {
    const setStyle = vi.fn(), getStyle = () => { throw new Error('Style is not done loading') }
    mapOnScreen = { getMap: () => ({ getStyle, setStyle }) }
    const { result } = watch('mapbox-streets')
    act(() => result.current.map.events.onError({ error: { message: 'Failed to fetch https://api.mapbox.com/styles/v1/a/b?access_token=secret' } }))
    expect(result.current.map.trouble).toBe('blank')
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('secret')
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(setStyle).toHaveBeenCalledExactlyOnceWith('mapbox://styles/a/b')
    act(() => result.current.map.events.onSourceData(tile('vector')))
    expect(result.current.map.trouble).toBeNull()
  })

  it('is said to be missing when its tiles do not come; our own lines are no tiles of it', () => {
    const reload = vi.fn()
    mapOnScreen = { getMap: () => ({ getStyle: () => ({ sources: { composite: { type: 'vector' }, course: { type: 'geojson' } } }), getSource: () => ({ reload }) }) }
    const { result } = watch('mapbox-streets')
    const fails = (type: string) => act(() => { for (let i = 0; i < 4; i += 1) result.current.map.events.onError({ ...tile(type), error: { message: 'Failed to fetch' } }) })
    fails('geojson')
    expect(result.current.map.trouble).toBeNull()
    fails('vector')
    expect(result.current.map.trouble).toBe('blank')
    act(() => result.current.map.events.onSourceData(tile('geojson')))
    expect(result.current.map.trouble).toBe('blank')
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(reload).toHaveBeenCalledTimes(1)
    act(() => result.current.map.events.onSourceData(tile('vector')))
    expect(result.current.map.trouble).toBeNull()
  })

  it('is not said to be missing for a wrong token or a missing picture', () => {
    const { result } = watch('mapbox-streets')
    for (const error of [{ status: 401, message: 'Unauthorized', url: 'https://api.mapbox.com/styles/v1/a/b?x' }, { message: 'Failed to fetch https://api.mapbox.com/styles/v1/a/b/sprite@2x.json?x' }, { message: 'layers.x: unknown' }]) {
      act(() => result.current.map.events.onError({ error }))
    }
    expect(result.current.map.trouble).toBeNull()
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
  })
  it('credit Mapy.com with a link, and without its code on paper', () => {
    const style = getStyleForId('mapy-basic')
    expect(tilesOf(style)).toContain('https://api.mapy.com/copyright')
    expect(getStyleAttribution(style)).toBe('© Seznam.cz a.s. a další')
  })
})
