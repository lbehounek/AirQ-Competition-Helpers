import { useEffect, useRef, useState } from 'react'
import type { CompetitionMetadata } from '@airq/competitions'
import type { DeletionWait, TabApp } from '@airq/shared-storage'
import { shellText } from '@airq/shared-shell'
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import { competitionDetail } from '../competitionDetail'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  competition: CompetitionMetadata
  /** Asks which apps have it open in another tab. */
  openElsewhere: (id: string) => Promise<TabApp[]>
  /**
   * Deletes and reports a failure itself; the dialog closes either way. By `wait` it says
   * that another tab is still saving, and hears what the user has decided meanwhile.
   */
  onConfirm: (wait: DeletionWait) => Promise<void>
  onClose: () => void
}

/** Asks before one competition is deleted. Mount it to open it. */
export function DeleteDialog({ competition, openElsewhere, onConfirm, onClose }: Props) {
  const { t, locale } = useI18n()
  const [busy, setBusy] = useState(false)
  /** What the confirmed deletion waits for; null when it runs, or has not started. */
  const [waitingFor, setWaitingFor] = useState<'saving' | 'slow' | null>(null)
  /** The user's way out of that wait. Not a state: a click must not see an older one. */
  const decision = useRef<{ force: AbortController; cancel: AbortController } | null>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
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
  // The confirming button had the focus and is disabled now. The safe answer gets it, so
  // that a stray Enter does not cut the other tab off. Without scrolling to it: the
  // reason for waiting is above.
  const isWaiting = waitingFor !== null
  useEffect(() => { if (isWaiting) cancelButton.current?.focus({ preventScroll: true }) }, [isWaiting])

  /** Close the question, or give up a deletion that has not begun yet. */
  const close = () => {
    if (!busy) onClose()
    else decision.current?.cancel.abort()
  }
  const confirm = async () => {
    const [force, cancel] = [new AbortController(), new AbortController()]
    setBusy(true)
    await onConfirm({
      force: force.signal,
      cancel: cancel.signal,
      report: (progress) => {
        // Only while it waits: once files are being deleted, a cancel would be a lie.
        decision.current = progress && { force, cancel }
        setWaitingFor(progress)
      },
    })
    onClose()
  }
  /** Delete although the other tab has not finished. */
  const deleteAnyway = () => {
    decision.current?.force.abort()
    decision.current = null
    setWaitingFor(null)
  }
  return (
    <Dialog
      open
      onClose={close}
      maxWidth="xs"
      fullWidth
      aria-labelledby="delete-title"
      // Scrolls as a whole, as `Frame` of the project file does: on a phone held sideways
      // the button that spoils the file must not be in sight without the sentence saying so.
      sx={waitingFor === 'slow' ? { '& .MuiDialog-paper': { display: 'block' } } : undefined}
    >
      <DialogTitle id="delete-title">{t('competition.deleteTitle')}</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ overflowWrap: 'anywhere' }}>{t('competition.deleteConfirmText', { name: competition.name })}</DialogContentText>
        {/* The name alone may belong to several competitions. */}
        <DialogContentText variant="body2" sx={{ mt: 1, fontWeight: 600 }}>{competitionDetail(t, locale, competition)}</DialogContentText>
        {waitingFor && (
          <Alert
            role="status"
            severity={waitingFor === 'slow' ? 'warning' : 'info'}
            icon={<CircularProgress size={20} color="inherit" />}
            sx={{ mt: 2 }}
          >
            {t(waitingFor === 'slow' ? 'competition.deleteStillSaving' : 'competition.deleteWaiting')}
          </Alert>
        )}
        {!waitingFor && openIn.length > 0 && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            {t('competition.deleteOpenElsewhere', { apps: openIn.map((app) => shellText(locale, app)).join(', ') })}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        {/* Focused first, so a stray Enter cancels instead of deleting. */}
        <Button ref={cancelButton} autoFocus startIcon={<CloseIcon />} onClick={close} disabled={busy && !waitingFor}>{t('competition.cancelDelete')}</Button>
        {waitingFor === 'slow' ? (
          <Button key="anyway" color="error" variant="contained" onClick={deleteAnyway} startIcon={<DeleteIcon />}>
            {t('competition.deleteAnyway')}
          </Button>
        ) : (
          <Button key="delete" color="error" variant="contained" onClick={confirm} disabled={busy} startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <DeleteIcon />}>
            {t(waitingFor ? 'competition.deleteWaitingShort' : busy ? 'competition.deleting' : 'competition.confirmDelete')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}
