import { Box, Button, Paper, Typography } from '@mui/material'
import { AddLocationAlt, Close } from '@mui/icons-material'
import { LOW_SCREEN } from '../components/deviceShape'
import { useI18n } from '../contexts/I18nContext'
import type { Placed } from './usePlacing'

/** The same crosshair as while drawing the course (drawing/CourseMap.tsx). */
const Crosshair = () => (
  <Box aria-hidden data-testid="crosshair" sx={{
    position: 'absolute', left: '50%', top: '50%', width: 44, height: 44, ml: '-22px', mt: '-22px', zIndex: 4, pointerEvents: 'none',
    // Two strokes with a hole in the middle, so that the very place stays visible.
    '&::before, &::after': { content: '""', position: 'absolute', filter: 'drop-shadow(0 0 1px #fff) drop-shadow(0 0 1px #fff)' },
    '&::before': { left: '50%', top: 0, bottom: 0, ml: '-1px', width: 2, background: 'linear-gradient(#b71c1c 0 40%, transparent 40% 60%, #b71c1c 60%)' },
    '&::after': { top: '50%', left: 0, right: 0, mt: '-1px', height: 2, background: 'linear-gradient(90deg, #b71c1c 0 40%, transparent 40% 60%, #b71c1c 60%)' },
  }} />
)

/** The crosshair in the middle of the map and what to do with it. Goes over the map. */
export function PlacingBar({ placed, onPlace, onCancel }: { placed: Placed; onPlace: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  return (
    <>
      <Crosshair />
      <Paper elevation={4} role="group" aria-label={t(`placing.${placed.kind}.title`)} data-testid="placing" sx={{
        // Above the logo and the credits of the map.
        position: 'absolute', left: 8, right: 8, bottom: 44, zIndex: 27, mx: 'auto', maxWidth: 420, p: 1,
        display: 'flex', flexDirection: 'column', gap: 1,
        // On a tablet beside the photo list, which is open there (components/PhotoListPanel.tsx).
        '@media (min-width: 600px)': { right: 304 },
        // Held sideways the bar would reach the crosshair, so all of it is one row beside the logo.
        [LOW_SCREEN]: { left: 120, right: 44, bottom: 6, flexDirection: 'row', alignItems: 'center', maxWidth: 560, py: 0.5 },
      }}>
        <Typography variant="body2" sx={{ flex: 1, minWidth: 0, px: 0.5, lineHeight: 1.3, overflowWrap: 'anywhere', color: 'text.primary' }}>
          {t(`placing.${placed.kind}.text`, placed.kind === 'photo' ? { name: placed.name } : undefined)}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, '& .MuiButton-root': { minHeight: 44, px: 1.5, py: 0.5, whiteSpace: 'nowrap' } }}>
          <Button startIcon={<Close />} onClick={onCancel}>{t('popup.cancel')}</Button>
          <Button variant="contained" startIcon={<AddLocationAlt />} onClick={onPlace} sx={{ flex: 1 }}>{t('placing.place')}</Button>
        </Box>
      </Paper>
    </>
  )
}
