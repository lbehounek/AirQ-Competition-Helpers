import { useEffect, type ReactNode } from 'react'
import { Alert, Button, Container, Link, Stack, Typography } from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import { missingStorageApi } from '@airq/shared-storage'
import { track } from '@airq/shared-usage'
import { useI18n } from '../contexts/I18nContext'
import { LandingBar } from './LandingBar'
import { SupportDetail } from './SupportDetail'

/**
 * What the visitor holds, for advice that can be followed there. An iPad says that it is a
 * Mac; no Mac has a touch screen.
 */
function deviceKind(): 'ios' | 'android' | 'computer' {
  const { userAgent, maxTouchPoints } = navigator
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios'
  return /Android/.test(userAgent) ? 'android' : 'computer'
}

/**
 * Shows the page only in a browser that can store competitions.
 *
 * Only the presence of what we need is checked (`missingStorageApi`). Opening the storage
 * can also fail in a supported browser (private window, storage temporarily locked);
 * reporting that as "unsupported browser" would send the user to download something else
 * instead of retrying. The page itself shows that failure, with a retry.
 *
 * The advice depends on the device: every browser on an iPhone writes files the way the
 * system does, so only a newer system helps, and the Windows app is of no use on a phone.
 */
export function BrowserSupportGate({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const missing = missingStorageApi()

  useEffect(() => {
    if (missing) track('browser_unsupported')
  }, [missing])

  if (missing) {
    const device = deviceKind()
    // The page itself does not run before iOS 16.4, which has `getDirectory`. Without it the
    // system is not too old, the browser is restricted, and updating would not help.
    const isRestricted = device === 'ios' && missing === 'getDirectory'
    return (
      <>
      {/* Also here, for the language: the message has to be understood. */}
      <LandingBar competition={null} onNavigate={() => {}} />
      <Container maxWidth="sm" sx={{ pt: 5 }}>
        <Alert severity="warning" sx={{ borderRadius: 2, '& .MuiAlert-message': { minWidth: 0 } }}>
          <Stack spacing={2}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              {t(`app.browserUnsupported.${device === 'ios' && !isRestricted ? 'titleIos' : 'title'}`)}
            </Typography>
            <Typography>{t(isRestricted ? 'competition.loadRefused' : `app.browserUnsupported.${device}`)}</Typography>
            {device === 'computer' && (
              <Button
                variant="contained"
                component={Link}
                href="https://github.com/lbehounek/AirQ-Competition-Helpers/releases/latest"
                target="_blank"
                rel="noopener"
                startIcon={<DownloadIcon />}
                sx={{ alignSelf: 'flex-start' }}
              >
                {t('app.browserUnsupported.downloadDesktop')}
              </Button>
            )}
            <SupportDetail detail={`browser / ${missing}`} />
          </Stack>
        </Alert>
      </Container>
      </>
    )
  }

  return <>{children}</>
}
