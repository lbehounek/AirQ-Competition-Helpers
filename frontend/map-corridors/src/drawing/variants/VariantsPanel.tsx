import { useMemo } from 'react'
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material'
import BookmarkAddIcon from '@mui/icons-material/BookmarkAddOutlined'
import BookmarksIcon from '@mui/icons-material/BookmarksOutlined'
import CheckIcon from '@mui/icons-material/Check'
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep'
import RefreshIcon from '@mui/icons-material/Refresh'
import type { Airspace, CourseDrawing } from '@airq/shared-route-network'
import { MAX_VARIANTS } from '@airq/shared-project-file/variants'
import { useCompetitionKind } from '../../contexts/competitionKind'
import type { VariantsState } from '../../hooks/useCourseVariants'
import { isSameVariant, type VariantOnScreen } from '../../variants/onScreen'
import { useTexts } from '../texts'
import { FactLine } from './FactLine'
import { factsOf } from './facts'
import { PanelFrame } from './PanelFrame'
import { VariantCard, type CardActions } from './VariantCard'
import { useVariantTexts } from './useVariantTexts'

interface Props extends CardActions {
  state: VariantsState
  drawing: CourseDrawing
  on: VariantOnScreen | null
  /** The drawing of the course in use, null for none. */
  used: CourseDrawing | null
  /** Null while the airspaces are not known. */
  areas: readonly Airspace[] | null
  /** Ask for a name and save the screen as one more; missing while there is nothing to save. */
  onSaveNew?: () => void
  /** Save the course in use as a variant. */
  onSaveUsed: () => void
  onRetry: () => void
  onStartOver: () => void
  onClose: () => void
}

/** All the variants of the course, or why they cannot be shown. */
export function VariantsPanel({ state, drawing, on, used, areas, onSaveNew, onSaveUsed, onRetry, onStartOver, onClose, ...actions }: Props) {
  const { t } = useTexts(), words = useVariantTexts(), kind = useCompetitionKind()
  const variants = state.status === 'ready' ? state.variants.variants : NONE
  const shown = useMemo(() => variants.map((variant) => {
    // The card of the one on screen speaks of the screen: that is what "Uložit změny" would save.
    const isOnScreen = variant.id === on?.variant.id
    return { variant, isOnScreen, facts: factsOf(isOnScreen ? drawing : variant.drawing, areas, kind), isUsed: used !== null && isSameVariant(variant.drawing, used) }
  }), [variants, on, drawing, areas, used, kind])
  const isFull = variants.length >= MAX_VARIANTS
  const isUsedUnsaved = state.status === 'ready' && used !== null && used.points.length > 0 && variants.length > 0 && !shown.some(({ isUsed }) => isUsed)
  const foot = state.status === 'ready' && (
    <>
      {isFull && <Typography variant="body2" sx={{ color: 'warning.dark', mb: 0.5 }}>{words.refused('too-many')}</Typography>}
      <Button size="small" variant="outlined" startIcon={<BookmarkAddIcon />} disabled={isFull || !onSaveNew} onClick={onSaveNew}>{t('save.new')}</Button>
    </>
  )
  return (
    <PanelFrame icon={<BookmarksIcon />} title={t('variant.title')} closeLabel={t('variant.close')} onClose={onClose} foot={foot || undefined}>
      {state.status === 'loading' && <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 2, color: 'text.secondary' }}><CircularProgress size={20} />{t('variant.loading')}</Box>}
      {(state.status === 'damaged' || state.status === 'newer' || state.status === 'unavailable') && (
        <Alert severity={state.status === 'newer' ? 'info' : 'warning'} sx={{ alignItems: 'flex-start' }}>
          {words.status(state.status)}
          {state.status === 'unavailable' && <Box sx={{ mt: 1 }}><Button size="small" variant="outlined" color="inherit" startIcon={<RefreshIcon />} onClick={onRetry}>{t('variant.retry')}</Button></Box>}
          {state.status === 'damaged' && (
            <Box sx={{ mt: 1 }}>
              <Button size="small" variant="outlined" color="inherit" startIcon={<DeleteSweepIcon />} onClick={onStartOver}>{t('variant.startOver')}</Button>
              <Typography variant="caption" sx={{ display: 'block', mt: 0.5 }}>{t('variant.startOverNote')}</Typography>
            </Box>
          )}
        </Alert>
      )}
      {state.status === 'ready' && state.lost.names.length > 0 && <Alert severity="warning" sx={{ mb: 1, overflowWrap: 'anywhere' }}>{words.lost(state.lost)}</Alert>}
      {state.status === 'ready' && variants.length === 0 && (
        <Stack sx={{ alignItems: 'center', textAlign: 'center', py: 2 }} spacing={1}>
          <BookmarksIcon color="primary" sx={{ fontSize: 40 }} />
          <Typography variant="body2" sx={{ color: 'text.primary', maxWidth: 320 }}>{t('variant.empty')}</Typography>
        </Stack>
      )}
      <Box component="ul" aria-label={t('variant.title')} sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {isUsedUnsaved && (
          <Box component="li" sx={{ p: 1, borderRadius: 1.5, border: '1px dashed', borderColor: 'grey.500' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5, fontSize: 13.5, color: 'text.primary', '& svg': { fontSize: 18 } }}><CheckIcon color="success" />{t('variant.usedUnsaved')}</Box>
            <FactLine facts={factsOf(used, areas, kind)} />
            <Button size="small" variant="outlined" startIcon={<BookmarkAddIcon />} disabled={isFull} onClick={onSaveUsed} sx={{ mt: 1 }}>{t('variant.saveUsed')}</Button>
          </Box>
        )}
        {shown.map(({ variant, ...card }) => <VariantCard key={variant.id} variant={variant} {...card} isEdited={on?.isEdited === true} {...actions} />)}
      </Box>
      {/* Not in the foot: the sheet of a phone has hardly any room for the list as it is. */}
      {variants.length > 0 && <Typography variant="caption" sx={{ display: 'block', mt: 1, color: 'text.secondary' }}>{t('variant.limit', { count: variants.length, max: MAX_VARIANTS })}</Typography>}
    </PanelFrame>
  )
}

/** The same empty list every time. */
const NONE: readonly never[] = []
