/** The font of the names on the map, the same in the pen that measures them. */
export const LABEL_FONT = '700 13px Inter, Roboto, Arial, sans-serif'
/** What the frame and the free room inside it add to the text on both sides together. */
const FRAME = { width: 16, height: 6 }
const LINE_PX = 16

const widths = new Map<string, number>()
let pen: CanvasRenderingContext2D | null | undefined

/** How much room a name takes on the map, in pixels. */
export function labelSize(name: string): { width: number; height: number } {
  let width = widths.get(name)
  if (width === undefined) {
    pen ??= document.createElement('canvas').getContext('2d')
    if (pen) pen.font = LABEL_FONT
    // Without a canvas (tests) about as wide as the font is.
    width = Math.ceil(pen?.measureText(name).width ?? name.length * 8.5)
    widths.set(name, width)
  }
  return { width: width + FRAME.width, height: LINE_PX + FRAME.height }
}
