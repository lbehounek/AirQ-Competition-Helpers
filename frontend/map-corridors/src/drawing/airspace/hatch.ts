// The hatching of prohibited areas, the only picture the areas need of a map.
import { GROUPS } from './groups'
import { HATCH, ON_DARK } from './look'

/** The name of the hatching among the images of a map. */
export const HATCH_IMAGE = 'airspace-hatch'
/** The same with a light edge along its lines, for a dark base map. */
export const HATCH_IMAGE_ON_DARK = 'airspace-hatch-on-dark'

/** What a map takes as an image; both libraries take this much, so no canvas is needed. */
export interface Tile { width: number; height: number; data: Uint8ClampedArray }

const channels = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))

/**
 * One tile of the hatching, `scale` times finer than the screen. Worked out point by point
 * and not drawn on a canvas: a canvas is read back from the graphics card, which once
 * stopped the page for 2.4 s (2027-01-01), and jsdom has none at all. With an `edge` every
 * line has white along both sides, in the same picture, so that the two can never part.
 */
export function hatchTile(scale: number, color: string = GROUPS.forbidden.color, edge: { width: number; opacity: number } | null = null): Tile {
  const side = HATCH.step * scale, half = (HATCH.width * scale) / 2
  const [red, green, blue] = channels(color)
  const data = new Uint8ClampedArray(side * side * 4)
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      // The lines are where x + y is a multiple of the side; across a line that is √2 shorter.
      const along = (x + y + 1) % side, away = Math.min(along, side - along) / Math.SQRT2
      const cover = Math.max(0, Math.min(1, half + 0.5 - away))
      const light = edge ? edge.opacity * Math.max(0, Math.min(1, half + edge.width * scale + 0.5 - away)) * (1 - cover) : 0
      const alpha = cover + light, mix = (channel: number) => (alpha ? Math.round((channel * cover + 255 * light) / alpha) : channel)
      data.set([mix(red), mix(green), mix(blue), Math.round(alpha * 255)], (y * side + x) * 4)
    }
  }
  return { width: side, height: side, data }
}

/** What a map has to offer for the hatching; both libraries do. */
export interface ImageMap {
  hasImage: (id: string) => boolean
  addImage: (id: string, image: Tile, options: { pixelRatio: number }) => unknown
  /** How MapLibre asks. It has the event below, too, but only for an image that nobody gave. */
  setMissingStyleImageResolver?: (give: ((id: string) => void) | null) => unknown
  /** How Mapbox GL asks. */
  on: (event: 'styleimagemissing', listener: (event: { id: string }) => void) => unknown
  off: (event: 'styleimagemissing', listener: (event: { id: string }) => void) => unknown
}

/**
 * Give a map the hatching when it asks for it. It asks again after every change of the
 * base map, which throws all images away. Returns a function that stops it.
 */
export function offerHatch(map: ImageMap): () => void {
  const scale = 2
  const give = (id: string) => {
    if ((id !== HATCH_IMAGE && id !== HATCH_IMAGE_ON_DARK) || map.hasImage(id)) return
    map.addImage(id, hatchTile(scale, undefined, id === HATCH_IMAGE_ON_DARK ? ON_DARK.edge : null), { pixelRatio: scale })
  }
  if (map.setMissingStyleImageResolver) {
    map.setMissingStyleImageResolver(give)
    return () => { map.setMissingStyleImageResolver?.(null) }
  }
  const onMissing = ({ id }: { id: string }) => give(id)
  map.on('styleimagemissing', onMissing)
  return () => { map.off('styleimagemissing', onMissing) }
}
