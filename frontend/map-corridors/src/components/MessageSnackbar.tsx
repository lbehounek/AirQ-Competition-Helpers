import { Alert, Snackbar } from '@mui/material'
import { useI18n } from '../contexts/I18nContext'
import { FINGER_CROSS, TOUCH_PX } from './deviceShape'

/** One message to the user about what has just happened. */
export type AppMessage = {
  severity: 'success' | 'info' | 'warning' | 'error'
  text: string
  /** Stays until it is closed. Errors always do. */
  sticky?: boolean
}

/**
 * The one feedback channel at the bottom of the screen: results of a photo import,
 * hints and failures. At the bottom, as in the editor: at the top it covered the save
 * state, language and help in the bar.
 */
export function MessageSnackbar({ message, isOverSheet = false, onClose }: { message: AppMessage | null; /** The folded photo list is at the bottom, and its line must stay free. */ isOverSheet?: boolean; onClose: () => void }) {
  const { t } = useI18n()
  return (
    <Snackbar
      open={message !== null}
      autoHideDuration={message?.severity === 'error' || message?.sticky ? null : 6000}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={isOverSheet ? { bottom: TOUCH_PX + 16 } : undefined}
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
        </Alert>
      ) : undefined}
    </Snackbar>
  )
}
