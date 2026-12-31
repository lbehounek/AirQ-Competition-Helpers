import { useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { RemoveCircleOutlined, Undo } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import type { ApiPhoto } from '../types/api';
import { shortFileList } from '../utils/shortFileList';

/**
 * Says which photos from the map the user has removed, and returns them to Candidates.
 * Without it nobody could tell why a photo chosen on the map is missing here, because
 * the sync does not bring it any more (2026-12-29).
 */
export function RemovedMapPhotosLine({ photos, onReturn }: { photos: readonly ApiPhoto[]; onReturn: () => Promise<void> }) {
  const { t } = useI18n();
  const [returning, setReturning] = useState(false);
  /** Load the pictures and move the photos; the button waits for the result. */
  const handleReturn = async () => {
    setReturning(true);
    try {
      await onReturn();
    } finally {
      setReturning(false);
    }
  };
  const files = shortFileList(photos.map(p => p.filename), count => t('common.andMore', { count }));
  return (
    <Box
      sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mt: 1, mb: 3, color: 'text.secondary' }}
      data-testid="removed-map-photos"
    >
      <RemoveCircleOutlined fontSize="small" />
      <Typography variant="body2" sx={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>
        {t('removedPhotos.message', { count: photos.length, files })}
      </Typography>
      <Button
        size="small"
        startIcon={returning ? <CircularProgress size={16} color="inherit" /> : <Undo />}
        disabled={returning}
        onClick={() => void handleReturn()}
      >
        {t(returning ? 'removedPhotos.returning' : 'removedPhotos.return')}
      </Button>
    </Box>
  );
}
