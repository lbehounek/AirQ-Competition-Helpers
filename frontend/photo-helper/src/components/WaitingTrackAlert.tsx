import { Alert, IconButton } from '@mui/material';
import { Close } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import type { ApiPhoto } from '../types/api';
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
