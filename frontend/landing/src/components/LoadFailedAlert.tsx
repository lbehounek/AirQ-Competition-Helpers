import { Alert, Button, CircularProgress, Typography } from '@mui/material'
import BlockIcon from '@mui/icons-material/Block'
import RefreshIcon from '@mui/icons-material/Refresh'
import TabIcon from '@mui/icons-material/Tab'
import { useI18n } from '../contexts/I18nContext'
import { platform } from '../services/platform'
import type { LoadFailure } from '../services/loadFailure'
import { alertWithButtonsSx } from './alertStyles'
import { SupportDetail } from './SupportDetail'

interface Props {
  failure: LoadFailure
  /** Another attempt is running. */
  loading: boolean
  onRetry: () => void
}

/** The text and the icon of each reason; `other` keeps the icon of every error. */
const REASONS = {
  busy: { text: 'competition.loadBusy', icon: <TabIcon /> },
  refused: { text: 'competition.loadRefused', icon: <BlockIcon /> },
  other: { text: 'competition.loadFailed', icon: undefined },
} as const

/**
 * There is no list of competitions to show. Says what is wrong and what helps: until
 * 2026-12-31 one text covered every reason, and nobody could tell from it what to do.
 */
export function LoadFailedAlert({ failure, loading, onRetry }: Props) {
  const { t } = useI18n()
  // The Windows app has no tabs and no browser, and its errors arrive without a name.
  const { text, icon } = REASONS[platform.isDesktop ? 'other' : failure.kind]
  return (
    <Alert
      severity="error"
      icon={icon}
      sx={alertWithButtonsSx}
      action={
        <Button
          color="error"
          variant="contained"
          size="small"
          disabled={loading}
          startIcon={loading ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />}
          onClick={onRetry}
          sx={{ whiteSpace: 'nowrap' }}
        >
          {t(loading ? 'competition.retrying' : 'competition.retry')}
        </Button>
      }
    >
      <Typography variant="body2">{t(text)}</Typography>
      {!platform.isDesktop && <SupportDetail detail={failure.detail} />}
    </Alert>
  )
}
