import { Typography } from '@mui/material'
import { useI18n } from '../contexts/I18nContext'

/**
 * A small line that tells us from a screenshot what exactly failed. `detail` is technical
 * and the same in every language; it must never hold a name or any other data of the user.
 */
export function SupportDetail({ detail }: { detail: string }) {
  const { t } = useI18n()
  return (
    <Typography variant="caption" component="p" sx={{ mt: 1, overflowWrap: 'anywhere' }}>
      {t('app.supportDetail', { detail })}
    </Typography>
  )
}
