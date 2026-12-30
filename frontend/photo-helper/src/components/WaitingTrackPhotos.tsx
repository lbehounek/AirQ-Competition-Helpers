import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton,
} from '@mui/material';
import { Close, PictureAsPdf, Undo, Warning } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import type { ApiPhoto } from '../types/api';
import type { WaitingTrackPhotos } from '../utils/findWaitingTrackPhotos';
import { shortFileList } from '../utils/shortFileList';

/**
 * Says above the sheets which track photos from the map wait in Candidates. Until
 * 2026-12-29 only the missing photo itself could tell, after the PDF was printed.
 */
export function WaitingTrackAlert({ photos, onClose }: { photos: readonly ApiPhoto[]; onClose: () => void }) {
  const { t } = useI18n();
  const files = shortFileList(photos.map(p => p.filename), count => t('common.andMore', { count }));
  return (
    <Alert
      severity="warning"
      // A camera's file name is one long word; it must break on a phone.
      sx={{ mb: 3, overflowWrap: 'anywhere', '& .MuiAlert-message': { minWidth: 0 } }}
      data-testid="waiting-track"
      action={
        <IconButton color="inherit" size="small" onClick={onClose} aria-label={t('common.close')}>
          <Close fontSize="small" />
        </IconButton>
      }
    >
      {t('trackWaiting.message', { files })}
    </Alert>
  );
}

/**
 * Asked before a track PDF that would miss photos the map marked as track photos
 * (2026-12-29). It asks instead of refusing, because the organiser may have picked more
 * on the map than he wants to print.
 */
export function WaitingTrackDialog({ waiting, onBack, onExport }: {
  waiting: WaitingTrackPhotos;
  onBack: () => void;
  onExport: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open onClose={onBack} aria-labelledby="waiting-track-title" aria-describedby="waiting-track-body">
      <DialogTitle id="waiting-track-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Warning color="warning" />
        {t('trackWaiting.title')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id="waiting-track-body" component="div">
          <p>{t('trackWaiting.consequence')}</p>
          {(['inTray', 'onTurningSheets', 'removed', 'unreadable'] as const).map(where => waiting[where].length > 0 && (
            <div key={where}>
              <p>{t(`trackWaiting.${where}`)}</p>
              <Box component="ul" sx={{ pl: 2.5, listStyle: 'disc', overflowWrap: 'anywhere' }}>
                {waiting[where].map(photo => <li key={photo.id}>{photo.filename}</li>)}
              </Box>
            </div>
          ))}
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        <Button onClick={onExport} startIcon={<PictureAsPdf />}>
          {t('trackWaiting.exportAnyway')}
        </Button>
        {/* Focused first, so that Enter never prints a sheet without them. */}
        <Button onClick={onBack} variant="contained" autoFocus startIcon={<Undo />}>
          {t('trackWaiting.back')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
