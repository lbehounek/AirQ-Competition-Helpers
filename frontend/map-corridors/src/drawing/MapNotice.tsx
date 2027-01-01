import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react'
import { Alert, Box } from '@mui/material'
import { NoticeStack } from '../components/NoticeStack'
import { createNoticeBoard, type Notice, type NoticeBoard } from '../components/notices'
import { useIsLow } from '../components/useIsLow'
import { ABOVE_CREDITS_PX, FINGER_BUTTONS, FINGER_PX, SMALL_MAP, TOUCH } from './layout'

/** For a map whose notices are all known where it is drawn. */
const NOBODY = createNoticeBoard()

/** A map this low shows its notices in one line; two whole ones would cover all of it. */
const LOW_MAP_PX = 420

/** The top of a map has the airspace button in its left corner. The notices go beside it, on a narrow phone under it. */
const BY_THE_BUTTON = {
  top: 56, maxHeight: 'calc(100% - 96px)',
  // The button is an icon up to 600 px, then it has its name, too.
  '@media (min-width: 480px)': { top: 10, left: 60, maxHeight: 'calc(100% - 50px)' },
  '@media (min-width: 600px)': { left: 200 },
} as const
/**
 * From 900 px the button is out of the way of whole notices, which are narrow and in the
 * middle. A folded one is as wide as the map, and the button hid its first words (2026-12-31).
 */
const IN_THE_MIDDLE = { '@media (min-width: 900px)': { left: 8 } } as const

/**
 * All the notices of a map in one stack over it, so that they never cover one another: at its
 * bottom above the credits, or at its top, where the bottom belongs to something else.
 * `board` brings those of parts that lie deep inside the map. `last` is the lowest of them and is
 * never folded: it speaks of what was done a moment ago.
 */
export function MapNotices({ place = 'bottom', notices, board = NOBODY, last }: { place?: 'bottom' | 'top'; notices: readonly Notice[]; board?: NoticeBoard; last?: ReactNode }) {
  const [box, isLow] = useIsLow(LOW_MAP_PX)
  const posted = useSyncExternalStore(board.subscribe, board.get)
  return (
    <Box ref={box} sx={{
      // The handle of a selected point would otherwise lie over the button of what was just done.
      position: 'absolute', left: 8, right: 8, zIndex: last ? 4 : 2, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.75,
      ...(place === 'top' ? { ...BY_THE_BUTTON, ...(!isLow && IN_THE_MIDDLE) } : {
        bottom: 44, maxHeight: 'calc(100% - 52px)',
        // The zoom for a finger is a column that reaches down to the notices of a low map.
        [TOUCH]: { bottom: ABOVE_CREDITS_PX + FINGER_PX + 8, maxHeight: 'calc(100% - 100px)', ...(isLow && { left: FINGER_PX + 16 }) },
        [SMALL_MAP]: { [TOUCH]: { bottom: FINGER_PX + 12, maxHeight: 'calc(100% - 60px)' } },
      }),
      // Only the notices themselves catch clicks; between them it is still the map.
      pointerEvents: 'none', '& > *': { pointerEvents: 'auto' },
    }}>
      <NoticeStack notices={[...posted, ...notices]} isLow={isLow} />
      {last}
    </Box>
  )
}

/** One notice on a map, small enough for a phone. With `onClose` it can be closed, otherwise it lasts. */
export function MapNotice({ severity, icon, action, onClose, children }: { severity: 'info' | 'warning' | 'error'; icon?: ReactElement; action?: ReactNode; onClose?: () => void; children: ReactNode }) {
  return (
    <Alert
      severity={severity} icon={icon} onClose={onClose}
      sx={{ ...FINGER_BUTTONS, py: 0, px: 1, maxWidth: 460, boxShadow: 2, alignItems: 'center', '& .MuiAlert-icon': { mr: 1, py: 0.5 }, '& .MuiAlert-message': { py: 0.5, fontSize: 13, lineHeight: 1.35 }, '& .MuiAlert-action': { pt: 0, pl: 1, mr: 0 } }}
    >
      {children}{action && <Box sx={{ mt: 0.25 }}>{action}</Box>}
    </Alert>
  )
}
