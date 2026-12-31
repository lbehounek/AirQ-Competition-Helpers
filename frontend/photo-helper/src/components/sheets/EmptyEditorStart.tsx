import { Box, Button, CircularProgress, Paper, Typography } from '@mui/material';
import { AddPhotoAlternate, CloudUpload } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import { usePhotoDropZone, type OnPhotoFiles } from '../../hooks/usePhotoDropZone';

interface EmptyEditorStartProps {
  onFiles: OnPhotoFiles;
  processing: boolean;
}

/**
 * The first thing in an editor without photos: what to do, and a large place to do it.
 * Above the fold on a laptop and on a phone, which the text was not before (2026-12-31).
 */
export function EmptyEditorStart({ onFiles, processing }: EmptyEditorStartProps) {
  const { t } = useI18n();
  // The button opens the window; a click beside it must not open it a second time.
  const zone = usePhotoDropZone(onFiles, { clickOpens: false });
  const isWorking = processing || zone.isImporting;
  return (
    <Paper
      {...zone.getZoneProps({ tabIndex: -1 })}
      elevation={0}
      data-testid="empty-editor"
      sx={{
        mb: 3, p: { xs: 2, sm: 3 }, borderRadius: 3, border: '2px dashed', borderColor: 'primary.main',
        bgcolor: zone.isDragActive ? 'rgba(25, 118, 210, 0.14)' : 'rgba(25, 118, 210, 0.05)',
        display: 'flex', flexDirection: { xs: 'column', md: 'row' }, alignItems: 'center', justifyContent: 'center',
        gap: { xs: 1.5, md: 3 }, textAlign: { xs: 'center', md: 'left' },
      }}
    >
      <input {...zone.getInputProps()} />
      {isWorking ? <CircularProgress size={48} /> : <CloudUpload aria-hidden sx={{ fontSize: 56, color: 'primary.main' }} />}
      <Box sx={{ minWidth: 0, maxWidth: 520 }}>
        <Typography variant="h5" component="h2">{t(isWorking ? 'upload.processing' : 'emptyEditor.title')}</Typography>
        <Typography variant="body2" sx={{ mt: 0.5 }}>{t('emptyEditor.body')}</Typography>
        {zone.importError && <Typography variant="body2" role="alert" sx={{ mt: 1, color: 'error.dark' }}>{zone.importError}</Typography>}
      </Box>
      <Button variant="outlined" startIcon={<AddPhotoAlternate />} onClick={zone.open} disabled={zone.isImporting} sx={{ flexShrink: 0, bgcolor: 'background.paper' }}>
        {t('emptyEditor.choose')}
      </Button>
    </Paper>
  );
}
