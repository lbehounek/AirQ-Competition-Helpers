import { LAYERS, type Layer } from './classes.ts'
import { Network, type LngLat } from './network.ts'
import { decodeTile, TILE_FORMAT } from './tile.ts'

/** `index.json` of the data: which tiles there are, and their sizes in bytes. */
export interface NetworkIndex {
  format: number
  area: string
  tile: number
  /** The day of the map data. */
  data: string
  attribution: string
  layers: Record<string, Record<string, number>>
}

/** Names of the tiles around the points, with a margin for a way that goes around. */
export function tilesAround(points: readonly LngLat[], tile: number, marginKm: number): string[] {
  const lat = points.map((point) => point[1]), lng = points.map((point) => point[0])
  const north = marginKm / 111.2, east = north / Math.cos((lat[0] * Math.PI) / 180)
  // Rounded first: 14.6 / 0.2 is 72.99999999999999 and would name the tile next to it.
  const cell = (degrees: number) => Math.floor(Math.round(degrees * 100_000) / Math.round(tile * 100_000))
  const names: string[] = []
  for (let x = cell(Math.min(...lng) - east); x <= cell(Math.max(...lng) + east); x += 1) {
    for (let y = cell(Math.min(...lat) - north); y <= cell(Math.max(...lat) + north); y += 1) names.push(`${x}_${y}`)
  }
  return names
}

/**
 * Why a file of the map data cannot be used.
 * - `missing`     it is not there. The page asks for data of another version than the server
 *                 has, so asking again does not help, loading the application anew does
 * - `unreachable` no answer, or the server is in trouble; asking again may help
 * - `damaged`     it came, but it is not what it should be
 */
export type CourseDataFailure = 'missing' | 'unreachable' | 'damaged'

export class CourseDataError extends Error {
  readonly failure: CourseDataFailure
  readonly path: string
  constructor(failure: CourseDataFailure, path: string, cause?: unknown) {
    super(`${path}: ${failure}`, { cause })
    this.name = 'CourseDataError'
    this.failure = failure
    this.path = path
  }
}

/** Gives the content of a file of the data by its path, or rejects, best with a `CourseDataError`. */
export type ReadCourseData = (path: string) => Promise<ArrayBuffer>

/** A hosting without a real 404 answers with the page of the application, and 200. No file of the data begins like that. */
function isHtml(content: ArrayBuffer): boolean {
  const start = new TextDecoder().decode(content.slice(0, 100)).trimStart().toLowerCase()
  return start.startsWith('<!doctype') || start.startsWith('<html')
}

/** For so long nothing at all may come before a request is given up. */
const STALLED_AFTER_MS = 20_000

/**
 * A reader of the data under `base`, which tells a missing file from an unreachable one.
 * `request` is `fetch`, or something else in a test.
 *
 * A request that hangs ends as `unreachable`, or the search would wait for ever and nothing
 * could be tried again. What counts is that no byte comes, not how long it takes: on a slow
 * network a long leg needs minutes and still gets there. Anything that comes to this reader
 * counts for all its requests, because the browser sends only a few at once and the others
 * wait in a queue without a sign of life of their own.
 */
export function courseDataReader(
  base: string, request: (url: string, options: { signal: AbortSignal }) => Promise<Response>, stalledAfterMs = STALLED_AFTER_MS,
): ReadCourseData {
  let movedAt = 0

  /** What `work` gives, or a rejection and an aborted request once nothing has come for too long. */
  async function unlessStalled<T>(work: (signal: AbortSignal, onMove: () => void) => Promise<T>): Promise<T> {
    const controller = new AbortController(), startedAt = Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    const stalled = new Promise<never>((_, reject) => {
      const check = () => {
        const left = Math.max(movedAt, startedAt) + stalledAfterMs - Date.now()
        if (left > 0) { timer = setTimeout(check, left); return }
        const error = new Error(`Nothing came for ${stalledAfterMs} ms`)
        reject(error)
        controller.abort(error)
      }
      timer = setTimeout(check, stalledAfterMs)
    })
    try {
      return await Promise.race([work(controller.signal, () => { movedAt = Date.now() }), stalled])
    } finally {
      clearTimeout(timer)
    }
  }

  return async (path) => {
    let content: ArrayBuffer
    try {
      content = await unlessStalled(async (signal, onMove) => {
        const response = await request(`${base.replace(/\/+$/, '')}/${path}`, { signal })
        onMove()
        if (response.status === 404 || response.status === 410) throw new CourseDataError('missing', path)
        if (!response.ok) throw new CourseDataError('unreachable', path, new Error(`HTTP ${response.status}`))
        return contentOf(response, onMove) // the connection can also break in the middle
      })
    } catch (error) {
      throw asDataError(error, 'unreachable', path)
    }
    if (isHtml(content)) throw new CourseDataError('missing', path)
    return content
  }
}

