import { useState, type ReactNode } from 'react'
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton } from '@mui/material'
import { Close, DeleteOutlined, Draw, FormatListNumbered, InfoOutlined, Restore, Undo, VisibilityOff, WarningAmber, WrongLocation } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import type { OutsideNotice } from '../outsideCorridor/useOutsideCorridor'
import type { RenumberNotice as Renumber } from '../renumber/useRenumberOffer'
import type { CourseUndo } from '../routeImport/useCourseChange'
import { countedText } from '../utils/wording'
import { TOUCH, TOUCH_PX } from './deviceShape'
import { UNDO_TEXTS } from './undoTexts'

/** A banner over the map whose buttons go under the text when there is no room beside it. */
function Banner({ severity, icon, actions, testId, children }: {
  severity: 'info' | 'warning'; icon: ReactNode; actions: ReactNode; testId: string; children: ReactNode
}) {
  return (
    <Alert severity={severity} icon={icon} data-testid={testId} sx={{ borderRadius: 0, py: 0.25, alignItems: 'center', '& .MuiAlert-message': { flex: 1, minWidth: 0 } }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 0.5, '& .MuiButtonBase-root': { [TOUCH]: { minHeight: TOUCH_PX, minWidth: TOUCH_PX } } }}>
        <Box component="span" sx={{ color: 'text.primary' }}>{children}</Box>
        {actions}
      </Box>
    </Alert>
  )
}

/** After a change of the course: what no longer holds, and the way back. */
export function CourseUndoNotice({ kind, outside, onTakeBack, onClose }: {
  kind: CourseUndo['kind']
  /** What the change has left outside the corridor; null when there is nothing or all of it is settled. */
  outside: OutsideNotice | null
  onTakeBack: () => Promise<unknown>
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const [isBusy, setBusy] = useState(false)
  const { text, action } = UNDO_TEXTS[kind]
  return (
    <Banner
      testId="course-undo" severity={kind === 'course' ? 'warning' : 'info'} icon={kind === 'course' ? <WarningAmber /> : <InfoOutlined />}
      actions={(
        <>
          {outside && (
            <Button
              size="small" variant="contained" startIcon={outside.isShown ? <VisibilityOff /> : <WrongLocation />}
              onClick={outside.onToggle}
            >
              {t(outside.isShown ? 'course.outside.hide' : 'course.outside.show')}
            </Button>
          )}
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
      {outside && outside.photos > 0 && ` ${countedText(t, locale, 'course.outside.photos', outside.photos)}`}
      {outside && outside.signs > 0 && ` ${countedText(t, locale, 'course.outside.signs', outside.signs)}`}
    </Banner>
  )
}

/**
 * Photos with letters in a competition of ultralights: one step numbers them, one step gives
 * the letters back. A line in the page, never a dialog.
 */
export function RenumberNotice(notice: Renumber) {
  const { t } = useI18n()
  const isOffer = notice.kind === 'offer'
  return (
    <Banner
      testId={isOffer ? 'renumber-offer' : 'renumber-done'} severity="info" icon={<FormatListNumbered />}
      actions={(
        <>
          {isOffer
            ? <Button size="small" variant="contained" startIcon={<FormatListNumbered />} onClick={notice.onTake}>{t('renumber.take')}</Button>
            : <Button size="small" variant="outlined" startIcon={<Undo />} onClick={notice.onTakeBack}>{t('renumber.takeBack')}</Button>}
          <IconButton size="small" aria-label={t('renumber.close')} title={t('renumber.close')} onClick={notice.onClose} sx={{ ml: 'auto' }}><Close fontSize="small" /></IconButton>
        </>
      )}
    >
      {t(isOffer ? 'renumber.offer' : 'renumber.done')}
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
