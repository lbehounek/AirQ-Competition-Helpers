import { useEffect, type ReactNode } from 'react'
import { Alert, Button, Container, Link, Stack, Typography } from '@mui/material'
import { track } from '@airq/shared-usage'
import { useI18n } from '../contexts/I18nContext'
import { LandingBar } from './LandingBar'

/**
 * Does this browser have OPFS at all?
 *
 * Only the presence of the API is checked. Opening it can also fail in a
 * supported browser (private window, storage temporarily locked); reporting
 * that as "unsupported browser" would send the user to download something else
 * instead of retrying. The page itself shows that failure, with a retry.
 */
function hasOpfs(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function'
}

export function BrowserSupportGate({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const supported = hasOpfs()

  useEffect(() => {
    if (!supported) track('browser_unsupported')
  }, [supported])

  if (!supported) {
    return (
      <>
      {/* Also here, for the language: the message has to be understood. */}
      <LandingBar competition={null} onNavigate={() => {}} />
      <Container maxWidth="sm" sx={{ pt: 5 }}>
        <Alert severity="warning" sx={{ borderRadius: 2 }}>
          <Stack spacing={2}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              {t('app.browserUnsupported.title')}
            </Typography>
            <Typography>{t('app.browserUnsupported.body')}</Typography>
            <Button
              variant="contained"
              component={Link}
              href="https://github.com/lbehounek/AirQ-Competition-Helpers/releases/latest"
              target="_blank"
              rel="noopener"
              sx={{ alignSelf: 'flex-start' }}
            >
              {t('app.browserUnsupported.downloadDesktop')}
            </Button>
          </Stack>
        </Alert>
      </Container>
      </>
    )
  }

  return <>{children}</>
}
