import { useState, type FormEvent } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import { MAX_VARIANT_NAME } from '@airq/shared-project-file/variants'
import { SMALL_SCREEN } from '../../components/deviceShape'
import { FINGER_BUTTONS } from '../layout'
import { useTexts } from '../texts'

/** What every field for a name of a variant has. 16 px, or an iPhone zooms the whole page. */
// eslint-disable-next-line react-refresh/only-export-components -- the same for both fields
export const nameInput = (label: string) => ({ 'aria-label': label, maxLength: MAX_VARIANT_NAME, enterKeyHint: 'done', autoComplete: 'off', style: { fontSize: 16 } }) as const

/** Another name for a variant. An empty one means that the user has changed his mind. */
export function NameDialog({ name, onRename, onClose }: { name: string; onRename: (name: string) => void; onClose: () => void }) {
  const { t } = useTexts()
  const [draft, setDraft] = useState(name)
  const save = (event: FormEvent) => {
    event.preventDefault()
    onClose()
    if (draft.trim() && draft.trim() !== name) onRename(draft)
  }
  return (
    <Dialog
      open fullWidth maxWidth="xs" aria-labelledby="rename-variant-title"
      // A tap beside the window must not throw the written name away.
      onClose={(_, reason) => { if (reason !== 'backdropClick') onClose() }}
      // At the top of a phone: the keyboard takes the lower half.
      sx={{ ...FINGER_BUTTONS, [SMALL_SCREEN]: { '& .MuiDialog-container': { alignItems: 'flex-start' }, '& .MuiDialog-paper': { m: 1, width: 'calc(100% - 16px)' } } }}
    >
      <form onSubmit={save}>
        <DialogTitle id="rename-variant-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><EditOutlinedIcon color="primary" />{t('variant.renameTitle')}</DialogTitle>
        <DialogContent sx={{ pb: 1 }}>
          <TextField autoFocus fullWidth value={draft} onChange={(event) => setDraft(event.target.value)} onFocus={(event) => event.target.select()} slotProps={{ htmlInput: nameInput(t('variant.name')) }} />
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2 }}>
          <Button startIcon={<CloseIcon />} onClick={onClose}>{t('variant.cancel')}</Button>
          <Button type="submit" variant="contained" startIcon={<CheckIcon />}>{t('variant.rename')}</Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
