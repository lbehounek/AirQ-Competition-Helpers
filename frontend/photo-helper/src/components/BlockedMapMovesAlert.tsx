import { Alert, Box, Button } from '@mui/material';
import { PushPin } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import type { ApiPhoto } from '../types/api';
import { shortFileList } from '../utils/shortFileList';

/**
 * Photos the split on the map wants on the other sheet, which is full, so they stayed
 * (2026-12-29). The PDF does not wait for it: what is printed has not changed.
 */
export function BlockedMapMovesAlert({ photos, onKeep }: { photos: readonly ApiPhoto[]; onKeep: () => void }) {
  const { t } = useI18n();
  const files = shortFileList(photos.map(p => p.filename), count => t('common.andMore', { count }));
  return (
    <Alert severity="info" sx={{ mb: 3, overflowWrap: 'anywhere' }} data-testid="blocked-map-moves">
      {t('blockedMoves.message', { files })}
      <Box sx={{ mt: 1 }}>
        <Button size="small" color="inherit" variant="outlined" startIcon={<PushPin />} onClick={onKeep}>
          {t('blockedMoves.keep')}
        </Button>
      </Box>
    </Alert>
  );
}
