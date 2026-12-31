import { useState, type FormEvent } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material'
import { Check, Close } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import { SMALL_SCREEN, TOUCH, TOUCH_PX } from './deviceShape'

/** Longer names are cut: a pasted page of text is no name. */
const MAX_LENGTH = 200

/** The new name to store, or null when there is nothing to change. Empty means that the user has changed their mind. */
export function normalizeRename(draft: string, current: string, maxLen = MAX_LENGTH): string | null {
  const trimmed = draft.trim().slice(0, maxLen)
  return trimmed.length === 0 || trimmed === current ? null : trimmed
}

/**
 * Renaming a photo on a phone. In the row of the list the field ended up behind the keyboard,
 * and iPhones zoom the whole page for a field with text under 16 px (2026-12-31).
 */
export function RenamePhotoDialog({ name, onRename, onClose }: { name: string; onRename: (name: string) => void; onClose: () => void }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(name)
  const save = (event: FormEvent) => {
    event.preventDefault()
    const next = normalizeRename(draft, name)
    if (next !== null) onRename(next)
    onClose()
  }
  return (
    <Dialog
      open fullWidth maxWidth="xs" aria-labelledby="rename-photo-title"
      // A tap beside the window must not throw the written name away.
      onClose={(_, reason) => { if (reason !== 'backdropClick') onClose() }}
      sx={{
        // At the top, the keyboard takes the lower half.
        [SMALL_SCREEN]: { '& .MuiDialog-container': { alignItems: 'flex-start' }, '& .MuiDialog-paper': { m: 1, width: 'calc(100% - 16px)' } },
        [TOUCH]: { '& .MuiDialogActions-root .MuiButton-root': { minHeight: TOUCH_PX } },
      }}
    >
      <form onSubmit={save}>
        <DialogTitle id="rename-photo-title">{t('photo.renameTooltip')}</DialogTitle>
        <DialogContent sx={{ pb: 1 }}>
          <TextField
            autoFocus fullWidth value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={t('photo.renamePlaceholder')}
            // Selected, because a name from the camera is replaced, not extended.
            onFocus={(event) => event.target.select()}
            slotProps={{ htmlInput: { 'aria-label': t('photo.renameTooltip'), maxLength: MAX_LENGTH, enterKeyHint: 'done', style: { fontSize: 16 } } }}
          />
        </DialogContent>
        <DialogActions>
          <Button startIcon={<Close />} onClick={onClose}>{t('popup.cancel')}</Button>
          <Button type="submit" variant="contained" startIcon={<Check />}>{t('photo.renameSave')}</Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
