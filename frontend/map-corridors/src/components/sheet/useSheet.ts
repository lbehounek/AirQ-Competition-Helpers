import { useLayoutEffect, useRef, useState } from 'react'
import { SHARE, type SheetHeight } from './sheetHeight'

/** How long the sheet takes to its next height, in milliseconds. */
export const SHEET_MS = 180

/** The sheet over the lower part of something, mostly a map, and the styles of the parts it is made of. */
export interface Sheet {
  height: SheetHeight
  setHeight: (height: SheetHeight) => void
  /** Only the line of the handle is up. False also while the sheet is being pulled, so that its content is seen coming. */
  isFolded: boolean
  /** For the handle: the height of the sheet while a finger pulls, with that of the part above before; null when it is let go. */
  onPull: (pulled: { px: number; abovePx: number } | null) => void
  /** The part above, which gives way: all of the room over the line, and half of it under a higher sheet. */
  aboveSx: object
  /** The sheet itself; its first child is the `SheetHandle`. */
  sheetSx: object
  /** What scrolls in it under the handle. */
  contentSx: object
}

/**
 * A sheet with three heights: one line, half and nearly all of the room. The parent of both
 * parts has to be a column (`display: flex`) with `position: relative` and a height of its own,
 * and the sheet comes right after the part above.
 * `isRaised` holds the sheet at half at least while something needs the room, and gives
 * the height back afterwards.
 *
 * The part above changes its size only when the sheet has settled: a map that is
 * drawn anew with every pixel of a pull does not keep up with the finger.
 * `onRoom` is called at once when it has changed, before a finger can reach it: a map takes taps
 * only where it has drawn itself, and left alone it notices its new size with the next picture at
 * the earliest. On a busy phone a tap just after the sheet was folded was lost (2027-01-01).
 */
export function useSheet({ isRaised = false, onRoom }: { isRaised?: boolean; onRoom?: () => void } = {}): Sheet {
  const [chosen, setHeight] = useState<SheetHeight>('summary')
  const [pulled, setPulled] = useState<{ px: number; abovePx: number } | null>(null)
  const height = isRaised && chosen === 'summary' ? 'half' : chosen
  const isFolded = height === 'summary' && !pulled
  const share = SHARE[height === 'full' ? 'full' : 'half']
  const above = pulled ? `0 0 ${pulled.abovePx}px` : isFolded ? '1 1 0' : `0 0 ${(1 - SHARE.half) * 100}%`
  const tell = useRef(onRoom)
  useLayoutEffect(() => { tell.current = onRoom })
  useLayoutEffect(() => { tell.current?.() }, [above])
  return {
    height, setHeight, isFolded, onPull: setPulled,
    aboveSx: { flex: above },
    sheetSx: {
      display: 'flex', flexDirection: 'column', flex: '0 0 auto', boxShadow: 8, borderRadius: '12px 12px 0 0', overflow: 'hidden', bgcolor: '#fff',
      ...(isFolded ? { position: 'relative' } : { position: 'absolute', left: 0, right: 0, bottom: 0, height: pulled ? pulled.px : `${share * 100}%` }),
      ...(!pulled && { transition: `height ${SHEET_MS}ms`, '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }),
    },
    contentSx: { position: 'relative', flex: isFolded ? '0 0 auto' : '1 1 0', minHeight: 0, overflowY: 'auto', overflowX: 'hidden' },
  }
}
