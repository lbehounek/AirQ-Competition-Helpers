import { useState } from 'react'
import { Alert, Box, Button } from '@mui/material'
import { ExpandLess, ExpandMore } from '@mui/icons-material'
import type { CourseWarning } from '@airq/shared-route-core'
import { useDiscipline } from '../contexts/DisciplineContext'
import { useI18n } from '../contexts/I18nContext'
import { warningLines, warningsSummary } from './courseWarningTexts'
import { FINGER_CROSS, TOUCH, TOUCH_PX } from './deviceShape'

/** What to check on the course before printing it: one line, and all of it on demand. */
export function CourseWarnings({ warnings, isOpenedByStack, onClose }: {
  warnings: readonly CourseWarning[]
  /** The user has already asked for the whole of it, see NoticeStack. */
  isOpenedByStack: boolean
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const [isUnfolded, setUnfolded] = useState(false)
  const isOpen = isOpenedByStack || isUnfolded
  const { pointName } = useDiscipline()
  const summary = warningsSummary(t, locale, warnings, pointName), lines = warningLines(t, locale, warnings, pointName)
  const hasDetails = lines.length > 1 || lines[0] !== summary
  return (
    <Alert
      severity="warning" onClose={onClose} closeText={t('course.undo.close')} data-testid="course-warnings"
      sx={{ borderRadius: 0, py: 0, alignItems: 'flex-start', '& .MuiAlert-message': { flex: 1, minWidth: 0, py: 0.75 }, '& .MuiAlert-icon': { py: 1 }, ...FINGER_CROSS }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', columnGap: { xs: 0.5, sm: 1.5 } }}>
        <Box component="span" sx={{ minWidth: 0, color: 'text.primary' }}>{summary}</Box>
        {hasDetails && !isOpenedByStack && (
          <Button
            size="small" color="inherit" aria-expanded={isOpen} startIcon={isOpen ? <ExpandLess /> : <ExpandMore />} onClick={() => setUnfolded(!isUnfolded)}
            aria-label={t(isOpen ? 'courseWarnings.hide' : 'courseWarnings.details')}
            sx={{
              px: 1, py: 0.25, minHeight: 28, minWidth: 0, flexShrink: 0, [TOUCH]: { minHeight: TOUCH_PX, minWidth: TOUCH_PX },
              // On a phone only the arrow, so that all of it is one line.
              '& .MuiButton-startIcon': { mr: { xs: 0, sm: 0.5 }, ml: { xs: 0, sm: -0.5 } },
            }}
          >
            <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>{t(isOpen ? 'courseWarnings.hide' : 'courseWarnings.details')}</Box>
          </Button>
        )}
      </Box>
      {hasDetails && isOpen && (
        <Box component="ul" sx={{ m: 0, pl: 2.5, color: 'text.primary' }}>
          {lines.map((line, i) => <li key={i}>{line}</li>)}
        </Box>
      )}
    </Alert>
  )
}
