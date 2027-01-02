/* eslint-disable react-refresh/only-export-components -- only tests use this file */
// Stands in for react-map-gl: jsdom draws no maps. Unlike the shared mock in
// src/__tests__/mocks it takes clicks, has a centre that can be moved, and lets a test see
// the lines that would be drawn. One degree is 1000 pixels in both directions.

import { act, screen } from '@testing-library/react'
import { useImperativeHandle, type ReactNode, type Ref } from 'react'
import { vi } from 'vitest'
import type { FeatureCollection, LineString } from 'geojson'
import type { LngLat } from '@airq/shared-route-network'

const PX = 1000
interface Handlers { onClick: (event: unknown) => void; onError: (event: unknown) => void; onSourceData: (event: unknown) => void }

/** The map on screen, as the tests see and move it. */
export const fakeMap = {
  centre: [15.1, 50.1] as LngLat,
  /** The leg the next click hits, null for none. */
  legUnderClick: null as number | null,
  handlers: null as Handlers | null,
  style: null as unknown,
  /** The font for the letters the map draws itself. */
  font: undefined as unknown,
  sources: {} as Record<string, unknown>,
  /** What the map was told to show at first. */
  start: null as unknown,
  fitBounds: vi.fn(),
  easeTo: vi.fn(),
  /** What the scale bar was last made with. */
  scale: null as unknown,
}

/** Begin a test with a map nobody has touched. */
export function resetFakeMap() {
  Object.assign(fakeMap, { centre: [15.1, 50.1], legUnderClick: null, handlers: null, style: null, sources: {}, start: null, scale: null })
  fakeMap.fitBounds.mockClear()
  fakeMap.easeTo.mockClear()
}

/** The lines of a source as they would be drawn. */
export const drawn = (id: string) => (fakeMap.sources[id] as FeatureCollection<LineString>).features

/** Click the map at a place, on a leg when its number is given. */
export function clickMap([lng, lat]: LngLat, leg: number | null = null) {
  fakeMap.legUnderClick = leg
  act(() => fakeMap.handlers!.onClick({ point: { x: lng * PX, y: -lat * PX }, lngLat: { lng, lat }, target: made }))
}

/** Move a mouse, or whatever else, to a place on the map; `leg` is what lies there. Waits for the frame it is read in. */
export async function hoverMap([lng, lat]: LngLat, leg: number | null = null, pointerType = 'mouse') {
  fakeMap.legUnderClick = leg
  const { x, y } = made.project([lng, lat])
  await act(async () => {
    screen.getByTestId('canvas').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, pointerType }))
    await new Promise((resolve) => requestAnimationFrame(resolve))
  })
}

const canvas = { style: {} as Record<string, string>, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1e9, height: 1e9 }) }

const made = {
  getMap: () => made,
  getContainer: () => document.querySelector('[data-testid="map"]') ?? document.createElement('div'),
  resize: () => {},
  getCanvas: () => canvas,
  // For the map sheet, which is taken by its edge on the element the map listens on.
  getCanvasContainer: () => document.querySelector<HTMLElement>('[data-testid="map"]') ?? document.createElement('div'),
  dragPan: { enable: vi.fn(), disable: vi.fn() },
  getCenter: () => ({ lng: fakeMap.centre[0], lat: fakeMap.centre[1] }),
  getBounds: () => ({ contains: () => true, getWest: () => 14, getSouth: () => 49, getEast: () => 16, getNorth: () => 51 }),
  getZoom: () => 9,
  // Pixels far from every edge, or the drag controller would begin to pan.
  project: ([lng, lat]: LngLat) => ({ x: 5e8 + lng * PX, y: 5e8 - lat * PX }),
  unproject: ([x, y]: [number, number]) => ({ lng: (x - 5e8) / PX, lat: (5e8 - y) / PX }),
  panBy: ([dx, dy]: [number, number]) => { fakeMap.centre = [fakeMap.centre[0] + dx / PX, fakeMap.centre[1] - dy / PX] },
  zoomTo: vi.fn(), easeTo: fakeMap.easeTo,
  fitBounds: fakeMap.fitBounds,
  getLayer: () => ({}),
  queryRenderedFeatures: () => (fakeMap.legUnderClick === null ? [] : [{ properties: { index: fakeMap.legUnderClick } }]),
  addControl: vi.fn(), removeControl: vi.fn(), on: vi.fn(), off: vi.fn(),
  hasImage: () => false, addImage: vi.fn(), setMissingStyleImageResolver: vi.fn(),
  touchZoomRotate: { disableRotation: vi.fn() },
}

function MapGL({ ref, children, mapStyle, initialViewState, localFontFamily, ...handlers }: Handlers & { ref: Ref<unknown>; children: ReactNode; mapStyle: unknown; initialViewState: unknown; localFontFamily?: unknown }) {
  useImperativeHandle(ref, () => made, [])
  Object.assign(fakeMap, { handlers, style: mapStyle, start: initialViewState, font: localFontFamily })
  return <div data-testid="map"><canvas data-testid="canvas" /><div className="maplibregl-ctrl-attrib" data-testid="credits" />{children}</div>
}

/** What `vi.mock('../../mapEngine')` gives. */
export const fakeMapEngine = {
  MapGL,
  // In the page only for its place among the others: the later one lies on top.
  Layer: ({ id }: { id: string }) => <i data-layer={id} />,
  Source: ({ id, data, children }: { id: string; data: unknown; children: ReactNode }) => {
    fakeMap.sources[id] = data
    return <>{children}</>
  },
  Marker: ({ longitude, latitude, children }: { longitude: number; latitude: number; children: ReactNode }) => (
    <div data-testid="marker" data-at={`${longitude.toFixed(3)} ${latitude.toFixed(3)}`}>{children}</div>
  ),
  Popup: () => null,
  gl: { ScaleControl: class { constructor(options: unknown) { fakeMap.scale = options } } },
  getMapEngineName: () => 'maplibre',
  setEngineAccessToken: () => {},
}
