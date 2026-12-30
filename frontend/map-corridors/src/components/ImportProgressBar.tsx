import { Box, LinearProgress } from '@mui/material'
import { useI18n } from '../contexts/I18nContext'
import type { ImportProgress } from '../photoImport/importQueue'

/**
 * Progress of a batch import, over the top edge of the map: the page
 * does not jump and the bar with its steps stays in sight.
 */
export function ImportProgressBar({ progress }: { progress: ImportProgress }) {
  const { t } = useI18n()
  return (
    <Box role="status" sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 30 }}>
      <LinearProgress
        variant="determinate"
        value={Math.round((progress.done / progress.total) * 100)}
      />
      <Box sx={{ bgcolor: 'primary.main', color: 'white', px: 2, py: 0.5, fontSize: 13 }}>
        {t('photo.import.progress', { done: progress.done, total: progress.total })}
      </Box>
    </Box>
  )
}
