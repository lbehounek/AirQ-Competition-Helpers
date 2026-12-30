import { LAYERS, type Layer } from './classes.ts'
import { Network, type LngLat } from './network.ts'
import { decodeTile } from './tile.ts'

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

/**
 * A reader of the data under `base`, which tells a missing file from an unreachable one.
 * `request` is `fetch`, or something else in a test.
 */
export function courseDataReader(base: string, request: (url: string) => Promise<Response>): ReadCourseData {
  return async (path) => {
    let response: Response, content: ArrayBuffer
    try {
      response = await request(`${base.replace(/\/+$/, '')}/${path}`)
      if (response.status === 404 || response.status === 410) throw new CourseDataError('missing', path)
      if (!response.ok) throw new CourseDataError('unreachable', path, new Error(`HTTP ${response.status}`))
      content = await response.arrayBuffer() // the connection can also break in the middle
    } catch (error) {
      throw asDataError(error, 'unreachable', path)
    }
    if (isHtml(content)) throw new CourseDataError('missing', path)
    return content
  }
}

const asDataError = (error: unknown, failure: CourseDataFailure, path: string) =>
  error instanceof CourseDataError ? error : new CourseDataError(failure, path, error)

/** Both bytes every gzip file begins with. As a tile they would mean a class of lines that does not exist. */
const isPacked = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b

/** The content of a tile. Some servers unpack a `.bin` on the way, so both forms are read. */
async function unpacked(content: ArrayBuffer): Promise<Uint8Array> {
  const bytes = new Uint8Array(content)
  if (!isPacked(bytes)) return bytes
  return new Uint8Array(await new Response(new Blob([content]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}

function parseIndex(content: ArrayBuffer): NetworkIndex {
  const index = JSON.parse(new TextDecoder().decode(content)) as Partial<NetworkIndex> | null
  if (index?.format !== 1) throw new Error(`Unknown format of the network: ${index?.format}`)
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
  /** Read a file and make something of it, with every failure as a `CourseDataError`. */
  const readAs = async <T>(path: string, make: (content: ArrayBuffer) => T | Promise<T>): Promise<T> => {
    const content = await read(path).catch((error: unknown) => { throw asDataError(error, 'unreachable', path) })
    if (isHtml(content)) throw new CourseDataError('missing', path)
    try {
      return await make(content)
    } catch (error) {
      throw asDataError(error, 'damaged', path)
    }
  }
  const index = await readAs('index.json', parseIndex)
  const networks = new Map(LAYERS.map((layer) => [layer, new Network()]))
  const loaded = new Map<string, Promise<void>>()
  let bytes = 0
  const loadTile = (layer: Layer, name: string) => readAs(`${layer}/${name}.bin`, async (content) => {
    bytes += content.byteLength
    networks.get(layer)!.add(decodeTile(await unpacked(content)))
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
