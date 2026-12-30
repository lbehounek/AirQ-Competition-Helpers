/** The maps under the course. Those of Mapy.com need a key, the plain one works always. */
export const BASE_MAPS = {
  basic: { name: 'Mapy.cz základní', needsKey: true },
  outdoor: { name: 'Mapy.cz turistická', needsKey: true },
  aerial: { name: 'Mapy.cz letecká', needsKey: true },
  esri: { name: 'Bez klíče (Esri)', needsKey: false },
} as const
export type BaseMap = keyof typeof BASE_MAPS

/** In place of a key: the server the page comes from has one and adds it to the tiles by itself. */
const SERVER_KEY = 'server'
/** Whether the server of the page has a key, so that nobody has to type one in. */
export const serverKey = () => fetch('mapy/ready').then((response) => (response.status === 204 ? SERVER_KEY : ''), () => '')

/** Tiles of a map as a MapLibre source. */
export const tilesOf = (map: BaseMap, key: string) => (map === 'esri'
  ? { tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'], attribution: 'Podklad © Esri', maxzoom: 19 }
  : {
      tiles: [key === SERVER_KEY
        ? `${location.origin}${location.pathname.replace(/[^/]*$/, '')}mapy/${map}/{z}/{x}/{y}`
        : `https://api.mapy.com/v1/maptiles/${map}/256/{z}/{x}/{y}?apikey=${encodeURIComponent(key)}`],
      attribution: '<a href="https://api.mapy.com/copyright" target="_blank" rel="noopener noreferrer">© Seznam.cz a.s. a další</a>',
      maxzoom: 19,
    })

const KEY = 'airq-prototype-mapy-key', MAP = 'airq-prototype-map'
/** The stored value, or an empty text also when the browser refuses its storage. */
const stored = (name: string) => { try { return localStorage.getItem(name) ?? '' } catch { return '' } }
const store = (name: string, value: string) => { try { localStorage.setItem(name, value) } catch { /* for this visit only */ } }

export const readKey = () => stored(KEY)
export const storeKey = (key: string) => store(KEY, key)
export const storeMap = (map: BaseMap) => store(MAP, map)
/** The map chosen the last time, at first always the one of Mapy.com. Without a key see `drawnMap`. */
export function readMap(): BaseMap {
  const last = stored(MAP) as BaseMap
  return last in BASE_MAPS ? last : 'basic'
}
/** What can really be drawn: until there is a key, the map that needs none. */
export const drawnMap = (map: BaseMap, key: string): BaseMap => (BASE_MAPS[map].needsKey && !key ? 'esri' : map)

/** Ask Mapy.com whether a key works. Throws when it cannot be asked. */
export async function keyWorks(key: string): Promise<boolean> {
  const response = await fetch(`https://api.mapy.com/v1/maptiles/basic/tiles.json?apikey=${encodeURIComponent(key)}`)
  if (response.ok) return true
  if (response.status === 401 || response.status === 403) return false
  throw new Error(String(response.status))
}
