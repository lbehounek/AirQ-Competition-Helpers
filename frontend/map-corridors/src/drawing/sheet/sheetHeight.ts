/** How much of the list is up over the map of a phone: one line, half of the room, or nearly all of it. */
export type SheetHeight = 'summary' | 'half' | 'full'
const HEIGHTS: readonly SheetHeight[] = ['summary', 'half', 'full']

/** What part of the room under the tools the sheet takes; the line is as high as what it says. */
export const SHARE = { half: 0.5, full: 0.92 } as const

/** A step up or down; the same height at either end. */
export const stepped = (height: SheetHeight, by: 1 | -1): SheetHeight => HEIGHTS[Math.min(Math.max(HEIGHTS.indexOf(height) + by, 0), HEIGHTS.length - 1)]

/** Where a tap leads: up step by step, and from the top back to the line. */
export const tapped = (height: SheetHeight): SheetHeight => (height === 'full' ? 'summary' : stepped(height, 1))

/** A pull this long means the next height even when it ends nearer to where it began, in pixels. */
const MEANT_PX = 40

/** Where a sheet let go at `px` settles. `sizes` are the three heights in pixels. */
export function settledAt(px: number, sizes: Readonly<Record<SheetHeight, number>>, from: SheetHeight): SheetHeight {
  const nearest = HEIGHTS.reduce((best, one) => (Math.abs(sizes[one] - px) < Math.abs(sizes[best] - px) ? one : best))
  const pulled = px - sizes[from]
  return nearest === from && Math.abs(pulled) > MEANT_PX ? stepped(from, pulled > 0 ? 1 : -1) : nearest
}
