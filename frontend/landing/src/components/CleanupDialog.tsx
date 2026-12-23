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
 */
export function CleanupDialog({ candidates, onDelete, onDeleted, onClose }: Props) {
  const { t, locale } = useI18n()
  // A snapshot, because the page may refresh its candidates meanwhile: only
  // competitions the user has seen listed here may be deleted.
  const [listed, setListed] = useState(candidates)
  const [current, setCurrent] = useState<{ name: string; position: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const busy = current !== null

  /** Delete everything listed, then close, or keep what could not be deleted. */
  const handleConfirm = async () => {
    setFailed(false)
    const notDeleted = await deleteCandidates(listed, onDelete, (candidate, position) =>
      setCurrent({ name: candidate.competition.name, position }),
    )
    await onDeleted()
    setCurrent(null)
    if (notDeleted.length === 0) {
      onClose()
      return
    }
    setListed(notDeleted)
    setFailed(true)
  }

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString(locale === 'cz' ? 'cs-CZ' : 'en-GB')

  return (
    // Escape and a click outside must not hide a delete that is still running.
    <Dialog
      open
      onClose={() => { if (!busy) onClose() }}
      fullWidth
      maxWidth="sm"
      aria-labelledby="cleanup-dialog-title"
    >
      <DialogTitle id="cleanup-dialog-title">{t('competition.cleanupTitle')}</DialogTitle>
      <DialogContent>
        <DialogContentText>{t('competition.cleanupWarning')}</DialogContentText>
        <List dense>
          {listed.map(({ competition, reason, daysOld }) => (
            <ListItem key={competition.id} divider disableGutters>
              <ListItemText
                primary={competition.name}
                secondary={[
                  reason === 'age'
                    ? t('competition.cleanupReasonAge', { days: daysOld ?? '' })
                    : t('competition.cleanupReasonExcess'),
                  t('competition.cleanupDetail', {
                    // An index entry may predate `lastModified`.
                    date: formatDate(competition.lastModified || competition.createdAt),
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
      </DialogContent>
      <DialogActions>
        {/* Focused first, so a stray Enter cancels instead of deleting. */}
        <Button autoFocus startIcon={<CloseIcon />} onClick={onClose} disabled={busy}>
          {t('competition.cancelDelete')}
        </Button>
        <Button
          color="error"
          variant="contained"
          startIcon={<DeleteForeverIcon />}
          onClick={handleConfirm}
          disabled={busy}
        >
          {t('competition.cleanupConfirm', { count: listed.length })}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
