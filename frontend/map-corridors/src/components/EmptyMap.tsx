import { useRef } from 'react'
import { Button, Paper, Stack, Typography } from '@mui/material'
import { Draw, UploadFile } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'

/**
 * The two ways to begin, over a map with nothing on it yet. The map around the card stays
 * free: photos can be dropped on it, and it can be moved.
 */
export function EmptyMap({ onDraw, onFiles }: { onDraw: () => void; onFiles: (files: File[]) => Promise<void> }) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement | null>(null)
  return (
    <Paper
      component="section" elevation={3} aria-labelledby="empty-map-title" data-testid="empty-map"
      sx={{
        position: 'absolute', zIndex: 5, top: '42%', left: '50%', transform: 'translate(-50%, -50%)',
        width: 'min(400px, calc(100% - 32px))', p: { xs: 2, sm: 3 }, textAlign: 'center',
      }}
    >
      <Typography id="empty-map-title" component="h2" variant="h6">{t('course.empty.title')}</Typography>
      <Typography variant="body2" sx={{ mt: 0.5, mb: 2, color: 'text.secondary' }}>{t('course.empty.text')}</Typography>
      <Stack spacing={1}>
        <Button variant="contained" startIcon={<Draw />} onClick={onDraw}>{t('course.draw')}</Button>
        <Button variant="outlined" startIcon={<UploadFile />} onClick={() => input.current?.click()}>{t('course.empty.file')}</Button>
      </Stack>
      <input
        ref={input} type="file" hidden data-testid="empty-map-file" accept=".kml,.gpx,application/vnd.google-earth.kml+xml,application/gpx+xml"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          // Without this the same file could not be chosen again after it was repaired.
          event.target.value = ''
          if (files.length > 0) void onFiles(files)
        }}
      />
    </Paper>
  )
}
