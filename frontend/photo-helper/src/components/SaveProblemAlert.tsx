import { useState } from 'react';
import { Alert, AlertTitle, Box, Button, CircularProgress } from '@mui/material';
import { Refresh } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import type { SaveProblem } from '../hooks/useCompetitionSystem';

interface SaveProblemAlertProps {
  problem: SaveProblem;
  /** Save again; the alert disappears when the parent clears `problem`. */
  onRetry: () => Promise<void>;
}

/**
 * Tells the user what is on screen but not on disk, names the photos concerned
 * and offers to save again. Has no close button on purpose: until a save
 * succeeds, closing the app really does lose what is listed (LPH-02,
 * 2026-12-23).
 */
export function SaveProblemAlert({ problem, onRetry }: SaveProblemAlertProps) {
  const { t } = useI18n();
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <Alert
      severity="error"
      sx={{ mb: 3 }}
      action={
        <Button
          color="inherit"
          size="small"
          disabled={retrying}
          onClick={() => { void handleRetry(); }}
          startIcon={retrying ? <CircularProgress color="inherit" size={16} /> : <Refresh />}
        >
          {t(retrying ? 'saveProblem.retrying' : 'common.retry')}
        </Button>
      }
    >
      <AlertTitle>
        {problem.sessionFailed
          ? t('saveProblem.sessionTitle')
          : t('saveProblem.photosTitle', { count: problem.photos.length })}
      </AlertTitle>
      {t('saveProblem.body')}
      {problem.photos.length > 0 && (
        // Capped height: a full disk can fail dozens of photos at once.
        <Box component="ul" sx={{ m: 0, mt: 1, pl: 3, maxHeight: 160, overflowY: 'auto', overflowWrap: 'anywhere' }}>
          {problem.photos.map(photo => <li key={photo.id}>{photo.filename}</li>)}
        </Box>
      )}
    </Alert>
  );
}
