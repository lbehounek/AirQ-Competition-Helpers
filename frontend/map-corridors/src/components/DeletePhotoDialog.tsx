import { useEffect, useState } from 'react'
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'
import { Delete, Undo } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import type { EditorHoldingAnswer } from '../session/editorHolding'

/** What deleting means for Photo Editor; nothing to say when the photo is not there. */
const EDITOR_TEXT: Partial<Record<EditorHoldingAnswer, string>> = {
  sheet: 'photo.deleteConfirm.onSheet',
  candidates: 'photo.deleteConfirm.inCandidates',
  aside: 'photo.deleteConfirm.putAside',
  removed: 'photo.deleteConfirm.removedInEditor',
  unknown: 'photo.deleteConfirm.editorUnknown',
}

interface DeletePhotoDialogProps {
  photoId: string
  /** The name shown in the list. */
  name: string
  /** Must not reject, see `readEditorHolding`. */
  findInEditor: (photoId: string) => Promise<EditorHoldingAnswer>
  onCancel: () => void
  onDelete: () => void
}

/**
 * Asks before a photo is deleted, and says what happens with it in Photo Editor: on a
 * sheet it stays, but without a letter from the map (STO-12, LPH-06, 2026-12-29).
 * Deleting waits for that answer, which is a read of one local file.
 *
 * Mount it per question; it asks the editor once.
 */
export function DeletePhotoDialog({ photoId, name, findInEditor, onCancel, onDelete }: DeletePhotoDialogProps) {
  const { t } = useI18n()
  const [answer, setAnswer] = useState<EditorHoldingAnswer | null>(null)
  useEffect(() => {
    let cancelled = false
    void findInEditor(photoId).then(found => { if (!cancelled) setAnswer(found) })
    return () => { cancelled = true }
  }, [findInEditor, photoId])

  const editorText = answer && EDITOR_TEXT[answer]
  return (
    <Dialog open onClose={onCancel} maxWidth="xs" fullWidth aria-labelledby="delete-photo-title" aria-describedby="delete-photo-body">
      <DialogTitle id="delete-photo-title">{t('photo.deleteConfirm.title')}</DialogTitle>
      <DialogContent>
        <DialogContentText id="delete-photo-body" component="div" sx={{ overflowWrap: 'anywhere', '& p': { mt: 1, mb: 0 } }}>
          {t('photo.deleteConfirm.body', { name })}
          {editorText && <p>{t(editorText)}</p>}
          {!answer && <p role="status">{t('photo.deleteConfirm.checking')}</p>}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} startIcon={<Undo />}>
          {t('photo.deleteConfirm.cancel')}
        </Button>
        {/* The key mounts it again with the answer, so that it gets the focus then. */}
        <Button
          key={answer ? 'ready' : 'checking'}
          onClick={onDelete}
          disabled={!answer}
          color="error"
          variant="contained"
          startIcon={answer ? <Delete /> : <CircularProgress size={18} color="inherit" />}
          autoFocus={answer !== null}
        >
          {t('photo.deleteConfirm.confirm')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
