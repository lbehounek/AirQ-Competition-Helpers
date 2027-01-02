import { Alert, Button, CircularProgress, Dialog, DialogContent, DialogTitle, Stack, Typography } from '@mui/material'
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
  /** The screen is as the variant was saved, but that did not get to the disk. */
  isOnlyUnwritten: boolean
  /** Saving has been chosen and runs, or it has failed: the other variant is opened only once this one is on the disk. */
  saving: 'running' | 'failed' | null
  /** One more variant fits; otherwise a drawing that belongs to none cannot be kept as one. */
  canAdd: boolean
  onSave: () => void
  onOpen: () => void
  onClose: () => void
}

/** What to do with a screen that is not saved as any variant, before another one takes its place. */
export function LeaveDialog({ name, edited, isOnlyUnwritten, saving, canAdd, onSave, onOpen, onClose }: Props) {
  const { t } = useTexts()
  const canSave = edited !== null || canAdd, isRunning = saving === 'running'
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="leave-variant-title" aria-describedby="leave-variant-text" slotProps={{ paper: { sx: { m: 2, width: 'calc(100% - 32px)', maxHeight: 'calc(100% - 32px)', ...FINGER_BUTTONS } } }}>
      <DialogTitle id="leave-variant-title" sx={{ overflowWrap: 'anywhere', pb: 1 }}>{t('ask.title', { name })}</DialogTitle>
      <DialogContent>
        <Typography id="leave-variant-text" variant="body2" sx={{ overflowWrap: 'anywhere' }}>{edited === null ? t('ask.unnamed') : t(isOnlyUnwritten ? 'ask.unwritten' : 'ask.edited', { name: edited })} {t('ask.canUndo')}</Typography>
        {saving === 'failed' && <Alert severity="error" sx={{ mt: 1.5 }}>{t('ask.failed', { name })}</Alert>}
        {/* One under another: with the names in them they are long, and on a phone they would wrap anyway. */}
        <Stack spacing={1} sx={{ mt: 2, '& .MuiButton-root': { justifyContent: 'flex-start', textAlign: 'left', overflowWrap: 'anywhere' } }}>
          {canSave && (
            <Button autoFocus variant="contained" disabled={isRunning} startIcon={isRunning ? <CircularProgress size={18} color="inherit" /> : edited === null ? <BookmarkAddIcon /> : <SaveIcon />} onClick={onSave}>
              {isRunning ? t('ask.saving') : edited === null ? t('ask.saveNew') : t('ask.saveInto', { name: edited })}
            </Button>
          )}
          <Button autoFocus={!canSave} variant="outlined" startIcon={<FolderOpenIcon />} onClick={onOpen}>{t('ask.without')}</Button>
          <Button startIcon={<CloseIcon />} onClick={onClose}>{t('ask.stay')}</Button>
        </Stack>
      </DialogContent>
    </Dialog>
  )
}
