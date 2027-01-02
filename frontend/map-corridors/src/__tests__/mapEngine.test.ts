/**
 * Which map library draws, and that everything comes from the same one.
 *
 * Bug of 2026-12-29: the Windows app always used Mapbox GL JS, which draws nothing
 * without a Mapbox token, so the map was blank although the Esri tiles arrived. That
 * the tiles are really drawn is checked in a real window by
 * desktop/e2e/mapEngine.spec.ts; here is the choice itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const WORKER_URL = 'app://map-corridors/assets/maplibre-gl-worker-abc123.js'
vi.mock('../mapEngine/maplibreWorkerUrl', () => ({ default: WORKER_URL }))

type SavedToken = () => Promise<string | undefined>

/** The desktop app with this saved token, or the web build with `null`. */
function runIn(getConfig: SavedToken | null) {
  if (!getConfig) return
  vi.stubEnv('VITE_DESKTOP_BUILD', 'true')
  window.electronAPI = { getConfig } as unknown as typeof window.electronAPI
}

/** Start the app up to the first render, with fresh modules. */
async function start() {
  const engine = await import('../mapEngine')
  const providers = await import('../config/mapProviders')
  await (await import('../config/prepareMap')).prepareMap()
  return { engine, providers }
}

/** Every name of the engine must be the one of this package. */
function expectAllFrom(engine: typeof import('../mapEngine'), parts: Record<string, unknown>) {
  expect(engine.MapGL).toBe(parts.default)
  for (const name of ['Layer', 'Marker', 'Popup', 'Source'] as const) expect(engine[name], name).toBe(parts[name])
}

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_MAPBOX_TOKEN', '')
  vi.stubEnv('VITE_MAPYCZ_TOKEN', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.doUnmock('../mapEngine/mapboxEngine')
  vi.restoreAllMocks()
  delete window.electronAPI
})

// 2026-12-31: the key was read after the first render, so every opening began with a screen of
// tiles of the Esri map.
describe('the key of Mapy.com', () => {
  it('is known when the start is over, so that its map is the first one drawn', async () => {
    vi.stubEnv('VITE_MAPYCZ_TOKEN', 'made-up')
    const { providers } = await start()
    expect(providers.isStyleAvailable('mapy-basic')).toBe(true)
    expect(JSON.stringify(providers.getStyleForId('mapy-basic'))).toContain('made-up')
  })
  it('leaves the Esri map when there is none', async () => {
    const { providers } = await start()
    expect(providers.usableStyleId('mapy-basic')).toBe('esri-streets')
  })
})

describe('the desktop app', () => {
  it.each([
    ['no token', async () => undefined],
    ['a cleared token', async () => ''],
    ['a token of spaces', async () => '  '],
    ['settings that cannot be read', async () => { throw new Error('untrusted sender') }],
  ] as [string, SavedToken][])('draws with MapLibre and offers no Mapbox style with %s', async (_name, getConfig) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    runIn(getConfig)
    const { engine, providers } = await start()

    expect(engine.getMapEngineName()).toBe('maplibre')
    expectAllFrom(engine, await import('react-map-gl/maplibre'))
    expect(typeof (engine.gl as unknown as { setWorkerUrl?: unknown }).setWorkerUrl).toBe('function')
    expect(providers.getMapboxAccessToken()).toBeUndefined()
    // A competition saved with a Mapbox style falls back to Esri, a satellite map to a satellite map.
    expect(providers.getStyleForId('mapbox-satellite')).toBe(providers.getStyleForId('esri-satellite'))
  })

  it('draws with Mapbox GL and offers its styles with a token', async () => {
    runIn(async () => ' pk.example ')
    const { engine, providers } = await start()

    expect(engine.getMapEngineName()).toBe('mapbox')
    expect(engine.gl).toHaveProperty('accessToken', 'pk.example')
    expect(engine.gl).not.toHaveProperty('setWorkerUrl')
    expectAllFrom(engine, await import('react-map-gl/mapbox'))
    expect(providers.getStyleForId('mapbox-satellite')).toBe('mapbox://styles/mapbox/satellite-v9')
  })

  it('stays with MapLibre and Esri when Mapbox GL cannot be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock('../mapEngine/mapboxEngine', () => { throw new Error('chunk missing') })
    runIn(async () => 'pk.example')
    const { engine, providers } = await start()

    expect(engine.getMapEngineName()).toBe('maplibre')
    expectAllFrom(engine, await import('react-map-gl/maplibre'))
    expect(providers.isStyleAvailable('mapbox-streets')).toBe(false)
  })
})

