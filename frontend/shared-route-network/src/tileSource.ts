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

export interface TileSource {
  index: NetworkIndex
  /** The lines of a layer around the points. Tiles already here are not read again. */
  load: (layer: Layer, points: readonly LngLat[], marginKm: number) => Promise<Network>
  /** Bytes read so far. */
  bytes: () => number
}

/** `read` gives the content of a file of the data by its path, unpacked as it is stored. */
export async function createTileSource(read: (path: string) => Promise<ArrayBuffer>): Promise<TileSource> {
  const index = JSON.parse(new TextDecoder().decode(await read('index.json'))) as NetworkIndex
  if (index.format !== 1) throw new Error(`Unknown format of the network: ${index.format}`)
  const networks = new Map(LAYERS.map((layer) => [layer, new Network()]))
  const loaded = new Map<string, Promise<void>>()
  let bytes = 0
  const loadTile = async (layer: Layer, name: string) => {
    const packed = await read(`${layer}/${name}.bin`)
    bytes += packed.byteLength
    const unpacked = new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')))
    networks.get(layer)!.add(decodeTile(new Uint8Array(await unpacked.arrayBuffer())))
  }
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
