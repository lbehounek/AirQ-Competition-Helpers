import { Alert, Box, CircularProgress, Typography } from '@mui/material'
import { courseWarningText, type CourseWarning } from '@airq/shared-route-core'
import { useI18n } from '../contexts/I18nContext'
import type { RouteNotice } from '../routeImport/useRouteImport'

interface RouteMessagesProps {
  /** Name of the route file being loaded. */
  loading: string | null
  notice: RouteNotice | null
  onCloseNotice: () => void
  warnings: readonly CourseWarning[]
  onCloseWarnings: () => void
}

/** The banners above the map about the route: being loaded, what happened, what is missing. */
export function RouteMessages({ loading, notice, onCloseNotice, warnings, onCloseWarnings }: RouteMessagesProps) {
  const { t } = useI18n()
  return (
    <>
      {loading !== null && (
        <Alert severity="info" icon={<CircularProgress size={18} />} sx={{ borderRadius: 0 }}>
          {t('route.loading', { name: loading })}
        </Alert>
      )}
      {notice && (
        <Alert
          severity={notice.severity}
          onClose={onCloseNotice}
          sx={{ borderRadius: 0, overflowWrap: 'anywhere' }}
          data-testid="route-notice"
        >
          {notice.text}
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert
          severity="warning"
          onClose={onCloseWarnings}
          sx={{ borderRadius: 0, alignItems: 'flex-start' }}
          data-testid="course-warnings"
        >
          <Typography variant="subtitle2" component="div">{t('app.courseWarnings')}</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {warnings.map((w, i) => <li key={i}>{courseWarningText(t, w)}</li>)}
          </Box>
        </Alert>
      )}
    </>
  )
}
