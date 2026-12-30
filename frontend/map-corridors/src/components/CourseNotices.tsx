import { useState, type ReactNode } from 'react'
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton } from '@mui/material'
import { Close, DeleteOutlined, Draw, InfoOutlined, Restore, Undo, WarningAmber } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import type { CourseUndo } from '../routeImport/useCourseChange'

/** A banner over the map whose buttons go under the text when there is no room beside it. */
function Banner({ severity, icon, actions, testId, children }: {
  severity: 'info' | 'warning'; icon: ReactNode; actions: ReactNode; testId: string; children: ReactNode
}) {
  return (
    <Alert severity={severity} icon={icon} data-testid={testId} sx={{ borderRadius: 0, py: 0.25, alignItems: 'center', '& .MuiAlert-message': { flex: 1, minWidth: 0 } }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 0.5 }}>
        <Box component="span" sx={{ color: 'text.primary' }}>{children}</Box>
        {actions}
      </Box>
    </Alert>
  )
}

const UNDO_TEXTS = {
  course: { text: 'course.undo.course', action: 'course.undo.takeCourse' },
  draft: { text: 'course.undo.draft', action: 'course.undo.takeDraft' },
  back: { text: 'course.undo.back', action: 'course.undo.takeBack' },
} as const satisfies Record<CourseUndo['kind'], { text: string; action: string }>

/** After a change of the course: what no longer holds, and the way back. */
export function CourseUndoNotice({ kind, onTakeBack, onClose }: { kind: CourseUndo['kind']; onTakeBack: () => Promise<unknown>; onClose: () => void }) {
  const { t } = useI18n()
  const [isBusy, setBusy] = useState(false)
  const { text, action } = UNDO_TEXTS[kind]
  return (
    <Banner
      testId="course-undo" severity={kind === 'course' ? 'warning' : 'info'} icon={kind === 'course' ? <WarningAmber /> : <InfoOutlined />}
      actions={(
        <>
          <Button
            size="small" variant="outlined" disabled={isBusy} startIcon={isBusy ? <CircularProgress size={16} color="inherit" /> : <Restore />}
            onClick={() => { setBusy(true); void onTakeBack().finally(() => setBusy(false)) }}
          >
            {t(action)}
          </Button>
          <IconButton size="small" aria-label={t('course.undo.close')} onClick={onClose} sx={{ ml: 'auto' }}><Close fontSize="small" /></IconButton>
        </>
      )}
    >
      {t(text)}
    </Banner>
  )
}

/** An unfinished drawing is waiting: go on with it, or throw it away after a question. */
export function DraftNotice({ kind, disabled, onContinue, onDiscard }: {
  /** `outdated`: the course was changed since the drawing was begun. */
  kind: 'new' | 'change' | 'outdated'
  disabled: boolean
  onContinue: () => void
  onDiscard: () => void
}) {
  const { t } = useI18n()
  const [isAsking, setAsking] = useState(false)
  return (
    <Banner
      testId="course-draft" severity={kind === 'outdated' ? 'warning' : 'info'} icon={<Draw />}
      actions={(
        <>
          <Button size="small" variant="contained" disabled={disabled} startIcon={<Draw />} onClick={onContinue}>{t('course.continue')}</Button>
          <Button size="small" disabled={disabled} startIcon={<DeleteOutlined />} onClick={() => setAsking(true)}>{t('course.draft.discard')}</Button>
        </>
      )}
    >
      {t(`course.draft.${kind}`)}
      {isAsking && (
        <Dialog open onClose={() => setAsking(false)} maxWidth="xs" fullWidth aria-labelledby="discard-draft-title">
          <DialogTitle id="discard-draft-title">{t('course.discard.title')}</DialogTitle>
          <DialogContent><DialogContentText>{t('course.discard.body')}</DialogContentText></DialogContent>
          <DialogActions>
            <Button autoFocus startIcon={<Undo />} onClick={() => setAsking(false)}>{t('course.discard.cancel')}</Button>
            <Button color="error" variant="contained" startIcon={<DeleteOutlined />} onClick={() => { setAsking(false); onDiscard() }}>{t('course.discard.confirm')}</Button>
          </DialogActions>
        </Dialog>
      )}
    </Banner>
  )
}
