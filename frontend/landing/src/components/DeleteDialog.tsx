import { useState } from 'react'
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  name: string
  /** Deletes and reports a failure itself; the dialog closes either way. */
  onConfirm: () => Promise<void>
  onClose: () => void
}

/** Asks before one competition is deleted. Mount it to open it. */
export function DeleteDialog({ name, onConfirm, onClose }: Props) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const close = () => { if (!busy) onClose() }
  const confirm = async () => {
    setBusy(true)
    await onConfirm()
    onClose()
  }
  return (
    <Dialog open onClose={close} maxWidth="xs" fullWidth aria-labelledby="delete-title">
      <DialogTitle id="delete-title">{t('competition.deleteTitle')}</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ overflowWrap: 'anywhere' }}>{t('competition.deleteConfirmText', { name })}</DialogContentText>
      </DialogContent>
      <DialogActions>
        {/* Focused first, so a stray Enter cancels instead of deleting. */}
        <Button autoFocus startIcon={<CloseIcon />} onClick={close} disabled={busy}>{t('competition.cancelDelete')}</Button>
        <Button color="error" variant="contained" onClick={confirm} disabled={busy} startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <DeleteIcon />}>
          {t(busy ? 'competition.deleting' : 'competition.confirmDelete')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
