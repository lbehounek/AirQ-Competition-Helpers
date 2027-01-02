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
  /** A button of its own at the beginning of the line. Beside the handle, because no button may be inside another. */
  lead?: ReactNode
  /** Something lies over the line, so the keyboard must not reach it. Never by an element around it: its parent has to be the sheet. */
  isCovered?: boolean
}

/**
 * The top of the sheet with its summary in one line. It is pulled by a finger, a tap
 * takes it a step up and from the top back down, and so do the arrow keys. The sheet is the
 * parent of this line, the part it lies over comes before it, and the parent of both is
 * the room it moves in.
 */
export function SheetHandle({ sheet: { height, setHeight: onHeight, onPull }, titles, children, lead, isCovered = false }: Props) {
  const line = useRef<HTMLDivElement>(null)
  const sheetOf = () => line.current!.parentElement!
  const pull = useRef<{ y: number; px: number; abovePx: number; now: number; isPulled: boolean } | null>(null)
  /** The click that follows a pull is no tap. */
  const wasPulled = useRef(false)

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    wasPulled.current = false
    if (!event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const sheet = sheetOf(), px = sheet.getBoundingClientRect().height
    pull.current = { y: event.clientY, px, abovePx: sheet.previousElementSibling?.clientHeight ?? 0, now: px, isPulled: false }
  }
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const held = pull.current
    if (!held || (!held.isPulled && Math.abs(event.clientY - held.y) < TAP_PX)) return
    const room = sheetOf().parentElement!.clientHeight
    held.isPulled = wasPulled.current = true
    held.now = Math.min(Math.max(held.px + held.y - event.clientY, event.currentTarget.clientHeight), room * SHARE.full)
    onPull({ px: held.now, abovePx: held.abovePx })
  }
  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const held = pull.current, handle = event.currentTarget
    pull.current = null
    if (!held?.isPulled) return
    onPull(null)
    const room = sheetOf().parentElement!.clientHeight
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
    <Box ref={line} inert={isCovered} sx={{
      flexShrink: 0, position: 'relative', display: 'flex', alignItems: 'stretch', bgcolor: '#fff',
      // What says "pull me" on every phone.
      '&::before': { content: '""', position: 'absolute', zIndex: 1, top: 6, left: '50%', width: 40, height: 4, ml: '-20px', borderRadius: 2, bgcolor: 'grey.400', pointerEvents: 'none' },
    }}>
      {lead && <Box sx={{ flex: '0 1 auto', maxWidth: '56%', minWidth: 0, display: 'flex', alignItems: 'center', pl: 1, pt: '12px', pb: '4px' }}>{lead}</Box>}
      <ButtonBase
        data-testid="sheet-handle" aria-expanded={height !== 'summary'} title={titles[height]}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onKeyDown}
        // A finger that pulled may get no click after it, and the next one is then Enter (detail 0), which counts.
        onClick={(event) => { if (event.detail === 0 || !wasPulled.current) onHeight(tapped(height)) }}
        sx={{
          flex: '1 1 0', minWidth: 0, minHeight: TOUCH_PX + 8, px: lead ? 1 : 1.5, pt: '12px', pb: '4px', gap: lead ? 0.5 : 1, justifyContent: 'space-between', textAlign: 'left', touchAction: 'none', cursor: 'grab',
          '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: '-3px' },
        }}
      >
        <Box component="span" sx={{ minWidth: 0, flex: 1 }}>{children}</Box>
        <Icon aria-hidden sx={{ color: 'text.secondary' }} />
      </ButtonBase>
    </Box>
  )
}
