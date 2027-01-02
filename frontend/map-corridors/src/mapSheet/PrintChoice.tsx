import type { ReactElement } from 'react'
import { Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material'
import type { Discipline } from '@airq/shared-discipline'
import CloseIcon from '@mui/icons-material/Close'
import RouteIcon from '@mui/icons-material/Route'
import { SheetIcon } from './SheetButton'
import { useSheetTexts } from './texts'
import type { MapSheet } from './types'

/** One of the two prints: a wide button with its icon, its name and what comes out of it. */
function Choice({ icon, title, text, autoFocus, onClick }: { icon: ReactElement; title: string; text: string; autoFocus?: boolean; onClick: () => void }) {
  return (
    <ButtonBase
      autoFocus={autoFocus} onClick={onClick}
      sx={{
        display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 1.5, width: '100%', p: 1.5, textAlign: 'left', borderRadius: 1.5, border: 1, borderColor: 'grey.300',
        '&:hover': { bgcolor: '#EBF5FF', borderColor: 'primary.main' }, '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.dark' }, '& > svg': { color: 'primary.main', mt: '2px' },
      }}
    >
      {icon}
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }}>{title}</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>{text}</Typography>
      </Box>
    </ButtonBase>
  )
}

/**
 * Asks what to print when the competition has a map sheet: the whole course fitted into an
 * A4, as always, or exactly the sheet at true scale. Without a sheet nobody is asked.
 * `discipline` decides which scale bars it names.
 */
export function PrintChoice({ sheet, discipline, onChoose, onClose }: { sheet: MapSheet; discipline?: Discipline; onChoose: (what: 'course' | 'sheet') => void; onClose: () => void }) {
  const texts = useSheetTexts(discipline), { t } = texts
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="print-choice-title">
      <DialogTitle id="print-choice-title" sx={{ pb: 1 }}>{t('ask.title')}</DialogTitle>
      <DialogContent sx={{ pb: 1 }}>
        <Stack spacing={1}>
          <Choice autoFocus icon={<SheetIcon />} title={t('ask.sheet', { label: texts.labelOf(sheet) })} text={t('ask.sheet.hint', { units: texts.listed(texts.bars) })} onClick={() => onChoose('sheet')} />
          <Choice icon={<RouteIcon />} title={t('ask.course')} text={t('ask.course.hint')} onClick={() => onChoose('course')} />
        </Stack>
      </DialogContent>
      <DialogActions><Button color="inherit" startIcon={<CloseIcon />} onClick={onClose}>{t('ask.cancel')}</Button></DialogActions>
    </Dialog>
  )
}