/** The whole content of a response, with a call of `onMove` for each part that comes. */
async function contentOf(response: Response, onMove: () => void): Promise<ArrayBuffer> {
  if (!response.body) return response.arrayBuffer()
  const reader = response.body.getReader(), parts: Uint8Array<ArrayBuffer>[] = []
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    onMove()
    parts.push(part.value)
  }
  return new Blob(parts).arrayBuffer()
}

const asDataError = (error: unknown, failure: CourseDataFailure, path: string) =>
  error instanceof CourseDataError ? error : new CourseDataError(failure, path, error)

/** Read a file and make something of it, with every failure as a `CourseDataError`; what `make` throws means damaged data. */
export async function readAs<T>(read: ReadCourseData, path: string, make: (content: ArrayBuffer) => T | Promise<T>): Promise<T> {
  const content = await read(path).catch((error: unknown) => { throw asDataError(error, 'unreachable', path) })
  if (isHtml(content)) throw new CourseDataError('missing', path)
  try {
    return await make(content)
  } catch (error) {
    throw asDataError(error, 'damaged', path)
  }
}

/** Both bytes every gzip file begins with. As a tile they would mean a class of lines that does not exist. */
const isPacked = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b

/** The content of a tile. Some servers unpack a `.bin` on the way, so both forms are read. */
async function unpacked(content: ArrayBuffer): Promise<Uint8Array> {
  const bytes = new Uint8Array(content)
  if (!isPacked(bytes)) return bytes
  return new Uint8Array(await new Response(new Blob([content]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}

/**
 * The index of the data, or an error when it is not one of the format this code reads. The
 * application is always published together with its own data, so another format means a
 * mixed-up deployment; nothing is converted, it counts as damaged data.
 */
function parseIndex(content: ArrayBuffer): NetworkIndex {
  const index = JSON.parse(new TextDecoder().decode(content)) as Partial<NetworkIndex> | null
  if (index?.format !== TILE_FORMAT) throw new Error(`Unknown format of the network: ${index?.format}`)
  if (!(Number(index.tile) > 0) || !index.layers || typeof index.layers !== 'object') throw new Error('The index lists no tiles')
  return index as NetworkIndex
}

/**
 * Whether the data reach to a place: some layer has the tile it lies in. false means that
 * nothing can be found there, which is not the same as a leg that nothing leads along.
 */
export const hasDataAt = ({ tile, layers }: NetworkIndex, place: LngLat): boolean => {
  const [name] = tilesAround([place], tile, 0)
  return Object.values(layers).some((tiles) => name in tiles)
}

export interface TileSource {
  index: NetworkIndex
  /**
   * The lines of a layer around the points. Tiles already here are not read again, and one
   * the index does not list is not asked for: there are no such lines. Rejects with a
   * `CourseDataError` when a tile cannot be read; the next call then reads it again.
   */
  load: (layer: Layer, points: readonly LngLat[], marginKm: number) => Promise<Network>
  /** Bytes read so far. */
  bytes: () => number
}

/** The map data behind `read`. Rejects with a `CourseDataError` when the index cannot be read. */
export async function createTileSource(read: ReadCourseData): Promise<TileSource> {
  const index = await readAs(read, 'index.json', parseIndex)
  const networks = new Map(LAYERS.map((layer) => [layer, new Network()]))
  const loaded = new Map<string, Promise<void>>()
  let bytes = 0
  const loadTile = (layer: Layer, name: string) => readAs(read, `${layer}/${name}.bin`, async (content) => {
    bytes += content.byteLength
    networks.get(layer)!.add(decodeTile(await unpacked(content), Math.round(index.tile * 100_000)))
  })
  return {
    index,
    bytes: () => bytes,
    load: async (layer, points, marginKm) => {
      await Promise.all(tilesAround(points, index.tile, marginKm).filter((name) => name in (index.layers[layer] ?? {})).map((name) => {
        const key = `${layer}/${name}`
        if (!loaded.has(key)) {
          loaded.set(key, loadTile(layer, name).catch((error: unknown) => {
            loaded.delete(key) // the next attempt reads it again
            throw error
          }))
        }
        return loaded.get(key)!
      }))
      return networks.get(layer)!
    },
  }
}
