import { useEffect, useState } from 'react'
import type { CompetitionMetadata } from '@airq/competitions'
import type { TabApp } from '@airq/shared-storage'
import { shellText } from '@airq/shared-shell'
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import { competitionDetail } from '../competitionDetail'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  competition: CompetitionMetadata
  /** Its number of photos was read from disk, not only from the list. */
  photosRead: boolean
  /** Asks which apps have it open in another tab. */
  openElsewhere: (id: string) => Promise<TabApp[]>
  /** Deletes and reports a failure itself; the dialog closes either way. */
  onConfirm: () => Promise<void>
  onClose: () => void
}

/** Asks before one competition is deleted. Mount it to open it. */
export function DeleteDialog({ competition, photosRead, openElsewhere, onConfirm, onClose }: Props) {
  const { t, locale } = useI18n()
  const [busy, setBusy] = useState(false)
  const [openIn, setOpenIn] = useState<TabApp[]>([])
  const { id } = competition
  useEffect(() => {
    let closed = false
    openElsewhere(id)
      .then((apps) => { if (!closed) setOpenIn(apps) })
      // Only a warning is lost: the deletion closes the other tab anyway.
      .catch((e: unknown) => console.warn('Could not tell whether the competition is open elsewhere:', e))
    return () => { closed = true }
  }, [id, openElsewhere])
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
        <DialogContentText sx={{ overflowWrap: 'anywhere' }}>{t('competition.deleteConfirmText', { name: competition.name })}</DialogContentText>
        {/* The name alone may belong to several competitions. */}
        <DialogContentText variant="body2" sx={{ mt: 1, fontWeight: 600 }}>{competitionDetail(t, locale, competition, photosRead)}</DialogContentText>
        {openIn.length > 0 && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            {t('competition.deleteOpenElsewhere', { apps: openIn.map((app) => shellText(locale, app)).join(', ') })}
          </Alert>
        )}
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
