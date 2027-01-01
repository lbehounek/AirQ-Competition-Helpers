import { ALL_GROUPS, GROUPS, type AirspaceGroup } from './groups'

/** Side of one tile of a pattern, in pixels of the screen. */
const SIZE = 16

/** What is drawn into the tile. Each group has another shape, because colour alone does not reach everyone. */
const DRAWINGS: Record<AirspaceGroup, (pen: CanvasRenderingContext2D) => void> = {
  // Lines run past the edges, so that they join those of the next tile without a gap.
  forbidden: (pen) => { line(pen, -2, 18, 18, -2); line(pen, -2, 2, 2, -2); line(pen, 14, 18, 18, 14) },
  controlled: (pen) => { dot(pen, 4, 4); dot(pen, 12, 12) },
  temporary: (pen) => { line(pen, 1, 4, 8, 4); line(pen, 9, 12, 16, 12) },
  airfield: (pen) => { line(pen, 8, 4, 8, 12); line(pen, 4, 8, 12, 8) },
  sport: (pen) => { line(pen, 2, 9, 5, 6); line(pen, 5, 6, 8, 9); line(pen, 10, 15, 13, 12); line(pen, 13, 12, 16, 15) },
}

function line(pen: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  pen.beginPath()
  pen.moveTo(x1, y1)
  pen.lineTo(x2, y2)
  pen.stroke()
}

function dot(pen: CanvasRenderingContext2D, x: number, y: number) {
  pen.beginPath()
  pen.arc(x, y, 1.4, 0, 2 * Math.PI)
  pen.fill()
}

/** The name of a pattern among the images of the map. */
export const patternOf = (group: AirspaceGroup) => `airspace-${group}`

/**
 * A canvas of this side in pixels, for a picture that is read back at once. Without the hint
 * it lives in the graphics card, and reading it waited there until the map was drawn: the
 * page stood still for 2.4 s on the first area a course crossed (2027-01-01).
 */
function penOf(side: number) {
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side })
  return { canvas, pen: canvas.getContext('2d', { willReadFrequently: true }) }
}

/** One tile of a pattern as an image, null when the browser gives no canvas (tests). */
function drawPattern(group: AirspaceGroup, scale: number): ImageData | null {
  const { canvas, pen } = penOf(SIZE * scale)
  if (!pen) return null
  pen.scale(scale, scale)
  pen.strokeStyle = pen.fillStyle = GROUPS[group].color
  pen.lineWidth = 1.3
  DRAWINGS[group](pen)
  return pen.getImageData(0, 0, canvas.width, canvas.height)
}

/** What a map has to offer for the patterns; both libraries do. */
interface ImageMap {
  hasImage: (id: string) => boolean
  addImage: (id: string, image: ImageData, options: { pixelRatio: number }) => unknown
  /** How MapLibre asks. It has the event below, too, but only for an image that nobody gave. */
  setMissingStyleImageResolver?: (give: ((id: string) => void) | null) => unknown
  /** How Mapbox GL asks. */
  on: (event: 'styleimagemissing', listener: (event: { id: string }) => void) => unknown
  off: (event: 'styleimagemissing', listener: (event: { id: string }) => void) => unknown
}

/**
 * Give a map the patterns when it asks for them. It asks again after every change of the
 * base map, which throws all images away. Returns a function that stops it.
 */
export function offerPatterns(map: ImageMap): () => void {
  const scale = 2
  const give = (id: string) => {
    const group = ALL_GROUPS.find((one) => patternOf(one) === id)
    const image = group && !map.hasImage(id) ? drawPattern(group, scale) : null
    if (image) map.addImage(id, image, { pixelRatio: scale })
  }
  if (map.setMissingStyleImageResolver) {
    map.setMissingStyleImageResolver(give)
    return () => { map.setMissingStyleImageResolver?.(null) }
  }
  const onMissing = ({ id }: { id: string }) => give(id)
  map.on('styleimagemissing', onMissing)
  return () => { map.off('styleimagemissing', onMissing) }
}

const swatches = new Map<AirspaceGroup, string>()

/** The same pattern as a CSS background, for the picker, which is the legend of the map. */
export function swatchOf(group: AirspaceGroup): string {
  let swatch = swatches.get(group)
  if (swatch === undefined) {
    const { canvas, pen } = penOf(SIZE), image = drawPattern(group, 1)
    if (image && pen) pen.putImageData(image, 0, 0)
    swatch = image ? `url(${canvas.toDataURL()})` : 'none'
    swatches.set(group, swatch)
  }
  return swatch
}
