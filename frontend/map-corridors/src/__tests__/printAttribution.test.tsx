// 2026-12-29: every printed map said "© Mapbox © OpenStreetMap", also when an ESRI or a
// Mapy.com map was printed. Prints each map the app offers through the real map
// component, the way the print button does, and reads the text put on the sheet.

import { render } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-map-gl/maplibre', async () => (await import('./mocks/reactMapGl')).reactMapGlMock)
vi.mock('maplibre-gl', () => ({
  setWorkerUrl: () => {},
  /** A map that is ready at once and draws nothing; jsdom has no WebGL. */
  Map: class PrintMap {
    on() {}
    off() {}
    once(event: string, handler: () => void) { if (event === 'load' || event === 'idle') handler() }
    fitBounds() {}
    addSource() {}
    addLayer() {}
    getCanvas() { return document.createElement('canvas') }
    remove() {}
  },
}))
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

import { MapProviderView } from '../map/MapProviderView'
import type { MapProviderViewHandle } from '../map/MapProviderView'
import {
  MAP_STYLES, getMapboxAccessToken, getStyleAttribution, getStyleForId, setProviderToken, type MapStyleId,
} from '../config/mapProviders'

const ROUTE = {
  id: 'uploaded-geojson',
  type: 'line' as const,
  data: { type: 'LineString' as const, coordinates: [[14, 50], [15, 51]] },
}

/**
 * What each map has to be credited with on paper. Mapy.com may not be printed, so a sheet
 * made from it shows the Esri map and has to name that one.
 */
const EXPECTED: Record<MapStyleId, string> = {
  'mapy-basic': 'Tiles © Esri',
  'mapy-aerial': 'Tiles © Esri',
  'mapbox-streets': '© Mapbox © OpenStreetMap',
  'mapbox-satellite': '© Mapbox © OpenStreetMap © Maxar',
  'esri-streets': 'Tiles © Esri',
  'esri-satellite': 'Tiles © Esri',
}

/** Print the map chosen by `styleId`; returns every text written on the sheet. */
async function printedTexts(styleId: string, credit?: string): Promise<string[]> {
  const texts: string[] = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => {}, strokeText: () => {}, fillText: (text: string) => { texts.push(text) },
  } as unknown as RenderingContext)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['png'])))
  const ref = createRef<MapProviderViewHandle>()
  render(
    <MapProviderView
      ref={ref}
      mapStyle={getStyleForId(styleId)}
      mapboxAccessToken={getMapboxAccessToken()}
      geojsonOverlays={[{ ...ROUTE, credit }]}
      onReload={() => {}}
    />,
  )
  await ref.current!.captureForPrint()
  return texts
}

beforeEach(() => {
  setProviderToken('mapbox', 'pk.example')
  setProviderToken('mapy', 'example')
})
afterEach(() => { vi.restoreAllMocks() })

describe('the source named on the printed map', () => {
  it('comes with the credit for the lines of a drawn course (2026-12-30)', async () => {
    expect(await printedTexts('mapy-basic', '© OpenStreetMap contributors')).toContain('Tiles © Esri · © OpenStreetMap contributors')
  })

  it.each(MAP_STYLES.map((style) => style.id))('is that of the printed map (%s)', async (id) => {
    expect(await printedTexts(id)).toEqual([EXPECTED[id]])
  })

  it('is that of the replacement when the saved map cannot be used', async () => {
    setProviderToken('mapbox', null)
    setProviderToken('mapy', null)
    expect(await printedTexts('mapbox-satellite')).toEqual(['Tiles © Esri'])
  })
})

describe('getStyleAttribution', () => {
  it('names each source once', () => {
    const source = (attribution?: string) => ({ type: 'raster' as const, tiles: [], attribution })
    expect(getStyleAttribution({
      version: 8, layers: [], sources: { a: source('© A'), b: source('© B'), c: source('© A'), d: source() },
    })).toBe('© A © B')
  })

  it('claims nothing about a map it does not know', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(getStyleAttribution('https://example.com/style.json')).toBe('')
    expect(warn).toHaveBeenCalled()
  })
})
