import { useState } from 'react'
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'
import { ArrowBack, Home, NoteAdd, Replay } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import type { SessionLoadError } from '../hooks/useCorridorSessionOPFS'

interface Props {
  error: SessionLoadError
  /** A retry is running. */
  loading: boolean
  onRetry: () => void
  /** Copy the damaged file aside and start with an empty map. */
  onStartEmpty: () => void
  /** Absent when there is no menu to go back to. */
  onHome?: () => void
}

/**
 * Blocks the map while the stored session cannot be opened (STO-01, LMC-07).
 *
 * It has no close button on purpose. An empty map would look like lost work, and
 * anything placed on it could not be stored. Starting over is offered only for a
 * file that was read and is damaged: a file that could not be read may be
 * perfectly fine, and no copy of it could be made.
 */
export function SessionLoadErrorDialog({ error, loading, onRetry, onStartEmpty, onHome }: Props) {
  const { t } = useI18n()
  const [confirming, setConfirming] = useState(false)
  const damaged = error.kind === 'damaged'
  const spinner = <CircularProgress size={16} color="inherit" />

  if (damaged && confirming) {
    return (
      <Dialog open maxWidth="sm" fullWidth>
        <DialogTitle>{t('load.startEmpty.title')}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t('load.startEmpty.body')}</DialogContentText>
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
          <Button onClick={() => setConfirming(false)} disabled={loading} startIcon={<ArrowBack />}>
            {t('load.startEmpty.cancel')}
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={loading}
            startIcon={loading ? spinner : <NoteAdd />}
            onClick={() => {
              setConfirming(false)
              onStartEmpty()
            }}
          >
            {t('load.startEmpty.confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    )
  }

  // Nothing to retry: the only way on is the list of competitions.
  if (error.kind === 'deleted') {
    return (
      <Dialog open maxWidth="sm" fullWidth>
        <DialogTitle>{t('load.deleted.title')}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t('load.deleted.body')}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" onClick={onHome} startIcon={<Home />}>{t('app.backToMenu')}</Button>
        </DialogActions>
      </Dialog>
    )
  }

  const body = !damaged ? 'load.unavailable.body' : error.copyFailed ? 'load.damaged.copyFailed' : 'load.damaged.body'
  return (
    <Dialog open maxWidth="sm" fullWidth>
      <DialogTitle>{t(damaged ? 'load.damaged.title' : 'load.unavailable.title')}</DialogTitle>
      <DialogContent>
        <DialogContentText>{t(body)}</DialogContentText>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        {onHome && (
          <Button onClick={onHome} disabled={loading} startIcon={<Home />}>{t('app.backToMenu')}</Button>
        )}
        {damaged && (
          <Button color="error" onClick={() => setConfirming(true)} disabled={loading} startIcon={<NoteAdd />}>
            {t('load.startEmpty.action')}
          </Button>
        )}
        <Button
          variant="contained"
          onClick={onRetry}
          disabled={loading}
          startIcon={loading ? spinner : <Replay />}
        >
          {t(loading ? 'load.loading' : 'load.retry')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