describe('the web build', () => {
  it('draws with MapLibre and never offers a Mapbox style, even with a token in .env', async () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.example')
    runIn(null)
    const { engine, providers } = await start()
    expect(engine.getMapEngineName()).toBe('maplibre')
    expect(providers.isStyleAvailable('mapbox-streets')).toBe(false)
  })
})

describe('MapLibre', () => {
  it('knows the worker file the build emitted', async () => {
    // Without it the map is a grey canvas that requests no tiles and logs nothing.
    const { engine } = await start()
    expect((engine.gl as unknown as { getWorkerUrl: () => string }).getWorkerUrl()).toBe(WORKER_URL)
  })

  it('survives being handed a token, which it has no place for', async () => {
    const { engine } = await start()
    expect(Object.isExtensible(engine.gl)).toBe(false) // why writing to it would throw
    expect(() => engine.setEngineAccessToken('pk.example')).not.toThrow()
  })
})

describe('the printed map', () => {
  /** Library and options of every map that was created. */
  let created: [library: string, options: Record<string, unknown>][]

  /** A library that notes what it is asked for; neither can draw in jsdom. */
  const library = (name: string) => ({
    setWorkerUrl: () => {},
    Map: class {
      constructor(options: Record<string, unknown>) { created.push([name, options]) }
      on() {}
      off() {}
      once() { throw new Error('stop here') }
      remove() {}
    },
  })

  beforeEach(() => {
    created = []
    vi.doMock('maplibre-gl', () => library('maplibre'))
    vi.doMock('mapbox-gl', () => ({ default: library('mapbox') }))
  })
  afterEach(() => {
    vi.doUnmock('maplibre-gl')
    vi.doUnmock('mapbox-gl')
  })

  it.each([['maplibre', undefined], ['mapbox', 'pk.example']])(
    'comes from the chosen library (%s), with a canvas that can be read',
    async (name, token) => {
      runIn(async () => token)
      await start()
      const { captureMapForPrint } = await import('../utils/mapCapture')
      const print = captureMapForPrint({ bbox: [[14, 50], [15, 51]], style: 'x', attribution: '', accessToken: token, overlays: [], markers: [] })

      await expect(print).rejects.toThrow('stop here')
      expect(created).toEqual([[name, expect.objectContaining({
        preserveDrawingBuffer: true, canvasContextAttributes: { preserveDrawingBuffer: true },
      })]])
    },
  )
})

describe('the source code', () => {
  it('takes the map library from src/mapEngine only', () => {
    // `react-map-gl/mapbox` and `/maplibre` have separate React contexts, and a
    // second library in the page would draw nothing (or need a token) again.
    const src = join(__dirname, '..')
    const library = String.raw`['"](?:mapbox-gl|maplibre-gl|react-map-gl)['"/]`
    const offenders = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.|^mapEngine\/|^__tests__\//.test(file))
      .filter((file) => {
        const code = readFileSync(join(src, file), 'utf8').replace(/import type [^'"]*['"][^'"]+['"]/g, '')
        return new RegExp(String.raw`(?:from|import)\s*${library}|await import\(${library}`).test(code)
      })
    expect(offenders).toEqual([])
  })
})
