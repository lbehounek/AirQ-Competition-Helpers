import { useState } from 'react'
import { Alert, Box, CircularProgress, useMediaQuery } from '@mui/material'
import { Draw } from '@mui/icons-material'
import type { CourseWarning } from '@airq/shared-route-core'
import { useDiscipline } from '../contexts/DisciplineContext'
import { useI18n } from '../contexts/I18nContext'
import type { RouteNotice } from '../routeImport/useRouteImport'
import { CourseUndoNotice, DraftNotice, RenumberNotice } from './CourseNotices'
import { CourseWarnings } from './CourseWarnings'
import { warningsSummary } from './courseWarningTexts'
import { FINGER_CROSS } from './deviceShape'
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
  undo: Parameters<typeof CourseUndoNotice>[0] | null
  /** Photos with letters where numbers belong; null when there are none. */
  renumber?: Parameters<typeof RenumberNotice>[0] | null
  /** The unfinished drawing; null when there is none. */
  draft: Parameters<typeof DraftNotice>[0] | null
}

/** A window this low has room for one line above the map: a small phone, or any phone held sideways. */
const LOW_WINDOW = '(max-height: 640px)'

/** The banners above the map about its course: a file being loaded, what happened, what is missing, what can go on. */
export function MapBanners({ loading, notice, onCloseNotice, warnings, onCloseWarnings, undo, renumber, draft }: MapBannersProps) {
  const { t, locale } = useI18n()
  const { pointName } = useDiscipline()
  const isLow = useMediaQuery(LOW_WINDOW)
  /** Goes up to fold the opened messages, which on a low window lie over the map. */
  const [folds, setFolds] = useState(0)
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
      node: <Alert severity={notice.severity} onClose={onCloseNotice} closeText={t('course.undo.close')} sx={{ borderRadius: 0, overflowWrap: 'anywhere', ...FINGER_CROSS }} data-testid="route-notice">{notice.text}</Alert>,
    })
  }
  if (warnings.length > 0) {
    notices.push({
      id: 'warnings', severity: 'warning', text: warningsSummary(t, locale, warnings, pointName),
      // Another course has other warnings, which begin folded again.
      node: <CourseWarnings key={JSON.stringify(warnings)} warnings={warnings} isOpenedByStack={isLow} onClose={onCloseWarnings} />,
    })
  }
  if (undo) {
    const { outside } = undo
    const showOutside = outside && { ...outside, onToggle: () => { outside.onToggle(); if (isLow) setFolds(folds + 1) } }
    notices.push({ id: 'undo', severity: undo.kind === 'course' ? 'warning' : 'info', text: t(UNDO_TEXTS[undo.kind].text), node: <CourseUndoNotice {...undo} outside={showOutside} /> })
  }
  if (renumber) {
    notices.push({ id: 'renumber', severity: 'info', text: t(renumber.kind === 'offer' ? 'renumber.offer' : 'renumber.done'), node: <RenumberNotice {...renumber} /> })
  }
  if (draft) {
    notices.push({ id: 'draft', severity: draft.kind === 'outdated' ? 'warning' : 'info', icon: <Draw />, text: t(`course.draft.${draft.kind}`), node: <DraftNotice {...draft} /> })
  }
  if (!notices.length) return null
  // A course can have a dozen warnings. They scroll by themselves; the map keeps its half of the window.
  return <Box sx={{ flexShrink: 0, ...(!isLow && { maxHeight: '45vh', overflowY: 'auto' }) }}><NoticeStack key={folds} notices={notices} isLow={isLow} isOver /></Box>
}
