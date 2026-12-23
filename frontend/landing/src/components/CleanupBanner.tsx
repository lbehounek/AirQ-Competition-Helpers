import { Alert, Button, Stack } from '@mui/material'
import type { CleanupCandidate } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  /** Already without the active competition, so the button always has work. */
  candidates: CleanupCandidate[]
  totalCount: number
  /** Opens the confirmation dialog; nothing is deleted from the banner. */
  onReview: () => void
  onDismiss: () => void
}

export function CleanupBanner({ candidates, totalCount, onReview, onDismiss }: Props) {
  const { t } = useI18n()
  if (candidates.length === 0) return null

  const oldCount = candidates.filter((c) => c.reason === 'age').length

  return (
    <Alert
      severity="warning"
      sx={{ borderRadius: 2, alignItems: 'center' }}
      action={
        <Stack direction="row" spacing={1}>
          <Button color="warning" variant="contained" size="small" onClick={onReview}>
            {t('competition.cleanupAction')}
          </Button>
          <Button color="inherit" size="small" onClick={onDismiss}>
            {t('competition.cleanupDismiss')}
          </Button>
        </Stack>
      }
    >
      {oldCount > 0
        ? t('competition.cleanupMsg', { count: oldCount })
        : t('competition.cleanupExcess', { count: totalCount })}
    </Alert>
  )
}
