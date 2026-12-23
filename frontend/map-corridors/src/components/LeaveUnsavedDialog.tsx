import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'
import { ArrowBack, ExitToApp, Replay } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  saving: boolean
  onStay: () => void
  onRetry: () => void
  onLeave: () => void
}

/**
 * Asked when saving failed on the way out to the menu or the editor. Leaving is
 * still possible, because a full disk must not trap the user in the map.
 */
export function LeaveUnsavedDialog({ saving, onStay, onRetry, onLeave }: Props) {
  const { t } = useI18n()
  return (
    <Dialog open onClose={saving ? undefined : onStay} maxWidth="sm" fullWidth>
      <DialogTitle>{t('leave.title')}</DialogTitle>
      <DialogContent>
        <DialogContentText>{t('leave.body')}</DialogContentText>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button color="error" onClick={onLeave} disabled={saving} startIcon={<ExitToApp />}>{t('leave.anyway')}</Button>
        <Button onClick={onStay} disabled={saving} startIcon={<ArrowBack />}>{t('leave.stay')}</Button>
        <Button
          variant="contained"
          onClick={onRetry}
          disabled={saving}
          startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <Replay />}
        >
          {t(saving ? 'save.saving' : 'save.retry')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
