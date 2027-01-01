import { Button, Dialog, DialogContent, DialogTitle, Stack, Typography } from '@mui/material'
import BookmarkAddIcon from '@mui/icons-material/BookmarkAddOutlined'
import CloseIcon from '@mui/icons-material/Close'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import SaveIcon from '@mui/icons-material/Save'
import { FINGER_BUTTONS } from '../layout'
import { useTexts } from '../texts'

interface Props {
  /** The variant that is to be opened. */
  name: string
  /** The name of the variant that was edited; null when the screen belongs to none. */
  edited: string | null
  /** One more variant fits; otherwise a drawing that belongs to none cannot be kept as one. */
  canAdd: boolean
  onSave: () => void
  onOpen: () => void
  onClose: () => void
}

/** What to do with a screen that is not saved as any variant, before another one takes its place. */
export function LeaveDialog({ name, edited, canAdd, onSave, onOpen, onClose }: Props) {
  const { t } = useTexts()
  const isSaving = edited !== null || canAdd
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="leave-variant-title" aria-describedby="leave-variant-text" slotProps={{ paper: { sx: { m: 2, width: 'calc(100% - 32px)', maxHeight: 'calc(100% - 32px)', ...FINGER_BUTTONS } } }}>
      <DialogTitle id="leave-variant-title" sx={{ overflowWrap: 'anywhere', pb: 1 }}>{t('ask.title', { name })}</DialogTitle>
      <DialogContent>
        <Typography id="leave-variant-text" variant="body2" sx={{ overflowWrap: 'anywhere' }}>{edited === null ? t('ask.unnamed') : t('ask.edited', { name: edited })} {t('ask.canUndo')}</Typography>
        {/* One under another: with the names in them they are long, and on a phone they would wrap anyway. */}
        <Stack spacing={1} sx={{ mt: 2, '& .MuiButton-root': { justifyContent: 'flex-start', textAlign: 'left', overflowWrap: 'anywhere' } }}>
          {isSaving && <Button autoFocus variant="contained" startIcon={edited === null ? <BookmarkAddIcon /> : <SaveIcon />} onClick={onSave}>{edited === null ? t('ask.saveNew') : t('ask.saveInto', { name: edited })}</Button>}
          <Button autoFocus={!isSaving} variant="outlined" startIcon={<FolderOpenIcon />} onClick={onOpen}>{t('ask.without')}</Button>
          <Button startIcon={<CloseIcon />} onClick={onClose}>{t('ask.stay')}</Button>
        </Stack>
      </DialogContent>
    </Dialog>
  )
}
