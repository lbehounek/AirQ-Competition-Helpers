import { useState } from 'react';
import { Alert, Button } from '@mui/material';
import { Map as MapIcon } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import { usePlural } from '../hooks/usePlural';

interface MapPhotosLineProps {
  /** Photos of the map that are not here, see `usePhotosOnMap`. */
  photoIds: readonly string[];
  onGoToMap: () => void;
  /** The way there has begun: the work is being saved first. */
  leaving: boolean;
}

/**
 * Says that there are photos on the map which have not been sent here. The editor was just
 * empty, and nothing said why (2026-12-31). It does not take them over: which of them are
 * for the track and which for turning points is decided on the map.
 */
export function MapPhotosLine({ photoIds, onGoToMap, leaving }: MapPhotosLineProps) {
  const { t } = useI18n();
  const plural = usePlural();
  // Which photos the closed line was about: another one added later is news again.
  const [closed, setClosed] = useState<readonly string[]>([]);
  if (photoIds.every(id => closed.includes(id))) return null;
  return (
    <Alert
      severity="info"
      icon={<MapIcon />}
      onClose={() => setClosed(photoIds)}
      closeText={t('common.close')}
      data-testid="photos-on-map"
      sx={{ mb: 2, alignItems: 'center', '& .MuiAlert-message': { flex: 1, minWidth: 0 } }}
    >
      {plural('mapPhotos.message', photoIds.length)}
      <Button size="small" variant="outlined" startIcon={<MapIcon />} onClick={onGoToMap} disabled={leaving} sx={{ ml: { xs: 0, sm: 2 }, my: 0.5, px: 1.25, py: 0.25, bgcolor: 'background.paper' }}>
        {t('mapPhotos.goToMap')}
      </Button>
    </Alert>
  );
}
