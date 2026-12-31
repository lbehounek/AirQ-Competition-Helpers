import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Box, ButtonBase } from '@mui/material'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { TOUCH_PX } from '../deviceShape'
import { settledAt, SHARE, stepped, tapped, type SheetHeight } from './sheetHeight'
import type { Sheet } from './useSheet'

/** Less than this is a tap with a finger that did not hold still, in pixels. */
const TAP_PX = 6

interface Props {
  sheet: Pick<Sheet, 'height' | 'setHeight' | 'onPull'>
  /** What a tap does at each height, for the tooltip. */
  titles: Readonly<Record<SheetHeight, string>>
  /** The line that is always in view. */
  children: ReactNode
}

/**
 * The top of the sheet with its summary in one line. It is pulled by a finger, a tap
 * takes it a step up and from the top back down, and so do the arrow keys. The sheet is the
 * parent of this element, the part it lies over comes before it, and the parent of both is
 * the room it moves in.
 */
export function SheetHandle({ sheet: { height, setHeight: onHeight, onPull }, titles, children }: Props) {
  const pull = useRef<{ y: number; px: number; abovePx: number; now: number; isPulled: boolean } | null>(null)
  /** The click that follows a pull is no tap. */
  const wasPulled = useRef(false)

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    wasPulled.current = false
    if (!event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const sheet = event.currentTarget.parentElement!, px = sheet.getBoundingClientRect().height
    pull.current = { y: event.clientY, px, abovePx: sheet.previousElementSibling?.clientHeight ?? 0, now: px, isPulled: false }
  }
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const held = pull.current
    if (!held || (!held.isPulled && Math.abs(event.clientY - held.y) < TAP_PX)) return
    const room = event.currentTarget.parentElement!.parentElement!.clientHeight
    held.isPulled = wasPulled.current = true
    held.now = Math.min(Math.max(held.px + held.y - event.clientY, event.currentTarget.clientHeight), room * SHARE.full)
    onPull({ px: held.now, abovePx: held.abovePx })
  }
  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const held = pull.current, handle = event.currentTarget
    pull.current = null
    if (!held?.isPulled) return
    onPull(null)
    const room = handle.parentElement!.parentElement!.clientHeight
    const summary = height === 'summary' ? held.px : handle.clientHeight
    if (event.type === 'pointerup') onHeight(settledAt(held.now, { summary, half: room * SHARE.half, full: room * SHARE.full }, height))
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    // Used up here, or the map would move with it.
    event.preventDefault()
    event.stopPropagation()
    onHeight(stepped(height, event.key === 'ArrowUp' ? 1 : -1))
  }
  const Icon = height === 'full' ? ExpandMoreIcon : ExpandLessIcon
  return (
    <ButtonBase
      data-testid="sheet-handle" aria-expanded={height !== 'summary'} title={titles[height]}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onKeyDown}
      // A finger that pulled may get no click after it, and the next one is then Enter (detail 0), which counts.
      onClick={(event) => { if (event.detail === 0 || !wasPulled.current) onHeight(tapped(height)) }}
      sx={{
        flexShrink: 0, width: '100%', minHeight: TOUCH_PX + 8, px: 1.5, pt: '12px', pb: '4px', gap: 1, justifyContent: 'space-between', textAlign: 'left', touchAction: 'none', cursor: 'grab', bgcolor: '#fff',
        '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: '-3px' },
        // What says "pull me" on every phone.
        '&::before': { content: '""', position: 'absolute', top: 6, left: '50%', width: 40, height: 4, ml: '-20px', borderRadius: 2, bgcolor: 'grey.400' },
      }}
    >
      <Box component="span" sx={{ minWidth: 0, flex: 1 }}>{children}</Box>
      <Icon aria-hidden sx={{ color: 'text.secondary' }} />
    </ButtonBase>
  )
}
