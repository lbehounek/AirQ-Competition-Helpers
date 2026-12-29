import { Box, CircularProgress, Typography } from '@mui/material'
import { useI18n } from '../contexts/I18nContext'

/** Shown while the map library is being chosen and loaded, instead of a white page. */
export function StartingScreen() {
  const { t } = useI18n()
  return (
    <Box
      role="status"
      sx={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, p: 2 }}
    >
      <CircularProgress size={24} />
      <Typography>{t('load.loading')}</Typography>
    </Box>
  )
}
