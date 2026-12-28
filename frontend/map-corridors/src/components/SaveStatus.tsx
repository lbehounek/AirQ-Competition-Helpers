import { Alert, Button, CircularProgress } from '@mui/material'
import { Replay } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'

interface SaveFailedAlertProps {
  /** A save is running right now. */
  saving: boolean
  onRetry: () => void
}

/**
 * Shown as long as the last save has failed. It cannot be dismissed: everything
 * done meanwhile exists only in this window (LMC-N04, STO-N06, UX-10).
 */
export function SaveFailedAlert({ saving, onRetry }: SaveFailedAlertProps) {
  const { t } = useI18n()
  return (
    <Alert
      severity="error"
      // On a phone the button goes below the text; next to it, the text would be
      // squeezed into a narrow column that covers much of the map. The start page
      // does the same with its "Try again" message.
      sx={{
        borderRadius: 0,
        flexWrap: { xs: 'wrap', sm: 'nowrap' },
        '& .MuiAlert-message': { flex: '1 1 0' },
        '& .MuiAlert-action': { flexBasis: { xs: '100%', sm: 'auto' }, justifyContent: 'flex-end' },
      }}
      data-testid="save-failed"
      action={
        <Button
          color="inherit"
          size="small"
          onClick={onRetry}
          disabled={saving}
          startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <Replay />}
          sx={{ whiteSpace: 'nowrap' }}
        >
          {t(saving ? 'save.saving' : 'save.retry')}
        </Button>
      }
    >
      {t('save.failedDetail')}
    </Alert>
  )
}
