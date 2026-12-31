import { Alert, Box, CircularProgress, Typography, useMediaQuery } from '@mui/material'
import { Draw } from '@mui/icons-material'
import { courseWarningText, type CourseWarning } from '@airq/shared-route-core'
import { useI18n } from '../contexts/I18nContext'
import type { CourseUndo } from '../routeImport/useCourseChange'
import type { RouteNotice } from '../routeImport/useRouteImport'
import { CourseUndoNotice, DraftNotice } from './CourseNotices'
import type { Notice } from './notices'
import { NoticeStack } from './NoticeStack'
import { UNDO_TEXTS } from './undoTexts'

interface MapBannersProps {
  /** Name of the route file being loaded. */
  loading: string | null
  notice: RouteNotice | null
  onCloseNotice: () => void
  warnings: readonly CourseWarning[]
  onCloseWarnings: () => void
  /** What can be taken back after a change of the course; null for nothing. */
  undo: { kind: CourseUndo['kind']; onTakeBack: () => Promise<unknown>; onClose: () => void } | null
  /** The unfinished drawing; null when there is none. */
  draft: Parameters<typeof DraftNotice>[0] | null
}

/** A window this low has room for one line above the map: a small phone, or any phone held sideways. */
const LOW_WINDOW = '(max-height: 640px)'

/** The banners above the map about its course: a file being loaded, what happened, what is missing, what can go on. */
export function MapBanners({ loading, notice, onCloseNotice, warnings, onCloseWarnings, undo, draft }: MapBannersProps) {
  const { t } = useI18n()
  const isLow = useMediaQuery(LOW_WINDOW)
  const notices: Notice[] = []
  if (loading !== null) {
    const text = t('route.loading', { name: loading })
    notices.push({
      id: 'loading', severity: 'info', isWait: true, text, icon: <CircularProgress size={18} />,
      node: <Alert severity="info" icon={<CircularProgress size={18} />} sx={{ borderRadius: 0 }}>{text}</Alert>,
    })
  }
  if (notice) {
    notices.push({
      id: 'route', severity: notice.severity, text: notice.text,
      node: <Alert severity={notice.severity} onClose={onCloseNotice} sx={{ borderRadius: 0, overflowWrap: 'anywhere' }} data-testid="route-notice">{notice.text}</Alert>,
    })
  }
  if (warnings.length > 0) {
    notices.push({
      id: 'warnings', severity: 'warning', text: t('app.courseWarnings'),
      node: (
        <Alert severity="warning" onClose={onCloseWarnings} sx={{ borderRadius: 0, alignItems: 'flex-start' }} data-testid="course-warnings">
          <Typography variant="subtitle2" component="div">{t('app.courseWarnings')}</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {warnings.map((w, i) => <li key={i}>{courseWarningText(t, w)}</li>)}
          </Box>
        </Alert>
      ),
    })
  }
  if (undo) {
    notices.push({ id: 'undo', severity: undo.kind === 'course' ? 'warning' : 'info', text: t(UNDO_TEXTS[undo.kind].text), node: <CourseUndoNotice {...undo} /> })
  }
  if (draft) {
    notices.push({ id: 'draft', severity: draft.kind === 'outdated' ? 'warning' : 'info', icon: <Draw />, text: t(`course.draft.${draft.kind}`), node: <DraftNotice {...draft} /> })
  }
  if (!notices.length) return null
  // A course can have a dozen warnings. They scroll by themselves; the map keeps its half of the window.
  return <Box sx={{ flexShrink: 0, ...(!isLow && { maxHeight: '45vh', overflowY: 'auto' }) }}><NoticeStack notices={notices} isLow={isLow} isOver /></Box>
}
