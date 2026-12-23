import { Alert, Box, Button, CircularProgress } from '@mui/material'
import { CheckCircle, ErrorOutlined, Replay } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import type { SaveStatus } from '../hooks/useCorridorSessionOPFS'

/**
 * State of the session write queue, for the blue header. Takes no space before
 * the first save, when there is nothing to say.
 */
export function SaveStatusIndicator({ status }: { status: SaveStatus }) {
  const { t } = useI18n()
  if (status === 'idle') return null
  const icon = {
    saving: <CircularProgress size={14} color="inherit" />,
    saved: <CheckCircle sx={{ fontSize: 16 }} />,
    failed: <ErrorOutlined sx={{ fontSize: 16 }} />,
  }[status]
  return (
    <Box
      data-testid="save-status"
      title={t(`save.${status}`)}
      // The minimum width keeps the header from jumping: the text changes with
      // every edit. A phone has room for the icon only.
      sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: { xs: 0, sm: 90 }, fontSize: 13, whiteSpace: 'nowrap' }}
    >
      {icon}
      <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>{t(`save.${status}`)}</Box>
    </Box>
  )
}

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
