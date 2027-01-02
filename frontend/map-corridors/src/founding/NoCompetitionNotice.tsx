import { Alert, Button, CircularProgress } from '@mui/material'
import CreateNewFolderIcon from '@mui/icons-material/CreateNewFolderOutlined'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  /** There is a course, or a part of one. Without it there is nothing to make a competition of. */
  hasCourse: boolean
  isFounding: boolean
  onFound: () => void
}

/**
 * Stays over a map that belongs to no competition, also while drawing: its course is only at
 * this address, and the start page does not know it. It cannot be closed, and it is there
 * before the first point, so that the map does not move under the next click.
 */
export function NoCompetitionNotice({ hasCourse, isFounding, onFound }: Props) {
  const { t } = useI18n()
  return (
    <Alert
      severity="warning" data-testid="no-competition"
      sx={{ borderRadius: 0, py: 0, alignItems: 'center', '& .MuiAlert-message': { flex: '1 1 0' }, '& .MuiAlert-action': { pt: 0, alignItems: 'center' } }}
      action={(
        <Button
          color="inherit" size="small" variant="outlined" disabled={isFounding || !hasCourse} onClick={onFound}
          startIcon={isFounding ? <CircularProgress size={14} color="inherit" /> : <CreateNewFolderIcon />} sx={{ whiteSpace: 'nowrap', minHeight: 36, '@media (pointer: coarse)': { minHeight: 44 } }}
        >
          {t(isFounding ? 'founding.working' : 'founding.button')}
        </Button>
      )}
    >
      {t('founding.notice')}
    </Alert>
  )
}
