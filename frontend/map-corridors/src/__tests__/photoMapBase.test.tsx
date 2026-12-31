// The base map of photo placement: who made it stays readable, and the user hears when
// another map is drawn or none (2026-12-30). The same rules as while drawing a course.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const seen = vi.hoisted(() => ({ map: null as Record<string, any> | null }))
vi.mock('react-map-gl/maplibre', async () => {
  const { reactMapGlMock } = await import('./mocks/reactMapGl')
  return { ...reactMapGlMock, default: (props: Record<string, any>) => { seen.map = props; return <div>{props.children}</div> } }
})

import { MapProviderView } from '../map/MapProviderView'
import { I18nProvider } from '../contexts/I18nContext'
import { getStyleForId, setProviderToken, type MapStyleId } from '../config/mapProviders'
import { useMapStyle } from '../hooks/useMapStyle'

const chosen = vi.fn()
function PhotoMap() {
  const [id] = useMapStyle({ preferredId: 'mapy-basic', onChange: chosen })
  return <MapProviderView mapStyle={getStyleForId(id)} mapStyleId={id satisfies MapStyleId} onReload={() => {}} />
}
const tileFails = (source: string, status?: number) => act(() => seen.map!.onError({ sourceId: source, tile: {}, error: { status, message: 'https://example.com/?apikey=secret' } }))

beforeEach(() => {
  localStorage.setItem('app-locale', 'cz')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  setProviderToken('mapy', 'test-key')
  render(<I18nProvider><PhotoMap /></I18nProvider>)
})
afterEach(() => { cleanup(); setProviderToken('mapy', null); vi.restoreAllMocks() })

describe('the base map of photo placement', () => {
  it('shows the logo of Mapy.com only while its map is drawn', () => {
    expect(screen.getByRole('link', { name: 'Mapy.com' })).toBeVisible()
    tileFails('mapy-basic', 401)
    expect(screen.queryByRole('link', { name: 'Mapy.com' })).toBeNull()
    expect(Object.keys(seen.map!.mapStyle.sources)).toEqual(['esri-streets'])
    // What the user chose stays chosen.
    expect(chosen).not.toHaveBeenCalled()
  })

  it('says that another map is drawn, until it is closed', () => {
    tileFails('mapy-basic', 403)
    expect(screen.getByText(/náhradní mapu/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /close/i }))
    expect(screen.queryByText(/náhradní mapu/)).toBeNull()
  })

  // 2026-12-31: a map created with a style of Mapbox had no letters after a change to another
  // map. The library reads the font only when the map is made, so it must be there from the
  // start, and the change must not make a new map, which would lose its place and drags.
  it('has the letters of its labels from the start, whatever style comes first', () => {
    cleanup()
    const view = (style: Parameters<typeof MapProviderView>[0]['mapStyle']) => <I18nProvider><MapProviderView mapStyle={style} mapboxAccessToken="made-up" onReload={() => {}} /></I18nProvider>
    const { rerender, container } = render(view('mapbox://styles/mapbox/streets-v12'))
    expect(seen.map!.localFontFamily).toMatch(/Arial/)
    const made = container.firstElementChild
    rerender(view(getStyleForId('esri-streets')))
    expect(seen.map!.localFontFamily).toMatch(/Arial/)
    expect(container.firstElementChild).toBe(made)
  })

  it('says that there is no map at all, and never writes the key to the log', () => {
    for (let i = 0; i < 4; i++) tileFails('mapy-basic')
    for (let i = 0; i < 4; i++) tileFails('esri-streets')
    expect(screen.getByText(/nejspíš jste bez internetu/)).toBeVisible()
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('secret')
  })
})
