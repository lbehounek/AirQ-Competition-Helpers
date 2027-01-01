import type { ReactElement } from 'react'
import { Alert, Button, Snackbar } from '@mui/material'
import { useI18n } from '../contexts/I18nContext'
import { FINGER_CROSS, TOUCH, TOUCH_PX } from './deviceShape'

/** One message to the user about what has just happened. */
export type AppMessage = {
  severity: 'success' | 'info' | 'warning' | 'error'
  text: string
  /** Stays until it is closed. Errors always do. */
  sticky?: boolean
  /** What can be done about it. Using it closes the message. */
  action?: { text: string; icon: ReactElement; onClick: () => void }
}

/** What the message lies over: the map, the map with the folded photo list under it, or the drawing of the course, which has edges of its own. */
export type MessagePlace = 'map' | 'mapWithSheet' | 'drawing'

/** The line of the folded photo list, which must stay free. */
const LINE_PX = TOUCH_PX + 16
/**
 * Above the logo and the credits of the map, which must never be covered: an error stays until it
 * is closed. On a phone the credits have up to three lines until they fold.
 */
const aboveCredits = (line: number) => ({ xs: line + 72, sm: line + 44 })
const BOTTOM = { map: aboveCredits(0), mapWithSheet: aboveCredits(LINE_PX), drawing: undefined } as const

/**
 * The one feedback channel at the bottom of the screen: results of a photo import,
 * hints and failures. At the bottom, as in the editor: at the top it covered the save
 * state, language and help in the bar.
 */
export function MessageSnackbar({ message, place, onClose }: { message: AppMessage | null; place: MessagePlace; onClose: () => void }) {
  const { t } = useI18n()
  return (
    <Snackbar
      open={message !== null}
      autoHideDuration={message?.severity === 'error' || message?.sticky ? null : 6000}
      // A click elsewhere is no answer to a message: it took an error away before it was read
      // (2027-01-01). The cross, Escape and, for those that do not stay, the time close it.
      onClose={(_event, reason) => { if (reason !== 'clickaway') onClose() }}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={{ bottom: BOTTOM[place] }}
    >
      {message ? (
        <Alert
          severity={message.severity}
          onClose={onClose}
          closeText={t('photo.preview.close')}
          // Long file names have no spaces to break at, long lists need to scroll.
          sx={{
            width: '100%', maxWidth: 560, overflowWrap: 'anywhere', '& .MuiAlert-message': { minWidth: 0, maxHeight: '45vh', overflowY: 'auto' },
            ...FINGER_CROSS,
          }}
        >
          {message.text}
          {message.action && (
            <Button
              size="small" color="inherit" startIcon={message.action.icon}
              onClick={() => { onClose(); message.action!.onClick() }}
              sx={{ ml: 1, my: -0.5, whiteSpace: 'nowrap', [TOUCH]: { minHeight: TOUCH_PX } }}
            >
              {message.action.text}
            </Button>
          )}
        </Alert>
      ) : undefined}
    </Snackbar>
  )
}
