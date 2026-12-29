import { Alert, Button, Stack } from '@mui/material'
import CleaningIcon from '@mui/icons-material/CleaningServicesOutlined'
import CloseIcon from '@mui/icons-material/Close'
import type { CleanupCandidate } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'
import { alertWithButtonsSx } from './alertStyles'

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
  const excessCount = candidates.length - oldCount

  /** The count announced here must match what the dialog will list. */
  const message = () => {
    if (oldCount === 0) return t('competition.cleanupExcess', { count: totalCount })
    if (excessCount === 0) return t('competition.cleanupMsg', { count: oldCount })
    return t('competition.cleanupMixed', {
      count: candidates.length,
      old: oldCount,
      excess: excessCount,
    })
  }

  return (
    <Alert
      severity="warning"
      sx={alertWithButtonsSx}
      action={
        <Stack direction="row" spacing={1}>
          <Button data-action="cleanup" color="warning" variant="contained" size="small" startIcon={<CleaningIcon />} onClick={onReview}>
            {t('competition.cleanupAction')}
          </Button>
          <Button color="inherit" size="small" startIcon={<CloseIcon />} onClick={onDismiss}>
            {t('competition.cleanupDismiss')}
          </Button>
        </Stack>
      }
    >
      {message()}
    </Alert>
  )
}
