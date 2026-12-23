import { useState } from 'react'
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  Typography,
} from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import DeleteForeverIcon from '@mui/icons-material/DeleteForever'
import { deleteCandidates, type CleanupCandidate } from '@airq/competitions'
import { countBucket, track } from '@airq/shared-usage'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  /** What to offer. Read once, on mount: see `listed`. */
  candidates: CleanupCandidate[]
  /** Deletes one competition; rejects if it could not be deleted. */
  onDelete: (candidate: CleanupCandidate) => Promise<void>
  /** Called after every run, so the page behind shows what is really left. */
  onDeleted: () => Promise<void>
  onClose: () => void
}

/**
 * Names every competition a clean-up will delete and asks before doing it.
 * Mount it to open it. Shows the running delete, and on a partial failure
 * stays open with just the competitions that are left, ready for a retry.
 * Those spared because they were opened or changed meanwhile are named, but not
 * offered again: against the same old list they would be refused every time.
 */
export function CleanupDialog({ candidates, onDelete, onDeleted, onClose }: Props) {
  const { t, locale } = useI18n()
  // A snapshot, because the page may refresh its candidates meanwhile: only
  // competitions the user has seen listed here may be deleted.
  const [listed, setListed] = useState(candidates)
  const [current, setCurrent] = useState<{ name: string; position: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const [spared, setSpared] = useState<CleanupCandidate[]>([])
  const busy = current !== null
  // Nothing left to confirm; the dialog is open only to say what was spared.
  const finished = listed.length === 0

  /** Delete everything listed, then close, or say what is left and why. */
  const handleConfirm = async () => {
    setFailed(false)
    setSpared([])
    const outcome = await deleteCandidates(listed, onDelete, (candidate, position) =>
      setCurrent({ name: candidate.competition.name, position }),
    )
    track('cleanup_confirmed', {
      count: countBucket(listed.length),
      result: outcome.failed.length + outcome.spared.length === 0 ? 'ok' : 'partial',
    })
    await onDeleted()
    setCurrent(null)
    if (outcome.failed.length === 0 && outcome.spared.length === 0) {
      onClose()
      return
    }
    setListed(outcome.failed)
    setFailed(outcome.failed.length > 0)
    setSpared(outcome.spared)
  }

  /**
   * Close on the user's request; blocked while a delete is running. Closing
   * after a delete only acknowledges its result, so it is no cancellation.
   */
  const handleClose = () => {
    if (busy) return
    if (!finished && !failed) track('cleanup_cancelled', { at: 'dialog' })
    onClose()
  }

  const formatDate = (epochMs: number) =>
    new Date(epochMs).toLocaleDateString(locale === 'cz' ? 'cs-CZ' : 'en-GB')

  return (
    // Escape and a click outside must not hide a delete that is still running.
    <Dialog
      open
      onClose={handleClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="cleanup-dialog-title"
    >
      <DialogTitle id="cleanup-dialog-title">
        {t(finished ? 'competition.cleanupDone' : 'competition.cleanupTitle')}
      </DialogTitle>
      <DialogContent>
        {!finished && <DialogContentText>{t('competition.cleanupWarning')}</DialogContentText>}
        <List dense>
          {listed.map(({ competition, changedAt, reason, daysOld }) => (
            <ListItem key={competition.id} divider disableGutters>
              <ListItemText
                primary={competition.name}
                secondary={[
                  reason === 'age'
                    ? t('competition.cleanupReasonAge', { days: daysOld ?? '' })
                    : t('competition.cleanupReasonExcess'),
                  t('competition.cleanupDetail', {
                    date: formatDate(changedAt),
                    photos: competition.photoCount,
                  }),
                ].join(' · ')}
                slotProps={{ primary: { sx: { fontWeight: 600, overflowWrap: 'anywhere' } } }}
              />
            </ListItem>
          ))}
        </List>
        {current && (
          <>
            <Typography role="status" sx={{ mb: 1, overflowWrap: 'anywhere' }}>
              {t('competition.cleanupProgress', {
                current: current.position,
                total: listed.length,
                name: current.name,
              })}
            </Typography>
            <LinearProgress />
          </>
        )}
        {failed && (
          <Alert severity="error" sx={{ overflowWrap: 'anywhere' }}>
            {t('competition.cleanupPartial', {
              names: listed.map((c) => c.competition.name).join(', '),
            })}
          </Alert>
        )}
        {spared.length > 0 && (
          <Alert severity="warning" sx={{ mt: failed ? 1 : 0, overflowWrap: 'anywhere' }}>
            {t('competition.cleanupSpared', {
              names: spared.map((c) => c.competition.name).join(', '),
            })}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        {/* Focused first, so a stray Enter cancels instead of deleting. */}
        <Button autoFocus startIcon={<CloseIcon />} onClick={handleClose} disabled={busy}>
          {t(finished ? 'competition.cleanupClose' : 'competition.cancelDelete')}
        </Button>
        {!finished && (
          <Button
            color="error"
            variant="contained"
            startIcon={<DeleteForeverIcon />}
            onClick={handleConfirm}
            disabled={busy}
          >
            {t('competition.cleanupConfirm', { count: listed.length })}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}
