import { Box, Button, Paper, Stack, Typography } from '@mui/material'
import { Draw, UploadFile } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import { TOUCH, TOUCH_PX } from './deviceShape'
import { useIsLow } from './useIsLow'

/** On a map lower than this the card would lie over the tools above it and over the notices. */
const LOW_MAP_PX = 420

/**
 * The two ways to begin, over a map with nothing on it yet. The map around the card stays
 * free: photos can be dropped on it, and it can be moved. On a low map only the buttons are
 * left, in one row: the whole card reached over the toolbar, and its second button under the
 * edge of the screen (2026-12-31).
 */
export function EmptyMap({ onDraw, onChooseFile }: { onDraw: () => void; onChooseFile: () => void }) {
  const { t } = useI18n()
  const [box, isLow] = useIsLow(LOW_MAP_PX)
  return (
    <>
      <Box ref={box} sx={{ display: 'none' }} />
      <Paper
        component="section" elevation={3} aria-label={t('course.empty.title')} data-testid="empty-map"
        sx={{
          position: 'absolute', left: '50%', textAlign: 'center',
          ...(isLow
            // Under one folded notice, above the logo and the credits.
            ? { zIndex: 1, top: 'clamp(0px, calc(100% - 100px), 104px)', transform: 'translateX(-50%)', width: 'max-content', maxWidth: 'calc(100% - 16px)', p: 0.75 }
            : { zIndex: 5, width: 'min(400px, calc(100% - 32px))', top: '42%', transform: 'translate(-50%, -50%)', p: { xs: 2, sm: 3 } }),
        }}
      >
        {!isLow && (
          <>
            <Typography component="h2" variant="h6">{t('course.empty.title')}</Typography>
            <Typography variant="body2" sx={{ mt: 0.5, mb: 2, color: 'text.secondary' }}>{t('course.empty.text')}</Typography>
          </>
        )}
        <Stack direction={isLow ? 'row' : 'column'} spacing={1} sx={isLow ? { '& .MuiButton-root': { px: 1.25, py: 0.5, minHeight: 40, fontSize: 13, whiteSpace: 'nowrap', [TOUCH]: { minHeight: TOUCH_PX } } } : undefined}>
          <Button variant="contained" startIcon={<Draw />} onClick={onDraw}>{t('course.draw')}</Button>
          <Button variant="outlined" startIcon={<UploadFile />} onClick={onChooseFile}>{t(isLow ? 'course.empty.fileShort' : 'course.empty.file')}</Button>
        </Stack>
      </Paper>
    </>
  )
}
